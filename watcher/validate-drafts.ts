// Stage 6 of the watcher (plan A8-13): which drafts become proposals. Each draft, in order:
//   1. Already in data/: a status row with the same planting, date, level and source, or an
//      edition that already holds every value the draft gives -> dropped quietly.
//   2. A status row for a planting, date and source that data/ already has at another level (the
//      page was corrected, or misread one of the two times) -> flagged, not proposed: R decides.
//   3. Date checks on an edition change (flags only, still proposed; never on a cancelled one):
//      a 曜日 in its text quotes that doesn't match the date in the proposed year (筑波山's copied
//      令和8年 dates; image quotes are skipped, Flash-Lite misread 日立's weekday circles), dates
//      already past or equal to another edition's, a start more than EDITION_DRIFT_DAYS from the
//      last dated edition's one year on, a festival that doesn't overlap its plantings' usual
//      windows.
//   4. check-data on a scratch copy of data/ with the draft written in: a new error -> flagged,
//      not proposed (a backwards row, a bad date); a new warning -> proposed and flagged (a row
//      outside its planting's seasons is saved but not used, and a report before its season is
//      the watcher's flag in CLAUDE.md).
// Pure apart from the scratch copy, which is deleted at the end.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildData, parseCsv, STATUS_COLUMNS, type DataDocs } from '../scripts/build-data.ts';
import { addYears, daysBetween } from '../src/lib/dates.ts';
import { editionYear, windowInstances } from '../src/lib/status.ts';
import type { Flag, FlagKind } from './flags.ts';
import { describeDraft, type Draft, type EditionDraft, type RowDraft } from './make-drafts.ts';
import { appendRows, editionFile, writeEdition } from './write-proposals.ts';

/** An edition starting further than this from the last one's start, one year on, is flagged. */
export const EDITION_DRIFT_DAYS = 14;

export interface Proposal {
  draft: Draft;
  /** Where it goes, relative to data/: statuses.csv or the YAML file. */
  file: string;
}

export function validateDrafts(
  drafts: Draft[],
  dataDir: string,
  docs: DataDocs,
  today: string,
): { proposals: Proposal[]; flags: Flag[] } {
  const flags: Flag[] = [];
  const flag = (d: Draft, text: string, kind: FlagKind = 'check-reading') =>
    flags.push({
      kind,
      source_id: d.sourceId,
      subject: d.type === 'row' ? d.row.planting_id : d.featureId,
      text: `${describeDraft(d)}: ${text} (${d.url})`,
    });

  // 1–3: against what data/ already holds.
  const existing = readRows(dataDir);
  const kept: Draft[] = [];
  for (const d of drafts) {
    if (d.type === 'row') {
      const r = d.row;
      const same = [
        ...existing,
        ...kept.filter((k): k is RowDraft => k.type === 'row').map((k) => k.row),
      ].filter(
        (e) => e.planting_id === r.planting_id && e.date === r.date && e.source_id === r.source_id,
      );
      if (same.some((e) => e.level === r.level)) continue;
      if (same.length) {
        flag(
          d,
          `statuses.csv already has level ${same[0]!.level} for that date from that source; not proposed`,
        );
        continue;
      }
      kept.push(d);
      continue;
    }
    const current = currentEdition(docs, d);
    if (current && holds(current, d)) continue;
    if (kept.some((k) => k.type === 'edition' && k.featureId === d.featureId && k.key === d.key)) {
      flag(d, 'a second change to the same edition in one run; only the first is proposed');
      continue;
    }
    for (const why of dateChecks(d, docs, today)) flag(d, why);
    kept.push(d);
  }

  // 4: check-data on a scratch copy, one draft at a time.
  const scratch = mkdtempSync(join(tmpdir(), 'watcher-data-'));
  const photos = join(dataDir, '..', 'photos');
  const check = () => buildData(scratch, join(photos, 'species'), join(photos, 'places'));
  try {
    cpSync(dataDir, scratch, { recursive: true });
    const base = check();
    if (base.errors.length) {
      for (const d of kept)
        flag(
          d,
          `data/ already fails check-data (${base.errors[0]}); nothing proposed`,
          'data-problem',
        );
      return { proposals: [], flags };
    }
    let warnings = new Set(base.warnings);
    const proposals: Proposal[] = [];
    for (const d of kept) {
      const file = d.type === 'row' ? 'statuses.csv' : editionFile(scratch, docs, d);
      const path = join(scratch, file);
      const before = readFileSync(path, 'utf8');
      try {
        if (d.type === 'row') appendRows(scratch, [d.row]);
        else writeEdition(scratch, file, d);
      } catch (e) {
        flag(d, `couldn't be written: ${e instanceof Error ? e.message : e}`, 'data-problem');
        continue;
      }
      const after = check();
      if (after.errors.length) {
        writeFileSync(path, before); // the scratch file as it was, earlier proposals included
        flag(d, `fails check-data, not proposed: ${after.errors[0]}`);
        continue;
      }
      for (const w of after.warnings)
        if (!warnings.has(w)) flag(d, `proposed, but check-data warns: ${w}`);
      warnings = new Set(after.warnings);
      proposals.push({ draft: d, file });
    }
    return { proposals, flags };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function readRows(dataDir: string): Record<string, string>[] {
  const [head, ...rows] = parseCsv(readFileSync(join(dataDir, 'statuses.csv'), 'utf8'));
  const cols = head ?? STATUS_COLUMNS;
  return rows
    .filter((r) => !(r.length === 1 && r[0] === ''))
    .map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? ''])));
}

export type Edition = {
  id?: string;
  season?: string;
  from?: string;
  to?: string;
  dates_announced: boolean;
  cancelled?: true;
  hours?: { from: string; to: string; hours_ja: string }[];
};

/** Every edition of the draft's festival or illumination, as data/ holds them. */
export function editionsOf(docs: DataDocs, d: EditionDraft): Edition[] {
  if (d.feature === 'festival')
    return docs.festivals.find((f) => f.id === d.featureId)?.editions ?? [];
  for (const p of docs.places)
    for (const i of p.illuminations ?? []) if (i.id === d.featureId) return i.editions;
  return [];
}

export const keyOf = (e: Edition) => e.id ?? e.season ?? '';
export const currentEdition = (docs: DataDocs, d: EditionDraft) =>
  editionsOf(docs, d).find((e) => keyOf(e) === d.key);

/** The edition already holds every value the draft gives. */
export function holds(e: Edition, d: EditionDraft): boolean {
  return (
    (d.from === undefined || e.from === d.from) &&
    (d.to === undefined || e.to === d.to) &&
    e.dates_announced === d.dates_announced &&
    (d.cancelled === undefined || e.cancelled === d.cancelled) &&
    (d.hours === undefined || JSON.stringify(stripNotes(e.hours)) === JSON.stringify(d.hours))
  );
}

const stripNotes = (hours: Edition['hours']) =>
  hours?.map(({ from, to, hours_ja }) => ({ from, to, hours_ja }));

/** The year an edition belongs to: a festival's from its ID, an illumination's season's first. */
const yearOf = (key: string) => editionYear(key) ?? +key.slice(0, 4);

/** The date checks on an edition change (step 3 above): the reasons to flag it, if any. */
export function dateChecks(d: EditionDraft, docs: DataDocs, today: string): string[] {
  if (d.cancelled) return [];
  const out: string[] = [];
  const year = yearOf(d.key);
  for (const q of d.textQuotes) {
    const bad = weekdayMismatch(q, d.from ?? `${year}-01-01`);
    if (bad) out.push(`the page says ${bad}`);
  }
  if (d.to && d.to < today) out.push(`its dates are already past (ends ${d.to})`);
  const others = editionsOf(docs, d).filter((e) => keyOf(e) !== d.key && e.from);
  const twin = others.find((e) => e.from === d.from && e.to === d.to);
  if (twin) out.push(`the same dates as edition ${keyOf(twin)}: copied from it?`);
  const last = others.filter((e) => yearOf(keyOf(e)) < year).at(-1);
  if (d.from && last?.from) {
    const expected = addYears(last.from, year - yearOf(keyOf(last)));
    const drift = daysBetween(expected, d.from);
    if (Math.abs(drift) > EDITION_DRIFT_DAYS)
      out.push(
        `starts ${Math.abs(drift)} days ${drift > 0 ? 'later' : 'earlier'} than ${keyOf(last)} one year on (${expected})`,
      );
  }
  if (d.feature === 'festival' && d.from && d.to) {
    const f = docs.festivals.find((x) => x.id === d.featureId);
    const plantings = docs.places
      .flatMap((p) => p.plantings ?? [])
      .filter((p) => f?.planting_ids.includes(p.id));
    const overlaps = plantings.some((p) =>
      windowInstances(p, d.from!).some((w) => w.start <= d.to! && d.from! <= w.end),
    );
    if (plantings.length && !overlaps)
      out.push("doesn't overlap any of its plantings' usual windows");
  }
  return out;
}

const WEEKDAYS = '日月火水木金土';

/**
 * A stated 曜日 in a quote that doesn't fall on its date, or null. Dates as 2月7日（土） or 2/7(土);
 * the year is the edition's, plus one for a month before its start month (a run across New Year).
 */
export function weekdayMismatch(quote: string, start: string): string | null {
  const re = /(\d{1,2})(?:月|\/)(\d{1,2})日?\s*[（(]\s*([日月火水木金土])/g;
  const y = +start.slice(0, 4);
  const startMonth = +start.slice(5, 7);
  for (const m of quote.normalize('NFKC').matchAll(re)) {
    const month = +m[1]!;
    const day = +m[2]!;
    const year = month < startMonth ? y + 1 : y;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() !== month - 1) continue;
    const actual = WEEKDAYS[date.getUTCDay()]!;
    if (actual !== m[3])
      return `${month}/${day}(${m[3]}), but ${year}-${pad(month)}-${pad(day)} is a ${actual}曜日`;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
