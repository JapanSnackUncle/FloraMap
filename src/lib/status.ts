// Stage, visibility, freshness and pin rules (CLAUDE.md, "Status and display logic").
// Pure functions: everything takes `today` (ISO date, Japan time) as an argument,
// so the debug date bar and the tests can ask about any day.
//
// Each decision lives in one function with its precedence written at the top:
//   plantingState      what stage a planting is at, and how sure we are
//   illuminationState  lit / soon / out of season
//   closedToday        the venue's 本日休園
//   rank / choosePin   which feature fronts a place's pin
//   passesFilters      which places the two filters show
//   pageOrder          order of features on the place page
// Every state carries `why`, a short English explanation for debug mode.

import type { PublicFestival, PublicPlace, PublicPlanting, PublicStatus } from './schema';
import {
  addDays,
  addYears,
  daysBetween,
  seasonLabel,
  thirdEnd,
  thirdStart,
  weekdayOf,
} from './dates.ts'; // with the extension: build-data.ts (plain Node) imports this file too

// ---------- constants (CLAUDE.md)

/** Level 0 (開花前 / 青葉) shows only this many days before a planting starts opening; まもなく this many before an illumination starts. */
export const LEAD = 14;
/** 咲き始め days before the usual window when a planting's species doesn't say (species.yaml starting_days). */
export const DEFAULT_STARTING_DAYS = 7;
/** Fresh / aging limits in days, by level 0–3. */
export const FRESHNESS: Record<0 | 1 | 2 | 3, { fresh: number; aging: number }> = {
  0: { fresh: 7, aging: 14 },
  1: { fresh: 3, aging: 6 },
  2: { fresh: 4, aging: 8 },
  3: { fresh: 3, aging: 6 },
};
/** After this many days without a report, the pin shows "no recent info". */
export const NO_RECENT_INFO_DAYS = 21;
/** Statuses older than this never count. */
export const MAX_STATUS_AGE = 60;
/** A season runs from the 開花前 period before the usual window to this many days after it ("the following month"). */
export const SEASON_TAIL_DAYS = 30;
/** Usual-window fallback: 見頃過ぎ for the first third of a month after the window. */
export const USUAL_PAST_PEAK_DAYS = 10;
/** Clock badge: peak (or lighting) expected within this many days. */
export const PEAK_SOON_DAYS = 5;
/** 咲き始め ring fill when the source gives words, not a 分咲き figure: half, so it's easy to see. */
export const DEFAULT_STARTING_PCT = 50;

export type Level = 0 | 1 | 2 | 3 | 4;
export const SOON: Level = 0;
export const STARTING: Level = 1;
export const PEAK: Level = 2;
export const PAST_PEAK: Level = 3;
export const OUT_OF_SEASON: Level = 4;

const CONFIRMED_KINDS = new Set(['official', 'admin', 'user']);
const ESTIMATE_KINDS = new Set(['forecast', 'usual']);

// ---------- labels and colours

export const STAGE_LABELS = {
  bloom: [
    { ja: '開花前', en: 'Before Bloom' }, // a state, not a promise (まもなく read as "見頃 soon")
    { ja: '咲き始め', en: 'Starting to Bloom' },
    { ja: '見頃', en: 'Peak' },
    { ja: '見頃過ぎ', en: 'Past Peak' },
    { ja: 'シーズン外', en: 'Out of Season' },
  ],
  foliage: [
    { ja: '青葉', en: 'Green' },
    { ja: '色づき始め', en: 'Turning Color' },
    { ja: '見頃', en: 'Peak' },
    { ja: '見頃過ぎ', en: 'Past Peak' },
    { ja: 'シーズン外', en: 'Out of Season' },
  ],
} as const;

export const ILLUMINATION_LABELS = {
  soon: { ja: 'まもなく', en: 'Soon' },
  lit: { ja: '点灯中', en: 'Lit' },
  off: { ja: 'シーズン外', en: 'Out of Season' },
} as const;

export const RING_COLORS = {
  track: '#E7E5E4',
  bloom: { 1: '#E0457B', 2: '#B0245C', 3: '#9E7F89' },
  foliage: { 1: '#E9A23B', 2: '#C2410C', 3: '#A88E7C' },
  lit: '#E6B333',
} as const;

// ---------- planting state

export interface WindowInstance {
  start: string;
  end: string;
}

export interface PlantingState {
  type: 'planting';
  id: string;
  /** The planting's species (species.yaml): what the feature filter matches. */
  species: string;
  kind: 'bloom' | 'foliage';
  level: Level;
  /** Full ring (confirmed, fresh or aging) vs thin ring (any estimate). */
  confirmed: boolean;
  basis: 'report' | 'forecast' | 'last-report' | 'usual-window' | 'off-season';
  /** Only for basis "report": fresh = normal, aging = show the age prominently. */
  freshness?: 'fresh' | 'aging';
  /** The report the level came from, when there is one. */
  report?: PublicStatus;
  ageDays?: number;
  /** 3 weeks without a report: plain "no recent info" pin style. */
  noRecentInfo: boolean;
  /** Ring fill for 咲き始め, 0–100. */
  bloomPct?: number;
  /** The usual window this season (or the next one when out of season). */
  window?: WindowInstance;
  /** The next usual window starting after today: for "次回 例年 …" text and page order. */
  nextWindow?: WindowInstance;
  /** Clock badge. */
  peakSoon: boolean;
  featured: boolean;
  why: string;
}

/** Usual windows as dates, for the years around `today`, sorted by start. */
export function windowInstances(
  planting: Pick<PublicPlanting, 'windows'>,
  today: string,
): WindowInstance[] {
  const y = +today.slice(0, 4);
  const out: WindowInstance[] = [];
  for (const w of planting.windows ?? []) {
    for (const year of [y - 1, y, y + 1]) {
      const start = thirdStart(w.start, year);
      // A window can cross the new year ("12-3" to "01-2").
      const endYear = w.end < w.start ? year + 1 : year;
      out.push({ start, end: thirdEnd(w.end, endYear) });
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** The usual window is the typical 見頃 period; 咲き始め runs for `startingDays` before it, 開花前 for LEAD before that. */
export function seasonOf(w: WindowInstance, startingDays = DEFAULT_STARTING_DAYS) {
  return { from: addDays(w.start, -(startingDays + LEAD)), to: addDays(w.end, SEASON_TAIL_DAYS) };
}

/**
 * The usual window whose season contains `date` (the later one if two overlap), or none.
 * The one definition of "which season": plantingState uses it for today, check-data for each
 * status row's date.
 */
export function windowForDate(
  planting: Pick<PublicPlanting, 'windows'>,
  date: string,
  startingDays = DEFAULT_STARTING_DAYS,
): WindowInstance | undefined {
  return windowInstances(planting, date)
    .filter((w) => {
      const s = seasonOf(w, startingDays);
      return s.from <= date && date <= s.to;
    })
    .at(-1);
}

/**
 * Level from the usual window alone. Precedence: within `startingDays` before the window = 咲き始め,
 * LEAD days before that = 開花前, inside = 見頃, first third of a month after = 見頃過ぎ, else シーズン外.
 */
export function usualLevel(
  w: WindowInstance,
  today: string,
  startingDays = DEFAULT_STARTING_DAYS,
): Level {
  if (today < w.start) {
    const n = daysBetween(today, w.start);
    if (n <= startingDays) return STARTING;
    return n <= startingDays + LEAD ? SOON : OUT_OF_SEASON;
  }
  if (today <= w.end) return PEAK;
  if (daysBetween(w.end, today) <= USUAL_PAST_PEAK_DAYS) return PAST_PEAK;
  return OUT_OF_SEASON;
}

/** 咲き始め fill from a 分咲き figure ("3分" -> 30); half when there's no figure. */
export function bloomPct(detail: string | undefined): number {
  const m = detail?.match(/(\d+(?:\.\d+)?)\s*分/);
  if (!m) return DEFAULT_STARTING_PCT;
  return Math.min(69, Math.max(5, Math.round(+m[1]! * 10)));
}

/**
 * A planting's stage on `today`. Precedence:
 *  1. Out of season (no season contains today) -> シーズン外.
 *  2. Latest confirmed report this season (official/admin/user, ≤ 60 days old):
 *     fresh or aging -> that level, full ring.
 *     stale -> a forecast dated after the report, else the report's level; thin ring.
 *       After the usual window, a stale 見頃 or 見頃過ぎ follows the usual window down
 *       (見頃過ぎ, then シーズン外).
 *     21+ days old -> also flagged "no recent info".
 *     Never lower than the highest confirmed level this season.
 *  3. No confirmed report this season -> latest forecast this season, else the usual window; thin ring.
 */
export function plantingState(planting: PublicPlanting, today: string): PlantingState {
  const instances = windowInstances(planting, today);
  const next = instances.find((w) => w.start > today);
  const base = {
    type: 'planting' as const,
    id: planting.id,
    species: planting.species,
    kind: planting.kind,
    featured: planting.featured === true,
    noRecentInfo: false,
    peakSoon: false,
    nextWindow: next,
  };
  const startingDays = planting.starting_days ?? DEFAULT_STARTING_DAYS;
  const window = windowForDate(planting, today, startingDays);

  if (!window) {
    return {
      ...base,
      level: OUT_OF_SEASON,
      confirmed: false,
      basis: 'off-season',
      window: next,
      why: next
        ? `off season; next usual window starts ${next.start}`
        : 'off season; no usual window',
    };
  }

  // Past the window's 見頃過ぎ days but still in its season's tail: the same シーズン外 as
  // outside the season, pointing at the next window (次回 text, page order).
  const windowOver = (why: string): PlantingState => ({
    ...base,
    level: OUT_OF_SEASON,
    confirmed: false,
    basis: 'off-season',
    window: next,
    why: `${why}; next starts ${next?.start ?? 'never'}`,
  });

  const season = seasonOf(window, startingDays);
  const inSeason = (s: PublicStatus) =>
    s.date >= season.from && s.date <= today && daysBetween(s.date, today) <= MAX_STATUS_AGE;
  const rows = planting.statuses.filter(inSeason);
  const confirmedRows = rows.filter((s) => CONFIRMED_KINDS.has(s.kind));
  const estimateRows = rows.filter((s) => ESTIMATE_KINDS.has(s.kind));
  const latest = <T extends { date: string }>(xs: T[]) =>
    xs.reduce<T | undefined>((a, b) => (!a || b.date >= a.date ? b : a), undefined);
  const floor = Math.max(-1, ...confirmedRows.map((s) => s.level)); // never backwards
  const lastReport = latest(confirmedRows);
  const peakSoon = peakSoonFor(planting, today, lastReport);

  if (lastReport) {
    const level = Math.max(lastReport.level, floor) as Level;
    const age = daysBetween(lastReport.date, today);
    const limits =
      level < 4 ? FRESHNESS[level as 0 | 1 | 2 | 3] : { fresh: Infinity, aging: Infinity };
    const pct = level === STARTING ? bloomPct(lastReport.detail) : undefined;
    if (age <= limits.aging) {
      const freshness = age <= limits.fresh ? 'fresh' : 'aging';
      return {
        ...base,
        level,
        confirmed: true,
        basis: 'report',
        freshness,
        report: lastReport,
        ageDays: age,
        bloomPct: pct,
        window,
        peakSoon,
        why: `${lastReport.kind} report ${lastReport.date} (${age} days, ${freshness})`,
      };
    }
    const newerForecast = latest(estimateRows.filter((s) => s.date > lastReport.date));
    const noRecentInfo = age > NO_RECENT_INFO_DAYS;
    // Once the usual window is over, a stale 見頃 or 見頃過ぎ follows the usual window down
    // (見頃過ぎ, then シーズン外) instead of lingering through the season's tail. Never raises:
    // a stale 開花前 or 咲き始め (a late year) is left alone, and fresh or aging reports win.
    const usualAfter = today > window.end ? usualLevel(window, today, startingDays) : undefined;
    const followWindow = (l: Level): Level =>
      usualAfter !== undefined && l >= PEAK ? (Math.max(l, usualAfter) as Level) : l;
    const shown = followWindow(
      newerForecast ? (Math.max(newerForecast.level, floor) as Level) : level,
    );
    if (shown === OUT_OF_SEASON && level < OUT_OF_SEASON)
      return windowOver(
        `report ${lastReport.date} is stale (${age} days) and the usual window ${window.start} to ${window.end} is over`,
      );
    if (newerForecast) {
      const fLevel = shown;
      return {
        ...base,
        level: fLevel,
        confirmed: false,
        basis: 'forecast',
        report: newerForecast,
        ageDays: age,
        noRecentInfo,
        bloomPct: fLevel === STARTING ? bloomPct(newerForecast.detail) : undefined,
        window,
        why: `report ${lastReport.date} is stale (${age} days); forecast for ${newerForecast.date} is newer`,
      };
    }
    return {
      ...base,
      level: shown,
      confirmed: false,
      basis: 'last-report',
      report: lastReport,
      ageDays: age,
      noRecentInfo,
      bloomPct: shown === STARTING ? pct : undefined,
      window,
      why: `report ${lastReport.date} is stale (${age} days); showing ${shown === level ? 'it' : 'the usual window'} thin${noRecentInfo ? ', no recent info' : ''}`,
    };
  }

  const forecast = latest(estimateRows);
  if (forecast) {
    return {
      ...base,
      level: forecast.level as Level,
      confirmed: false,
      basis: 'forecast',
      report: forecast,
      bloomPct: forecast.level === STARTING ? bloomPct(forecast.detail) : undefined,
      window,
      peakSoon,
      why: `no report this season; ${forecast.kind} for ${forecast.date}`,
    };
  }

  const level = usualLevel(window, today, startingDays);
  if (level === OUT_OF_SEASON)
    return windowOver(`usual window ${window.start} to ${window.end} is over`);
  return {
    ...base,
    level,
    confirmed: false,
    basis: 'usual-window',
    window,
    bloomPct: level === STARTING ? DEFAULT_STARTING_PCT : undefined,
    why: `no report this season; usual window ${window.start} to ${window.end}`,
  };
}

/**
 * Clock badge for a planting: currently before peak on a fresh or aging official report,
 * and a forecast from a named source puts 見頃 within PEAK_SOON_DAYS. Never from the usual window.
 */
function peakSoonFor(
  planting: PublicPlanting,
  today: string,
  lastReport: PublicStatus | undefined,
): boolean {
  if (!lastReport || lastReport.kind !== 'official' || lastReport.level >= PEAK) return false;
  const age = daysBetween(lastReport.date, today);
  if (age > FRESHNESS[lastReport.level as 0 | 1].aging) return false;
  return planting.statuses.some(
    (s) =>
      s.kind === 'forecast' &&
      s.source_id !== undefined &&
      s.level === PEAK &&
      s.date > today &&
      daysBetween(today, s.date) <= PEAK_SOON_DAYS,
  );
}

// ---------- illumination state

type PublicIllumination = PublicPlace['illuminations'][number];
type PublicEdition = PublicIllumination['editions'][number];

export interface IlluminationState {
  type: 'illumination';
  id: string;
  state: 'lit' | 'soon' | 'off';
  /** Full ring when this season's dates are announced; thin for last season's dates as a placeholder. */
  confirmed: boolean;
  from?: string;
  to?: string;
  /** Tonight's hours, when lit. */
  hoursJa?: string;
  /** Lit, but the venue is closed today (so tonight's hours don't apply). Set by featureStates. */
  closedTonight?: boolean;
  /** When closedTonight: the next night the venue is open within this run. None if the run ends first. */
  nextNight?: { date: string; hoursJa?: string };
  /** 点灯まで あと n 日: only when soon and announced. */
  countdownDays?: number;
  /** Days to the start (for sorting まもなく; not for display unless announced). */
  daysToStart?: number;
  /** This season's edition is cancelled: シーズン外, 「今シーズンは中止」. */
  cancelled?: boolean;
  peakSoon: boolean;
  featured: false;
  why: string;
}

interface DatedEdition {
  from: string;
  to: string;
  announced: boolean;
  hours: { from: string; to: string; hours_ja: string }[];
  season: string;
}

/**
 * Editions that run, with dates; this season's unannounced edition borrows last season's dates,
 * one year on. A cancelled edition never runs and never borrows (its own dates, if any, can still
 * be the next season's placeholder: they were real dates).
 */
export function datedEditions(il: PublicIllumination, today: string): DatedEdition[] {
  const bySeason = new Map(il.editions.map((e) => [e.season, e]));
  const out: DatedEdition[] = [];
  const shift = (e: PublicEdition, season: string): DatedEdition => ({
    from: addYears(e.from!, 1),
    to: addYears(e.to!, 1),
    announced: false,
    hours: (e.hours ?? []).map((h) => ({ ...h, from: addYears(h.from, 1), to: addYears(h.to, 1) })),
    season,
  });
  for (const e of il.editions) {
    if (e.from && e.to && !e.cancelled) {
      out.push({
        from: e.from,
        to: e.to,
        announced: e.dates_announced,
        hours: e.hours ?? [],
        season: e.season,
      });
    }
  }
  // This season and next: fill in a placeholder where the edition has no dates yet (or is missing).
  const current = seasonLabel(today);
  const nextLabel = `${+current.slice(0, 4) + 1}-${String(+current.slice(0, 4) + 2).slice(2)}`;
  const prevLabel = `${+current.slice(0, 4) - 1}-${current.slice(2, 4)}`;
  for (const [label, prev] of [
    [current, prevLabel],
    [nextLabel, current],
  ] as const) {
    const ed = bySeason.get(label);
    const before = bySeason.get(prev);
    if (ed && !ed.cancelled && !(ed.from && ed.to) && before?.from && before.to)
      out.push(shift(before, label));
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * The hours row for one night. Rows may nest (a one-night exception inside the whole run); where
 * they do, the shorter row applies. Partial overlaps fail the build, so the shortest match is unique.
 */
export function hoursOn<H extends { from: string; to: string }>(
  hours: H[],
  date: string,
): H | undefined {
  return hours
    .filter((h) => h.from <= date && date <= h.to)
    .sort((a, b) => daysBetween(a.from, a.to) - daysBetween(b.from, b.to))[0];
}

/**
 * Precedence: this season's edition cancelled -> out of season (「今シーズンは中止」) >
 * lit (today within an edition's dates) > soon (within LEAD days of the start) > out of season.
 * Placeholder dates (not announced) give the same states with a thin ring and no countdown.
 */
export function illuminationState(il: PublicIllumination, today: string): IlluminationState {
  const base = { type: 'illumination' as const, id: il.id, featured: false as const };
  const season = seasonLabel(today);
  if (il.editions.some((e) => e.season === season && e.cancelled)) {
    return {
      ...base,
      state: 'off',
      confirmed: false,
      cancelled: true,
      peakSoon: false,
      why: `${season} edition cancelled`,
    };
  }
  const eds = datedEditions(il, today);
  const lit = eds.find((e) => e.from <= today && today <= e.to);
  if (lit) {
    const hours = hoursOn(lit.hours, today);
    return {
      ...base,
      state: 'lit',
      confirmed: lit.announced,
      from: lit.from,
      to: lit.to,
      hoursJa: hours?.hours_ja,
      peakSoon: false,
      why: `lit ${lit.from} to ${lit.to}${lit.announced ? '' : ' (last season’s dates)'}`,
    };
  }
  const upcoming = eds.find((e) => e.from > today);
  if (upcoming) {
    const n = daysBetween(today, upcoming.from);
    if (n <= LEAD) {
      return {
        ...base,
        state: 'soon',
        confirmed: upcoming.announced,
        from: upcoming.from,
        to: upcoming.to,
        daysToStart: n,
        countdownDays: upcoming.announced ? n : undefined,
        peakSoon: upcoming.announced && n <= PEAK_SOON_DAYS,
        why: `starts ${upcoming.from} in ${n} days${upcoming.announced ? '' : ' (last season’s dates)'}`,
      };
    }
    return {
      ...base,
      state: 'off',
      confirmed: false,
      from: upcoming.from,
      to: upcoming.to,
      daysToStart: n,
      peakSoon: false,
      why: `next run starts ${upcoming.from}${upcoming.announced ? '' : ' (last season’s dates)'}`,
    };
  }
  return { ...base, state: 'off', confirmed: false, peakSoon: false, why: 'no upcoming dates' };
}

/**
 * On a closed day during a lit run: the first later night in the same run when the venue is
 * open, with that night's hours. Undefined when the run ends before the venue reopens.
 */
export function nextOpenNight(
  il: PublicIllumination,
  place: Pick<PublicPlace, 'closures' | 'one_off_closures'>,
  today: string,
): { date: string; hoursJa?: string } | undefined {
  const run = datedEditions(il, today).find((e) => e.from <= today && today <= e.to);
  if (!run) return undefined;
  for (let d = addDays(today, 1); d <= run.to; d = addDays(d, 1)) {
    if (closedToday(place, d)) continue;
    const hours = hoursOn(run.hours, d);
    return { date: d, hoursJa: hours?.hours_ja };
  }
  return undefined;
}

// ---------- closures

/**
 * Is the venue closed today? Precedence, highest first:
 *  closures.csv row > dates_open / periods_open > dates_closed / fixed_dates > weekly day off.
 * No closures data -> open (不定休/unknown shows no pill).
 */
export function closedToday(
  place: Pick<PublicPlace, 'closures' | 'one_off_closures'>,
  today: string,
): boolean {
  if (place.one_off_closures.some((c) => c.date === today)) return true;
  const c = place.closures;
  if (!c) return false;
  if (c.dates_open?.includes(today)) return false;
  if (c.periods_open?.some((p) => p.from <= today && today <= p.to)) return false;
  if (c.dates_closed?.includes(today)) return true;
  if (c.fixed_dates?.includes(today.slice(5))) return true;
  return c.weekly?.includes(weekdayOf(today)) ?? false;
}

/** Closures data past its valid_until (flag for the morning digest; still applied). */
export function closuresExpired(place: Pick<PublicPlace, 'closures'>, today: string): boolean {
  const until = place.closures?.valid_until;
  return until !== undefined && today > until;
}

// ---------- pin choice

export type FeatureState = PlantingState | IlluminationState;

/**
 * Tier, highest wins: 見頃 or lit illumination 5 > 咲き始め 4 > 見頃過ぎ 3 >
 * まもなく 2 (plantings and illuminations before their start) > シーズン外 1.
 */
export function rank(s: FeatureState): number {
  if (s.type === 'illumination') return s.state === 'lit' ? 5 : s.state === 'soon' ? 2 : 1;
  return { 2: 5, 1: 4, 3: 3, 0: 2, 4: 1 }[s.level];
}

/** Start of a まもなく feature in epoch ms, so plantings and illuminations compare on one scale. */
function soonStart(s: FeatureState): number | undefined {
  const start = s.type === 'illumination' ? s.from : s.window?.start;
  return start === undefined ? undefined : Date.parse(start);
}

/**
 * The one order for pins, the list, group pins and name collisions (CLAUDE.md, "Pin choice").
 * Highest wins, key by key: tier; confirmed before estimate (an illumination is confirmed when
 * its dates are announced); fresh before aging (announced dates count as fresh); a planting with
 * a report before an illumination; featured; 咲き始め higher %, まもなく sooner start; then id so
 * the result is stable. End dates play no part.
 */
export function compareFeatures(a: FeatureState, b: FeatureState): number {
  const keys = (s: FeatureState): number[] => {
    const reported = s.type === 'planting' && s.confirmed;
    let stage = 0;
    if (s.type === 'planting' && s.level === STARTING) stage = s.bloomPct ?? 0;
    if (rank(s) === 2) stage = -(soonStart(s) ?? Infinity);
    return [
      rank(s),
      s.confirmed ? 1 : 0,
      s.type === 'planting' && s.freshness === 'aging' ? 0 : 1,
      reported ? 1 : 0,
      s.featured ? 1 : 0,
      stage,
    ];
  };
  const ka = keys(a);
  const kb = keys(b);
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i]) return kb[i]! - ka[i]!;
  }
  return a.id.localeCompare(b.id);
}

export function featureStates(place: PublicPlace, today: string): FeatureState[] {
  return [
    ...place.plantings.map((p) => plantingState(p, today)),
    ...place.illuminations.map((il): IlluminationState => {
      const s = illuminationState(il, today);
      if (s.state !== 'lit' || !closedToday(place, today)) return s;
      return { ...s, closedTonight: true, nextNight: nextOpenNight(il, place, today) };
    }),
  ];
}

/** The feature that fronts the place's pin. Venue closures never affect it. */
export function choosePin(states: FeatureState[]): FeatureState | undefined {
  return [...states].sort(compareFeatures)[0];
}

// ---------- festivals, filters, page order

type PublicFestivalEdition = PublicFestival['editions'][number];

/** A festival edition that runs today (dated, not cancelled). */
const runsOn = (e: PublicFestivalEdition, today: string) =>
  !e.cancelled && !!e.from && !!e.to && e.from <= today && today <= e.to;

/** The year a festival edition ID ends in (`mito-ume-matsuri-2027` -> 2027); the build checks it. */
export function editionYear(id: string): number | undefined {
  const m = id.match(/-(\d{4})$/);
  return m ? +m[1]! : undefined;
}

/** Festivals at this place with an edition running today: the map's blue dot. */
export function festivalsOn(
  festivals: PublicFestival[],
  placeId: string,
  today: string,
): PublicFestival[] {
  return festivals.filter(
    (f) => f.place_ids.includes(placeId) && f.editions.some((e) => runsOn(e, today)),
  );
}

/** One row of the place page's イベント section. */
export interface FestivalEvent {
  festival: PublicFestival;
  status: 'on' | 'upcoming' | 'cancelled';
  /** The edition's dates (on, upcoming). */
  from?: string;
  to?: string;
  /** The cancelled edition's year, for 「2027年は中止」. */
  year?: number;
}

/**
 * The イベント section (CLAUDE.md, "イベント / Events section", "Cancelled"). Per festival, the first
 * that applies:
 *  1. 開催中: an edition runs today.
 *  2. 開催予定: a planting it celebrates here is in season, and an announced edition starts later.
 *  3. 中止: a planting it celebrates here is in season and not yet past 見頃, and the edition for
 *     that season's year (from its ID) is cancelled.
 * Order: 開催中, then 開催予定 by start, then 中止.
 */
export function festivalEvents(
  festivals: PublicFestival[],
  placeId: string,
  features: FeatureState[],
  today: string,
): FestivalEvent[] {
  const out: FestivalEvent[] = [];
  for (const f of festivals) {
    if (!f.place_ids.includes(placeId)) continue;
    const on = f.editions.find((e) => runsOn(e, today));
    if (on) {
      out.push({ festival: f, status: 'on', from: on.from, to: on.to });
      continue;
    }
    const plantings = features.filter(
      (s): s is PlantingState =>
        s.type === 'planting' && f.planting_ids.includes(s.id) && s.level !== OUT_OF_SEASON,
    );
    if (!plantings.length) continue;
    const upcoming = f.editions
      .filter((e) => !e.cancelled && e.dates_announced && e.from && e.from > today)
      .sort((a, b) => a.from!.localeCompare(b.from!))[0];
    if (upcoming) {
      out.push({ festival: f, status: 'upcoming', from: upcoming.from, to: upcoming.to });
      continue;
    }
    const years = new Set(
      plantings.filter((s) => s.level <= PEAK && s.window).map((s) => +s.window!.start.slice(0, 4)),
    );
    const cancelled = f.editions.find((e) => e.cancelled && years.has(editionYear(e.id)!));
    if (cancelled) out.push({ festival: f, status: 'cancelled', year: editionYear(cancelled.id) });
  }
  const order = { on: 0, upcoming: 1, cancelled: 2 };
  return out.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      (a.from ?? '').localeCompare(b.from ?? '') ||
      a.festival.id.localeCompare(b.festival.id),
  );
}

/** The stage filter (CLAUDE.md, "Filters"). シーズン中 is the default. */
export type StageFilter = 'in-season' | 'peak' | 'festivals' | 'all';
/** The feature filter: すべての種類 ('all'), a species id, or イルミネーション ('illumination'). */
export type FeatureFilter = string;
export interface Filters {
  stage: StageFilter;
  feature: FeatureFilter;
}
export const DEFAULT_FILTERS: Filters = { stage: 'in-season', feature: 'all' };
/** What a shared link to a hidden place resets both chips to. */
export const LOOSEST_FILTERS: Filters = { stage: 'all', feature: 'all' };

export interface PlaceStatus {
  place: PublicPlace;
  pin: FeatureState | undefined;
  features: FeatureState[];
  /** Festivals running today (the blue dot, the 開催中のイベント filter). */
  festivals: PublicFestival[];
  /** The place page's イベント section: 開催中, 開催予定, 中止. */
  events: FestivalEvent[];
  closed: boolean;
}

export function placeStatus(
  place: PublicPlace,
  festivals: PublicFestival[],
  today: string,
): PlaceStatus {
  const features = featureStates(place, today);
  return {
    place,
    pin: choosePin(features),
    features: pageOrder(features),
    festivals: festivalsOn(festivals, place.id, today),
    events: festivalEvents(festivals, place.id, features, today),
    closed: closedToday(place, today),
  };
}

const isOff = (s: FeatureState) =>
  s.type === 'illumination' ? s.state === 'off' : s.level === OUT_OF_SEASON;

/** A festival on today at this place lists the planting in its `planting_ids`. */
function festivalOnFor(ps: PlaceStatus, s: FeatureState): boolean {
  return s.type === 'planting' && ps.festivals.some((f) => f.planting_ids.includes(s.id));
}

function matchesStage(ps: PlaceStatus, s: FeatureState, stage: StageFilter): boolean {
  switch (stage) {
    case 'all':
      return true;
    case 'in-season':
      return !isOff(s);
    case 'peak':
      return s.type === 'planting' && s.level === PEAK;
    case 'festivals':
      return festivalOnFor(ps, s);
  }
}

function matchesFeature(s: FeatureState, feature: FeatureFilter): boolean {
  if (feature === 'all') return true;
  if (feature === 'illumination') return s.type === 'illumination';
  return s.type === 'planting' && s.species === feature;
}

/** The place's features that match both filters (CLAUDE.md, "Filters"). */
function matching(ps: PlaceStatus, f: Filters): FeatureState[] {
  return ps.features.filter((s) => matchesFeature(s, f.feature) && matchesStage(ps, s, f.stage));
}

/**
 * A place passes when one of its features matches both filters: 見頃のみ + 梅 needs a 梅 planting
 * at 見頃, not 見頃 anywhere plus 梅 somewhere. シーズン中: not シーズン外. 見頃のみ: a planting at
 * 見頃. 開催中のイベント: a planting whose festival is on today. すべての時期: anything.
 */
export function passesFilters(ps: PlaceStatus, f: Filters): boolean {
  return matching(ps, f).length > 0;
}

/**
 * The pin under the filters: the usual pin choice, made among the features matching both. At the
 * defaults that's the normal pin (the best feature is in season whenever any is). With nothing
 * matching (the open place, kept on the map whatever the filters), the normal pin.
 */
export function pinForFilters(ps: PlaceStatus, f: Filters): FeatureState | undefined {
  const candidates = matching(ps, f);
  return candidates.length ? choosePin(candidates) : ps.pin;
}

/** Where a feature sits in a rolling year: the start of its current season, else its next one. */
function rollingStart(s: FeatureState): string {
  return s.type === 'illumination'
    ? (s.from ?? '9999')
    : ((isOff(s) ? s.nextWindow?.start : s.window?.start) ?? '9999');
}

/**
 * The feature filter's species in rolling-year order: species with a planting in season first
 * (earliest start on top), then upcoming ones by their next start. A species' start is its
 * earliest planting's. Species with no planting are left out; ties go by id.
 */
export function speciesOrder(statuses: PlaceStatus[]): string[] {
  const key = new Map<string, { off: boolean; start: string }>();
  for (const ps of statuses)
    for (const s of ps.features) {
      if (s.type !== 'planting') continue;
      const k = { off: isOff(s), start: rollingStart(s) };
      const had = key.get(s.species);
      if (!had || (had.off && !k.off) || (had.off === k.off && k.start < had.start))
        key.set(s.species, k);
    }
  return [...key]
    .sort(
      ([a, x], [b, y]) =>
        Number(x.off) - Number(y.off) || x.start.localeCompare(y.start) || a.localeCompare(b),
    )
    .map(([id]) => id);
}

export interface FilterMenus {
  /** Stage options in menu order, each greyed when it would show no place with the feature. */
  stage: { id: StageFilter; enabled: boolean }[];
  /** Feature options to list: すべての種類, the species, イルミネーション last. Options that would
   *  show no place with the stage are left out, except the one chosen. */
  feature: FeatureFilter[];
  /** × resets to the default, so it's greyed when that option is. */
  stageResetEnabled: boolean;
  featureResetEnabled: boolean;
}

export const STAGE_FILTERS: readonly StageFilter[] = ['in-season', 'peak', 'festivals', 'all'];

/** What each chip's menu offers, counted over all places (never just the visible area). */
export function filterMenus(statuses: PlaceStatus[], f: Filters): FilterMenus {
  const any = (g: Filters) => statuses.some((ps) => passesFilters(ps, g));
  const stage = STAGE_FILTERS.map((id) => ({ id, enabled: any({ ...f, stage: id }) }));
  const feature = ['all', ...speciesOrder(statuses), 'illumination'].filter(
    (id) => id === f.feature || any({ ...f, feature: id }),
  );
  return {
    stage,
    feature,
    stageResetEnabled: any({ ...f, stage: DEFAULT_FILTERS.stage }),
    featureResetEnabled: any({ ...f, feature: DEFAULT_FILTERS.feature }),
  };
}

/**
 * Place page: illuminations in their run first, then everything in a rolling year from today:
 * in season first (earliest start on top), then upcoming by start date (finished ones end up last).
 */
export function pageOrder(states: FeatureState[]): FeatureState[] {
  const group = (s: FeatureState) =>
    s.type === 'illumination' && s.state === 'lit' ? 0 : isOff(s) ? 2 : 1;
  return [...states].sort(
    (a, b) =>
      group(a) - group(b) ||
      rollingStart(a).localeCompare(rollingStart(b)) ||
      a.id.localeCompare(b.id),
  );
}
