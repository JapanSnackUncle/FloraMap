// Stage 1 of the watcher: which sources are due today, and why (CLAUDE.md, "Check cadence",
// "Start-of-season check"). Pure: reads the validated data (build-data's loader, private fields
// included), the watcher state and the date. Season rules come from status.ts, not a copy.
//
// Precedence per source: due if any of what it covers is due.
//   Planting: every run while the planting is in season (start of 開花前 to the season's end).
//     The first run on or after the season starts is also its start-of-season check (read even
//     if unchanged), until state.json records it as done.
//   Festival / illumination edition (the first one not over, cancelled ones skipped):
//     announced -> weekly until it ends;
//     not announced -> weekly from EVENT_WEEKLY_DAYS before its expected start, every run from
//     EVENT_DAILY_DAYS before, until it's announced or its expected run is over.
//     Expected start: the last dated edition one year on per year apart; with no dated edition
//     (festivals only), its plantings' season start that year. Once the last edition in the data
//     is over, the next one is assumed, unannounced.
//   Weekly = WEEKLY_DAYS since the source's last check (state.json), or never checked.

import type { DataDocs } from '../scripts/build-data.ts';
import { addYears, daysBetween } from '../src/lib/dates.ts';
import type { FestivalFile, PlaceFile, Source } from '../src/lib/schema.ts';
import {
  DEFAULT_STARTING_DAYS,
  editionYear,
  seasonOf,
  windowForDate,
  windowInstances,
} from '../src/lib/status.ts';

/** Not announced: weekly checks start this many days before the expected start. */
export const EVENT_WEEKLY_DAYS = 90;
/** Not announced: every-run checks start this many days before the expected start. */
export const EVENT_DAILY_DAYS = 30;
/** "Weekly": days since the source's last check. */
export const WEEKLY_DAYS = 7;

export interface WatcherState {
  /** Per source: the last day it was checked (fetched), for the weekly cadence. */
  sources: Record<string, { last_checked?: string }>;
  /** Start-of-season checks done, as "<planting id> <season start>". */
  start_checks_done: string[];
}

export const EMPTY_STATE: WatcherState = { sources: {}, start_checks_done: [] };

export interface Reason {
  /** What made it due, for the dry run and the log. */
  text: string;
  /** every = this run whatever happened before; weekly = only if a week since the last check. */
  cadence: 'every' | 'weekly';
}

export interface DueSource {
  source: Source;
  reasons: Reason[];
  /** Plantings whose start-of-season check this run is: read even if unchanged. */
  startOfSeason: string[];
}

type Planting = NonNullable<PlaceFile['plantings']>[number];
type Illumination = NonNullable<PlaceFile['illuminations']>[number];

/** One edition, festival or illumination, in the shape the cadence needs. */
interface Ed {
  label: string;
  /** Festival: the ID's year. Illumination: the season's first year ("2026-27" -> 2026). */
  year: number;
  from?: string;
  to?: string;
  announced: boolean;
  cancelled: boolean;
}

const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

/** The sources due on `today`, each with why. Sources not due are left out. */
export function scheduleChecks(docs: DataDocs, state: WatcherState, today: string): DueSource[] {
  const startingDays = new Map(docs.species.map((s) => [s.id, s.starting_days]));
  const plantings = new Map<string, Planting>();
  const illuminations = new Map<string, Illumination>();
  for (const p of docs.places) {
    for (const pl of p.plantings ?? []) plantings.set(pl.id, pl);
    for (const il of p.illuminations ?? []) illuminations.set(il.id, il);
  }
  const festivals = new Map(docs.festivals.map((f) => [f.id, f]));
  const days = (pl: Planting) => startingDays.get(pl.species) ?? DEFAULT_STARTING_DAYS;

  const out: DueSource[] = [];
  for (const source of docs.sources) {
    const reasons: Reason[] = [];
    const startOfSeason: string[] = [];

    for (const id of source.planting_ids ?? []) {
      const pl = plantings.get(id)!;
      const w = windowForDate(pl, today, days(pl));
      if (!w) continue;
      const season = seasonOf(w, days(pl));
      reasons.push({
        text: `${id} in season (${md(season.from)}〜${md(season.to)})`,
        cadence: 'every',
      });
      if (!state.start_checks_done.includes(`${id} ${season.from}`)) {
        startOfSeason.push(id);
        reasons.push({ text: `${id} start-of-season check`, cadence: 'every' });
      }
    }

    for (const id of source.festival_ids ?? []) {
      const f = festivals.get(id)!;
      const fallback = (year: number) => plantingSeasonStart(f, plantings, days, year);
      const r = editionReason(id, f.editions.map(festivalEd), today, fallback);
      if (r) reasons.push(r);
    }
    for (const id of source.illumination_ids ?? []) {
      const il = illuminations.get(id)!;
      const r = editionReason(id, il.editions.map(illuminationEd), today, () => undefined);
      if (r) reasons.push(r);
    }

    const last = state.sources[source.id]?.last_checked;
    const weekDue = !last || daysBetween(last, today) >= WEEKLY_DAYS;
    if (reasons.some((r) => r.cadence === 'every' || weekDue)) {
      out.push({
        source,
        reasons: weekDue ? reasons : reasons.filter((r) => r.cadence === 'every'),
        startOfSeason,
      });
    }
  }
  return out;
}

function festivalEd(e: FestivalFile['editions'][number]): Ed {
  return {
    label: e.id,
    year: editionYear(e.id)!,
    from: e.from,
    to: e.to,
    announced: e.dates_announced && !!e.from && !!e.to,
    cancelled: e.cancelled === true,
  };
}

function illuminationEd(e: Illumination['editions'][number]): Ed {
  return {
    label: e.season,
    year: +e.season.slice(0, 4),
    from: e.from,
    to: e.to,
    announced: e.dates_announced && !!e.from && !!e.to,
    cancelled: e.cancelled === true,
  };
}

/** A festival with no dated edition: the earliest season start among its plantings that year. */
function plantingSeasonStart(
  f: FestivalFile,
  plantings: Map<string, Planting>,
  days: (pl: Planting) => number,
  year: number,
): string | undefined {
  const starts = f.planting_ids.flatMap((id) => {
    const pl = plantings.get(id);
    if (!pl) return [];
    return windowInstances(pl, `${year}-07-01`)
      .filter((w) => +w.start.slice(0, 4) === year)
      .map((w) => seasonOf(w, days(pl)).from);
  });
  return starts.sort()[0];
}

/** Why a festival or illumination is due today, or undefined when it isn't. */
export function editionReason(
  id: string,
  editions: Ed[],
  today: string,
  fallbackStart: (year: number) => string | undefined,
): Reason | undefined {
  const eds = [...editions].sort((a, b) => a.year - b.year);
  const lastDated = [...eds].reverse().find((e) => e.from && e.to);
  // Expected dates for an edition without its own: the last dated one shifted by the years apart.
  const expected = (e: Ed): { from?: string; to?: string } => {
    if (e.from && e.to) return { from: e.from, to: e.to };
    if (lastDated) {
      const n = e.year - lastDated.year;
      return { from: addYears(lastDated.from!, n), to: addYears(lastDated.to!, n) };
    }
    const from = fallbackStart(e.year);
    return { from, to: from };
  };
  const over = (e: Ed) => {
    if (e.cancelled) return true;
    const { to } = expected(e);
    return !!to && to < today;
  };

  let active = eds.find((e) => !over(e));
  if (!active) {
    // The last edition in the data is over: assume the next one, unannounced.
    const last = eds.at(-1)!;
    active = {
      label: `${last.year + 1} (assumed)`,
      year: last.year + 1,
      announced: false,
      cancelled: false,
    };
  }
  if (active.announced) {
    return {
      text: `${id} ${active.label} announced, runs until ${md(active.to!)}: weekly`,
      cadence: 'weekly',
    };
  }
  const { from } = expected(active);
  if (!from) return undefined; // no past dates and no plantings: nothing to expect
  const n = daysBetween(today, from);
  const what = `${id} ${active.label} not announced, expected ${from}`;
  if (n <= EVENT_DAILY_DAYS) return { text: `${what} (${n} days): every run`, cadence: 'every' };
  if (n <= EVENT_WEEKLY_DAYS) return { text: `${what} (${n} days): weekly`, cadence: 'weekly' };
  return undefined;
}
