// Stage 5 of the watcher (plan A8-13): the LLM's findings become drafts, in memory. Code, no LLM.
//
// A planting finding drafts one statuses.csv row:
//   date / date_basis  the finding's date and date_kind (as_of, published); no date -> the day the
//                      page was read, `fetched`
//   level              the checked level (read-pages-llm: words, 分, or the share of trees)
//   kind / source_id   official / the source read (sources.yaml lists official pages only)
//   raw_text           the first text quote, the source's exact words (validate-drafts' check that
//                      it's on the page already ran in read-pages-llm)
//   detail             what the visitor sees beside the stage: a share as 「107本開花（約20%）」
//                      (a computed share is rounded; a % the page gives is shown as given), else
//                      the source's own stage words (3分咲き, 見頃（後半）)
//   note               differences between parts (private)
// A festival or illumination finding drafts one edition change: `from`, `to`, `dates_announced`,
// `cancelled`, and an illumination's nightly `hours` (the model's `lighting_hours`). Nothing else in
// the YAML is ever touched: a festival's opening hours and night events are only compared with
// our text (festival-text.ts), never written.
//
// A finding read-pages-llm flagged (image only, text/image conflict, unsure, a count with no
// total) drafts nothing: it becomes a flag that carries the row or edition it would have drafted,
// so R can enter it in one step if it's right (R, 2026-12-01).

import type { StatusRow } from '../src/lib/schema.ts';
import type { Flag } from './flags.ts';
import type { CheckedFinding } from './read-pages-llm.ts';
import type { ReadResult } from './read-stage.ts';

/** A statuses.csv row as written: every column a string (CSV), in STATUS_COLUMNS order. */
export type RowValues = Record<keyof StatusRow, string>;

/** Where a value came from on the page: shown beside each proposal in the digest. */
export interface Evidence {
  where: 'text' | 'image';
  quote: string;
}

export interface RowDraft {
  type: 'row';
  row: RowValues;
  sourceId: string;
  url: string;
  evidence: Evidence[];
}

export interface EditionDraft {
  type: 'edition';
  feature: 'festival' | 'illumination';
  /** The festival or illumination ID. */
  featureId: string;
  /** A festival edition's ID (`mito-ume-matsuri-2027`) or an illumination edition's season. */
  key: string;
  from?: string;
  to?: string;
  dates_announced: boolean;
  cancelled?: true;
  hours?: { from: string; to: string; hours_ja: string }[];
  sourceId: string;
  url: string;
  evidence: Evidence[];
  /** The finding's text quotes: the 曜日 check reads only these (an image's weekday is unreliable). */
  textQuotes: string[];
}

export type Draft = RowDraft | EditionDraft;

export function makeDrafts(
  results: ReadResult[],
  fetched: string,
): { drafts: Draft[]; flags: Flag[] } {
  const drafts: Draft[] = [];
  const flags: Flag[] = [];
  for (const { check, page, reading } of results) {
    if (!reading.read) continue;
    for (const f of reading.findings) {
      // A festival finding with only hours or night events changes no edition: festival-text.ts
      // compares those with our text instead.
      if (f.subjectRef.type === 'festival' && !f.from && !f.to && !f.cancelled) continue;
      const d = draftFor(f, check.id, page.url, fetched);
      if ('problem' in d) {
        flags.push({
          kind: 'check-reading',
          source_id: check.id,
          subject: f.subjectRef.id,
          text: `${f.subjectRef.id}: ${d.problem} (${page.url})`,
        });
        continue;
      }
      if (f.flags.length) {
        flags.push({
          kind: 'check-reading',
          source_id: check.id,
          subject: f.subjectRef.id,
          text: `${f.subjectRef.id}: ${f.flags.join('; ')}. Not proposed; drafted: ${describeDraft(d)} (${page.url})`,
        });
        continue;
      }
      drafts.push(d);
    }
  }
  return { drafts, flags };
}

function draftFor(
  f: CheckedFinding,
  sourceId: string,
  url: string,
  fetched: string,
): Draft | { problem: string } {
  const s = f.subjectRef;
  const textQuotes = f.evidence.filter((e) => e.where === 'text').map((e) => e.quote);
  const evidence = f.evidence.map((e) => ({ where: e.where, quote: oneLine(e.quote) }));
  if (s.type === 'planting') {
    const dated = f.date_kind !== 'none' && f.date;
    return {
      type: 'row',
      sourceId,
      url,
      evidence,
      row: {
        planting_id: s.id,
        date: dated ? f.date! : fetched,
        date_basis: dated ? f.date_kind : 'fetched',
        level: String(f.level),
        kind: 'official',
        source_id: sourceId,
        raw_text: oneLine(textQuotes[0] ?? ''),
        detail: detailFor(f),
        note: oneLine(f.parts ?? ''),
      },
    };
  }
  const start = f.from ?? f.lighting_hours?.[0]?.from;
  const year = f.year ?? (start ? +start.slice(0, 4) : undefined);
  if (s.type === 'festival' && year === undefined)
    return { problem: 'an event finding with no year or dates, so no edition to change' };
  if (s.type === 'illumination' && !start && !f.cancelled)
    return { problem: 'an illumination finding with no dates' };
  return {
    type: 'edition',
    feature: s.type,
    featureId: s.id,
    key: s.type === 'festival' ? `${s.id}-${year}` : seasonFor(start, year!),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    dates_announced: f.announced === true,
    ...(f.cancelled ? { cancelled: true as const } : {}),
    // The model's lighting_hours are the edition's `hours` rows in the YAML.
    ...(f.lighting_hours?.length
      ? { hours: f.lighting_hours.map((h) => ({ ...h, hours_ja: ranges(h.hours_ja) })) }
      : {}),
    sourceId,
    url,
    evidence,
    textQuotes,
  };
}

/**
 * What the visitor sees beside the stage (public, so ranges use 〜). A share: the count with it
 * when there is one, 「開花率」 when the page gives only a %. Else the source's own stage words.
 */
export function detailFor(f: CheckedFinding): string {
  if (f.sharePct !== undefined)
    return f.trees_open !== undefined
      ? `${f.trees_open}本開花（約${f.sharePct}%）`
      : `開花率 約${f.sharePct}%`;
  return ranges(oneLine(f.stage_words ?? ''));
}

/** An illumination edition's season ("2026-27"): a run starting from July on belongs to that winter. */
export function seasonFor(start: string | undefined, year: number): string {
  const y = start ? +start.slice(0, 4) - (+start.slice(5, 7) < 7 ? 1 : 0) : year;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

/** One line, single spaces: a CSV cell or YAML scalar copied from a page. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Public Japanese text uses 〜 for ranges (CLAUDE.md, "Ranges"; check-data fails otherwise). */
const ranges = (s: string) => s.replace(/[~～–—]/g, '〜');

/** A draft in one line, for flags and the terminal. */
export function describeDraft(d: Draft): string {
  if (d.type === 'row') {
    const r = d.row;
    return `${r.planting_id} ${r.date} (${r.date_basis}) level ${r.level}${r.detail ? ` 「${r.detail}」` : ''}`;
  }
  const dates = d.from || d.to ? ` ${d.from ?? '?'}〜${d.to ?? '?'}` : '';
  const hours = d.hours?.length ? `, ${d.hours.length} hours row(s)` : '';
  return `${d.key}${dates}${d.cancelled ? ' cancelled' : ''}${d.dates_announced ? ', announced' : ', not announced'}${hours}`;
}
