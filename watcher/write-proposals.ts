// Writing proposals into data/ (plan A8-13). validate-drafts uses the same functions on a scratch
// copy first, so what's written here has already passed check-data.
//   statuses.csv  rows appended at the end (the file is append-only)
//   YAML          one edition changed or added: only `from`, `to`, `dates_announced`,
//                 `cancelled` and an illumination's `hours`; every other byte of the file stays
//                 (comments, quoting, order). A file the YAML library can't write back unchanged
//                 is refused rather than reformatted.

import { appendFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  isMap,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type Node,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { STATUS_COLUMNS } from '../scripts/build-data.ts';
import type { DataDocs } from '../scripts/build-data.ts';
import type { EditionDraft, RowValues } from './make-drafts.ts';

const YAML_OUT = { lineWidth: 0, doubleQuotedAsJSON: true, flowCollectionPadding: false } as const;

/** An edition's keys in the order data/ writes them (schema.ts festivalEdition, illuminationEdition). */
const EDITION_KEYS = [
  'id',
  'season',
  'from',
  'to',
  'dates_announced',
  'cancelled',
  'hours',
  'fee_ja',
  'fee_en',
  'editor_notes',
];

/** A CSV cell: quoted when it holds a comma, quote or line break. */
const cell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function csvLine(row: RowValues): string {
  return STATUS_COLUMNS.map((c) => cell(row[c as keyof RowValues] ?? '')).join(',');
}

export function appendRows(dataDir: string, rows: RowValues[]): void {
  if (!rows.length) return;
  const file = join(dataDir, 'statuses.csv');
  const text = readFileSync(file, 'utf8');
  const lead = text === '' || text.endsWith('\n') ? '' : '\n';
  appendFileSync(file, lead + rows.map((r) => `${csvLine(r)}\n`).join(''));
}

/**
 * The YAML file that holds a festival's or illumination's editions, relative to dataDir. Files
 * are named after their ID (a festival's, or the place holding the illumination), in folders by
 * prefecture and municipality, so it's found by name.
 */
export function editionFile(
  dataDir: string,
  docs: DataDocs,
  d: Pick<EditionDraft, 'feature' | 'featureId'>,
): string {
  const id =
    d.feature === 'festival'
      ? d.featureId
      : docs.places.find((p) => p.illuminations?.some((i) => i.id === d.featureId))?.id;
  const top = d.feature === 'festival' ? 'festivals' : 'places';
  const hit = id && findFile(join(dataDir, top), `${id}.yaml`);
  if (!hit) throw new Error(`no YAML file for ${d.feature} ${d.featureId}`);
  return relative(dataDir, hit);
}

function findFile(dir: string, name: string): string | undefined {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      const hit = findFile(p, name);
      if (hit) return hit;
    } else if (e.name === name) return p;
  }
  return undefined;
}

/** Writes one edition change into its file under dataDir. */
export function writeEdition(dataDir: string, file: string, d: EditionDraft): void {
  const path = join(dataDir, file);
  writeFileSync(path, setEdition(readFileSync(path, 'utf8'), d));
}

/**
 * A YAML file's text with one edition set: the festival edition whose `id` is d.key, or the
 * illumination edition whose `season` is, added at the end of `editions` when it's missing.
 */
export function setEdition(text: string, d: EditionDraft): string {
  const doc = parseDocument(text);
  if (doc.errors.length) throw new Error(doc.errors.map((e) => e.message).join('\n'));
  if (doc.toString(YAML_OUT) !== text)
    throw new Error("the YAML library can't write this file back unchanged, so it's not edited");
  const editions = editionsOf(doc, d);
  const keyName = d.feature === 'festival' ? 'id' : 'season';
  let ed = editions.items.find((e) => isMap(e) && e.get(keyName) === d.key) as YAMLMap | undefined;
  if (!ed) {
    ed = doc.createNode({ [keyName]: d.key }) as YAMLMap;
    // The file's own style: festival edition IDs are plain, illumination seasons quoted.
    if (d.feature === 'illumination') quoteAll(ed.get(keyName, true));
    editions.items.push(ed);
  }
  // Only what the finding gives: a page that states just the end date leaves  as it was.
  // A new key goes at the end of the edition; strings are quoted, like the rest of data/.
  const set = (k: string, v: unknown) => {
    if (v === undefined) return;
    const node = doc.createNode(v);
    quoteAll(node);
    if (ed!.has(k)) return ed!.set(k, node);
    // A new key goes in its place in EDITION_KEYS, before the first key that comes after it.
    const rank = (key: string) => EDITION_KEYS.indexOf(key);
    const at = ed!.items.findIndex(
      (p) => rank(String((p.key as { value?: unknown })?.value)) > rank(k),
    );
    const pair = doc.createPair(k, node);
    if (at === -1) ed!.items.push(pair);
    else ed!.items.splice(at, 0, pair);
  };
  set('from', d.from);
  set('to', d.to);
  set('dates_announced', d.dates_announced);
  set('cancelled', d.cancelled);
  if (d.feature === 'illumination') set('hours', d.hours);
  return doc.toString(YAML_OUT);
}

function editionsOf(doc: Document, d: EditionDraft): YAMLSeq {
  let editions: unknown;
  if (d.feature === 'festival') editions = doc.get('editions', true);
  else {
    const list = doc.get('illuminations', true);
    const ill = isSeq(list)
      ? list.items.find((i) => isMap(i) && i.get('id') === d.featureId)
      : undefined;
    editions = isMap(ill) ? ill.get('editions', true) : undefined;
  }
  if (!isSeq(editions)) throw new Error(`${d.featureId}: no editions list`);
  return editions as YAMLSeq;
}

/** Every string scalar in a new node double-quoted ("2027-02-11", "17:00〜21:00"). */
function quoteAll(node: unknown) {
  visit(node as Node, {
    Scalar(key, n) {
      // Values only: keys stay plain (`from:`, not `"from":`).
      if (key !== 'key' && typeof n.value === 'string') n.type = 'QUOTE_DOUBLE';
    },
  });
}
