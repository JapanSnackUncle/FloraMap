// A festival's hours and night events on its page, against our text (CLAUDE.md, "Flags"; plan
// A8-14). The watcher never writes a festival's `hours_ja` or `night_events_ja` (visitor text,
// R's to word), so a change there would go unnoticed. Instead: the model reports the page's
// opening hours and each light-up of its flowers; this code takes the times (18:00) and dates
// (4/14) out of them and flags any the festival's text doesn't have, so R updates the text.
// A light-up is compared by its dates and its end time only (endTime): a visitor needs to know
// when it ends; it starts when it's dark, however a page words that (R, 2026-12-05).
//
// Compared by times and dates, not wording, so 18時 and 18:00 are the same. Our text is the
// festival's and the edition's `hours_ja` and `night_events_ja` together, plus the edition's own
// dates (a light-up that runs the whole festival repeats them). Only what the page gives and we
// lack is flagged: our text may say more.

import type { DataDocs } from '../scripts/build-data.ts';
import type { Flag } from './flags.ts';
import type { CheckedFinding } from './read-pages-llm.ts';
import type { ReadResult } from './read-stage.ts';

const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

/** Every time in a text, as H:MM: 18:00, 18：00, 18時, 午後6時半, 午後4時30分 → 18:00 … 16:30. */
export function timesIn(text: string): Set<string> {
  const out = new Set<string>();
  const re = /(午前|午後)?\s*(\d{1,2})\s*(?::\s*(\d{2})|時\s*(?:(\d{1,2})\s*分|(半))?)/g;
  for (const m of text.normalize('NFKC').matchAll(re)) {
    let h = +m[2]!;
    if (m[1] === '午後' && h < 12) h += 12;
    const min = m[3] ?? (m[4] ? m[4].padStart(2, '0') : m[5] ? '30' : '00');
    if (h <= 30 && +min < 60) out.add(`${h}:${min}`);
  }
  return out;
}

/**
 * A light-up's end: the last time its hours give (18:00〜20:00 → 20:00, 20時まで → 20:00,
 * 日没〜21:00（金土は21:30まで） → 21:30, the latest), or undefined (夕暮れから).
 */
export function endTime(hours: string): string | undefined {
  return [...timesIn(hours)].at(-1);
}

/** Every month/day in a text, as M/D: 4/14, 4月14日, and the end of 4/14〜21 or 4月14日〜21日. */
export function datesIn(text: string): Set<string> {
  const out = new Set<string>();
  const t = text.normalize('NFKC').replace(/[~～]/g, '〜');
  const day = /(\d{1,2})\s*(?:\/|月)\s*(\d{1,2})\s*日?/g;
  for (const m of t.matchAll(day)) out.add(`${+m[1]!}/${+m[2]!}`);
  // A range whose end gives the day only: 4/14〜21, 4月14日(火)〜21日(火).
  const range =
    /(\d{1,2})\s*(?:\/|月)\s*\d{1,2}\s*日?\s*(?:[（(][^）)]*[）)])?\s*〜\s*(\d{1,2})(?![\d/:]|\s*[月時:])/g;
  for (const m of t.matchAll(range)) out.add(`${+m[1]!}/${+m[2]!}`);
  return out;
}

type Festival = DataDocs['festivals'][number];

/** The edition a finding is about: by its year, else the last one in the data. */
function editionFor(f: CheckedFinding, festival: Festival) {
  const year = f.year ?? (f.from ? +f.from.slice(0, 4) : undefined);
  if (year !== undefined) return festival.editions.find((e) => e.id === `${festival.id}-${year}`);
  return festival.editions.at(-1);
}

/** One flag per festival finding whose page gives times or dates our text lacks. */
export function festivalTextFlags(
  results: Pick<ReadResult, 'check' | 'page' | 'reading'>[],
  docs: DataDocs,
): Flag[] {
  const flags: Flag[] = [];
  for (const { check, page, reading } of results) {
    for (const f of reading.findings) {
      if (f.subjectRef.type !== 'festival' || (!f.opening_hours && !f.night_events?.length))
        continue;
      const festival = docs.festivals.find((x) => x.id === f.subjectRef.id);
      if (!festival) continue;
      const ed = editionFor(f, festival);
      const ours = [festival.hours_ja, festival.night_events_ja, ed?.hours_ja, ed?.night_events_ja]
        .filter(Boolean)
        .join('\n');
      const ourTimes = timesIn(ours);
      const ourDates = datesIn(ours);
      for (const d of [ed?.from, ed?.to]) if (d) ourDates.add(md(d));

      const missing: string[] = [];
      if (f.opening_hours) {
        const lack = [...timesIn(f.opening_hours)].filter((t) => !ourTimes.has(t));
        if (lack.length)
          missing.push(`opening hours 「${f.opening_hours}」 (not in ours: ${lack.join(', ')})`);
      }
      for (const e of f.night_events ?? []) {
        const dates = [e.from, e.to].filter((d): d is string => !!d).map(md);
        const end = endTime(e.hours);
        const lack = [
          ...new Set([
            ...dates.filter((d) => !ourDates.has(d)),
            ...(end && !ourTimes.has(end) ? [`ends ${end}`] : []),
          ]),
        ];
        if (lack.length) {
          const when =
            e.from || e.to ? ` ${e.from ? md(e.from) : '?'}〜${e.to ? md(e.to) : '?'}` : '';
          missing.push(`${e.what}${when} ${e.hours} (not in ours: ${lack.join(', ')})`);
        }
      }
      if (!missing.length) continue;
      flags.push({
        kind: 'check-reading',
        source_id: check.id,
        subject: festival.id,
        text: `${festival.name_ja}${ed ? ` (${ed.id})` : ''}: the page gives ${missing.join('; ')}. Update hours_ja or night_events_ja if it's right (${page.url})`,
      });
    }
  }
  return flags;
}
