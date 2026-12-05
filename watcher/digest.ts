// The digest (plan.md A8-14; CLAUDE.md, "Status pipeline"): the watcher PR's description, R's
// nightly read. It covers everything since the last merge, rewritten each run:
//
//   1. Proposals still in data/ on the branch: one table of status rows, one of edition dates.
//      Each shows the value it replaces ("was"), its quotes (text or image) and the page.
//      A proposal R edited or deleted on the branch drops out (pruneRecord).
//   2. Flags, by kind (FLAG_KINDS order), then by place. One-time flags (a burst of links, a post
//      given up on, a flagged finding…) are kept in the record until the merge. Ongoing ones are
//      worked out each run and show only while still true: a source page with trouble (state
//      `trouble`), a watcher fault on FAULT_RUNS runs in a row (state `faults`), and the no-status
//      flags from data/ and the date (assess-plantings.ts), passed in by watch.ts.
//   3. The last run's time and counts.
//
// The record (what's been proposed and flagged since the last merge) is digest.json beside the
// state: watcher/digest.json on the watcher branch, watcher/out/digest.json for a local --run.
// It's cleared when the branch starts again from main after a merge (step 15); locally, delete
// the file. Pure apart from loadRecord / saveRecord.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { DataDocs } from '../scripts/build-data.ts';
import { seasonOf, STAGE_LABELS, windowForDate, DEFAULT_STARTING_DAYS } from '../src/lib/status.ts';
import { FLAG_KIND_TITLES, FLAG_KINDS, type Flag } from './flags.ts';
import type { Draft, EditionDraft, Evidence, RowDraft } from './make-drafts.ts';
import type { ReadResult } from './read-stage.ts';
import type { FaultState, WatcherState } from './state.ts';
import { currentEdition, editionsOf, holds, keyOf, type Edition } from './validate-drafts.ts';

/** A watcher fault shows once it has happened on this many runs in a row (R, 2026-12-05). */
export const FAULT_RUNS = 2;
/** GitHub cuts a PR description at 65,536 characters: the digest stops a little before. */
export const MAX_DIGEST_CHARS = 60_000;

const CONFIRMED_KINDS = new Set(['official', 'admin', 'user']);

export interface RecordedProposal {
  /** The run day it was proposed on. */
  run: string;
  draft: Draft;
  /** What it replaces, worked out before it was written (wasForRow, wasForEdition). */
  was: string;
}

export type RecordedFlag = Flag & { run: string };

export interface DigestRecord {
  /** The first run day since the last merge. */
  since?: string;
  proposals: RecordedProposal[];
  flags: RecordedFlag[];
}

export const EMPTY_RECORD: DigestRecord = { proposals: [], flags: [] };

export function loadRecord(file: string): DigestRecord {
  if (!existsSync(file)) return EMPTY_RECORD;
  const got = JSON.parse(readFileSync(file, 'utf8')) as Partial<DigestRecord>;
  return { since: got.since, proposals: got.proposals ?? [], flags: got.flags ?? [] };
}

export function saveRecord(file: string, r: DigestRecord): void {
  writeFileSync(file, `${JSON.stringify(r, null, 2)}\n`);
}

const flagKey = (f: Flag) => `${f.kind}\n${f.source_id}\n${f.text}`;

/**
 * This run's proposals and one-time flags added to the record. Watcher faults aren't one-time
 * (they go through the state's `faults`), so they're left out; a flag already recorded isn't
 * added twice.
 */
export function addToRecord(
  r: DigestRecord,
  run: string,
  proposals: { draft: Draft; was: string }[],
  flags: Flag[],
): DigestRecord {
  const have = new Set(r.flags.map(flagKey));
  const newFlags: RecordedFlag[] = [];
  for (const f of flags) {
    if (f.kind === 'watcher-fault' || have.has(flagKey(f))) continue;
    have.add(flagKey(f));
    newFlags.push({ ...f, run });
  }
  return {
    since: r.since ?? run,
    proposals: [...r.proposals, ...proposals.map((p) => ({ ...p, run }))],
    flags: [...r.flags, ...newFlags],
  };
}

/**
 * The record without proposals that are no longer in data/ as proposed (R edited or deleted them
 * on the branch). @param rows statuses.csv now, @param docs data/ now
 */
export function pruneRecord(
  r: DigestRecord,
  rows: Record<string, string>[],
  docs: DataDocs,
): DigestRecord {
  const has = (d: Draft) => {
    if (d.type === 'row')
      return rows.some((x) =>
        (Object.keys(d.row) as (keyof RowDraft['row'])[]).every((k) => (x[k] ?? '') === d.row[k]),
      );
    const e = currentEdition(docs, d);
    return !!e && holds(e, d);
  };
  return { ...r, proposals: r.proposals.filter((p) => has(p.draft)) };
}

// ---------- what a proposal replaces

interface Lookup {
  placeOf: Map<string, string>;
  planting: Map<string, NonNullable<DataDocs['places'][number]['plantings']>[number]>;
  festivalName: Map<string, string>;
  illuminationName: Map<string, string>;
  speciesName: Map<string, string>;
  startingDays: Map<string, number>;
}

function lookup(docs: DataDocs): Lookup {
  const l: Lookup = {
    placeOf: new Map(),
    planting: new Map(),
    festivalName: new Map(docs.festivals.map((f) => [f.id, f.name_ja])),
    illuminationName: new Map(),
    speciesName: new Map(docs.species.map((s) => [s.id, s.name_ja])),
    startingDays: new Map(
      docs.species.map((s) => [s.id, s.starting_days ?? DEFAULT_STARTING_DAYS]),
    ),
  };
  for (const p of docs.places) {
    for (const pl of p.plantings ?? []) {
      l.placeOf.set(pl.id, p.name_ja);
      l.planting.set(pl.id, pl);
    }
    for (const il of p.illuminations ?? []) {
      l.placeOf.set(il.id, p.name_ja);
      l.illuminationName.set(il.id, il.name_ja ?? `${p.name_ja} イルミネーション`);
    }
  }
  return l;
}

const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

function stageName(l: Lookup, plantingId: string, level: string): string {
  const pl = l.planting.get(plantingId);
  const labels = STAGE_LABELS[pl?.kind ?? 'bloom'];
  return labels[+level]?.ja ?? `level ${level}`;
}

/**
 * A status row's "was": the planting's last confirmed row this season up to the row's date
 * (statuses.csv before the row is written), or "no report yet this season".
 */
export function wasForRow(d: RowDraft, rows: Record<string, string>[], docs: DataDocs): string {
  const l = lookup(docs);
  const pl = l.planting.get(d.row.planting_id);
  const days = pl ? (l.startingDays.get(pl.species) ?? DEFAULT_STARTING_DAYS) : undefined;
  const w = pl ? windowForDate(pl, d.row.date, days) : undefined;
  const from = w ? seasonOf(w, days).from : undefined;
  const last = rows
    .filter(
      (r) =>
        r.planting_id === d.row.planting_id &&
        CONFIRMED_KINDS.has(r.kind ?? '') &&
        r.date! <= d.row.date &&
        (!from || r.date! >= from),
    )
    .sort((a, b) => a.date!.localeCompare(b.date!))
    .at(-1);
  if (!last) return 'no report yet this season';
  const detail = last.detail ? ` 「${last.detail}」` : '';
  return `${stageName(l, last.planting_id!, last.level!)}${detail} ${md(last.date!)} (${last.kind})`;
}

const editionText = (e: Pick<Edition, 'from' | 'to' | 'dates_announced' | 'cancelled'>) =>
  e.cancelled
    ? 'cancelled'
    : `${e.from ? md(e.from) : '?'}〜${e.to ? md(e.to) : '?'}, ${e.dates_announced ? 'announced' : 'not announced'}`;

/** Lighting hours rows, each on its own line in a table cell. */
const hoursText = (hours: { from: string; to: string; hours_ja: string }[]) =>
  hours.map((h) => `<br>${md(h.from)}〜${md(h.to)} ${h.hours_ja.replace(/\|/g, '\\|')}`).join('');

/** An edition change's "was": the edition as data/ holds it, or the last dated one. */
export function wasForEdition(d: EditionDraft, docs: DataDocs): string {
  const e = currentEdition(docs, d);
  if (e) {
    const dates = e.from || e.to || e.cancelled ? editionText(e) : 'no dates yet';
    // An hours change shows the hours it replaces (ダイゴライト: same dates, new hours).
    if (!d.hours) return dates;
    return `${dates}${e.hours?.length ? hoursText(e.hours) : '<br>no hours yet'}`;
  }
  const last = editionsOf(docs, d)
    .filter((x) => x.from)
    .at(-1);
  return last ? `no edition yet (last: ${keyOf(last)} ${editionText(last)})` : 'no edition yet';
}

// ---------- ongoing flags, from the state

/**
 * The state's watcher faults after this run: a page whose read raised one counts up; a page read
 * cleanly is forgotten; any other (not due this run) keeps its count.
 */
export function updateFaults(
  prev: Record<string, FaultState> | undefined,
  flags: Flag[],
  results: Pick<ReadResult, 'check' | 'page' | 'reading'>[],
  run: string,
): Record<string, FaultState> {
  const out = { ...prev };
  for (const r of results) if (r.reading.read) delete out[`${r.check.id} ${r.page.url}`];
  const raised = new Map<string, Flag>();
  for (const f of flags)
    if (f.kind === 'watcher-fault') raised.set(`${f.source_id} ${f.page ?? ''}`, f);
  for (const [key, f] of raised) {
    const before = prev?.[key];
    out[key] = { count: (before?.count ?? 0) + 1, since: before?.since ?? run, text: f.text };
  }
  return out;
}

/** The flags that hold for a state: pages with trouble, and watcher faults on FAULT_RUNS runs. */
export function ongoingFlags(state: WatcherState, docs: DataDocs): Flag[] {
  const out: Flag[] = [];
  for (const s of docs.sources) {
    const t = state.sources[s.id]?.trouble;
    if (t) out.push({ kind: 'page-broken', source_id: s.id, text: t.what, since: t.since });
  }
  for (const [key, f] of Object.entries(state.faults ?? {})) {
    if (f.count < FAULT_RUNS) continue;
    const sourceId = key.split(' ')[0]!;
    if (!docs.sources.some((s) => s.id === sourceId)) continue;
    out.push({
      kind: 'watcher-fault',
      source_id: sourceId,
      text: `${f.text} [${f.count} runs in a row]`,
      since: f.since,
    });
  }
  return out;
}

// ---------- the text

export interface LastRun {
  /** The run's start, Japan time (2027-01-20T20:04). */
  at: string;
  checked: number;
  changed: number;
  failed: number;
  proposed: number;
}

/** A Markdown table cell: no pipes or line breaks. */
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

const quotes = (ev: Evidence[]) =>
  ev.length ? ev.map((e) => `${e.where} 「${cell(e.quote)}」`).join('<br>') : '';

const link = (url: string) => `[page](${url})`;

/** Where a flag goes in its kind's list: the place (or festival) it's about, else its source. */
function flagPlace(f: Flag, docs: DataDocs, l: Lookup): string {
  const name = (id: string) =>
    l.placeOf.get(id) ?? l.festivalName.get(id) ?? l.illuminationName.get(id);
  if (f.subject) {
    const n = name(f.subject);
    if (n) return n;
  }
  const s = docs.sources.find((x) => x.id === f.source_id);
  if (!s) return f.source_id;
  const names = new Set(
    [...(s.planting_ids ?? []), ...(s.illumination_ids ?? []), ...(s.festival_ids ?? [])]
      .map(name)
      .filter((n): n is string => !!n),
  );
  return names.size === 1 ? [...names][0]! : s.name_ja;
}

export function renderDigest(
  record: DigestRecord,
  ongoing: Flag[],
  docs: DataDocs,
  last: LastRun,
): string {
  const l = lookup(docs);
  const out: string[] = ['# Watcher digest', ''];
  out.push(
    record.since
      ? `Everything since the last merge (runs from ${record.since}). Merging publishes the proposals; edit or delete a row on this branch first if it's wrong.`
      : 'Nothing proposed or flagged since the last merge.',
    '',
  );

  const rows = record.proposals.filter(
    (p): p is RecordedProposal & { draft: RowDraft } => p.draft.type === 'row',
  );
  const editions = record.proposals.filter(
    (p): p is RecordedProposal & { draft: EditionDraft } => p.draft.type === 'edition',
  );
  out.push(`## Proposals (${record.proposals.length})`, '');
  if (!record.proposals.length) out.push('None.', '');
  if (rows.length) {
    out.push(
      '### Status rows',
      '',
      '| Place | Flora | New | Was | Quote | Page |',
      '|---|---|---|---|---|---|',
    );
    const sorted = [...rows].sort(
      (a, b) =>
        (l.placeOf.get(a.draft.row.planting_id) ?? '').localeCompare(
          l.placeOf.get(b.draft.row.planting_id) ?? '',
          'ja',
        ) || a.draft.row.date.localeCompare(b.draft.row.date),
    );
    for (const { draft: d, was } of sorted) {
      const r = d.row;
      const pl = l.planting.get(r.planting_id);
      const flora = pl
        ? `${l.speciesName.get(pl.species) ?? pl.species}${pl.species_variety ? `（${pl.species_variety}）` : ''}`
        : r.planting_id;
      const fresh = `**${stageName(l, r.planting_id, r.level)}**${r.detail ? ` 「${r.detail}」` : ''} ${md(r.date)} (${r.date_basis})`;
      out.push(
        `| ${cell(l.placeOf.get(r.planting_id) ?? r.planting_id)} | ${cell(flora)} | ${cell(fresh)} | ${cell(was)} | ${quotes(d.evidence)} | ${link(d.url)} |`,
      );
    }
    out.push('');
  }
  if (editions.length) {
    out.push(
      '### Festival and illumination dates',
      '',
      '| Event | New | Was | Quote | Page |',
      '|---|---|---|---|---|',
    );
    for (const { draft: d, was } of editions) {
      const name =
        (d.feature === 'festival'
          ? l.festivalName.get(d.featureId)
          : l.illuminationName.get(d.featureId)) ?? d.featureId;
      const hours = d.hours?.length ? hoursText(d.hours) : '';
      const fresh = d.cancelled
        ? '**cancelled**'
        : `**${d.from ? md(d.from) : '?'}〜${d.to ? md(d.to) : '?'}**, ${d.dates_announced ? 'announced' : 'not announced'}${hours}`;
      out.push(
        `| ${cell(name)} (${d.key}) | ${fresh} | ${cell(was)} | ${quotes(d.evidence)} | ${link(d.url)} |`,
      );
    }
    out.push('');
  }

  const flags = [...record.flags, ...ongoing];
  out.push(`## Flags (${flags.length})`, '');
  if (!flags.length) out.push('None.', '');
  for (const kind of FLAG_KINDS) {
    const ofKind = flags.filter((f) => f.kind === kind);
    if (!ofKind.length) continue;
    out.push(`### ${FLAG_KIND_TITLES[kind]} (${ofKind.length})`, '');
    const byPlace = new Map<string, Flag[]>();
    for (const f of ofKind) {
      const p = flagPlace(f, docs, l);
      byPlace.set(p, [...(byPlace.get(p) ?? []), f]);
    }
    for (const [place, fs] of [...byPlace].sort(([a], [b]) => a.localeCompare(b, 'ja'))) {
      out.push(`**${place}**`, '');
      for (const f of fs) {
        const when =
          'run' in f
            ? ` (flagged ${md((f as RecordedFlag).run)})`
            : f.since
              ? ` (since ${md(f.since)})`
              : '';
        out.push(`- ${f.text.replace(/\s*\n\s*/g, ' ')}${when}`);
      }
      out.push('');
    }
  }

  // The last-run line is added after any cut, so it's always there.
  const footer =
    `---\n\nLast run: ${last.at.replace('T', ' ')} JST: ${last.checked} checked, ` +
    `${last.changed} changed, ${last.failed} failed, ${last.proposed} proposed.\n`;
  return `${cut(out.join('\n'), MAX_DIGEST_CHARS - footer.length)}\n${footer}`;
}

const CUT_NOTE =
  "**Cut here: the digest is longer than a PR description can hold. The whole digest is digest.md in the run's files.**\n";

/** Within `max` characters: cut at a line break, with a note. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const at = text.lastIndexOf('\n', max - CUT_NOTE.length - 2);
  return `${text.slice(0, at)}\n\n${CUT_NOTE}`;
}
