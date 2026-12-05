// The "no status" flags (CLAUDE.md, "Flags"; plan A8-14b), worked out on every run from data/ and
// the date alone, whatever was checked: the digest shows them only while they're true.
//
//   A planting: its shown status (status.ts, the app's own logic) is an estimate, from its usual
//   咲き始め start (window start − starting_days) to the end of its usual window. Each line says
//   what the map shows and why. One with no source is marked ソースなし. An `admin` row clears it
//   until that row goes stale too; for a planting with no source, until it starts aging.
//   Gone quiet: a planting whose sources have reported it regularly (QUIET_MIN_REPORTS times this
//   season) is flagged once it's been more than QUIET_GAPS times its usual gap without a new
//   report, even while that report is still fresh or aging (goneQuiet).
//   A festival or illumination edition: not announced, from the day the map would show it if it
//   were (an illumination LEAD days before its expected start, as まもなく; a festival at its
//   plantings' season start, as 開催予定) until it's announced, cancelled or its expected run is
//   over. Expected dates as the cadence works them out (schedule-checks.ts, activeEdition).
//
// Pure: takes the validated files, the public data (plantings with their status rows) and today.

import type { DataDocs } from '../scripts/build-data.ts';
import { addDays, daysBetween } from '../src/lib/dates.ts';
import type { PublicData } from '../src/lib/schema.ts';
import {
  DEFAULT_STARTING_DAYS,
  FRESHNESS,
  LEAD,
  plantingState,
  seasonOf,
  STAGE_LABELS,
  windowForDate,
  windowInstances,
} from '../src/lib/status.ts';
import type { Flag } from './flags.ts';
import {
  activeEdition,
  festivalEd,
  illuminationEd,
  plantingSeasonStart,
  type ActiveEdition,
} from './schedule-checks.ts';

const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
const later = (a: string, b: string) => (a > b ? a : b);
const NO_SOURCE = 'ソースなし';

/** Every no-status flag on `today`: plantings first, then festival and illumination editions. */
export function assessPlantings(docs: DataDocs, data: PublicData, today: string): Flag[] {
  return [...plantingFlags(docs, data, today), ...editionFlags(docs, today)];
}

/** The sources covering an ID, by kind of list. */
function sourcesOf(docs: DataDocs, id: string) {
  return docs.sources.filter(
    (s) =>
      s.planting_ids?.includes(id) ||
      s.festival_ids?.includes(id) ||
      s.illumination_ids?.includes(id),
  );
}

export function plantingFlags(docs: DataDocs, data: PublicData, today: string): Flag[] {
  const species = new Map(docs.species.map((s) => [s.id, s.name_ja]));
  const out: Flag[] = [];
  for (const place of data.places) {
    for (const pl of place.plantings ?? []) {
      const days = pl.starting_days ?? DEFAULT_STARTING_DAYS;
      const st = plantingState(pl, today);
      const sources = sourcesOf(docs, pl.id);
      const name = `${species.get(pl.species) ?? pl.species}${pl.species_variety ? `（${pl.species_variety}）` : ''}`;
      // Gone quiet: any time in season (a late year can run past the window), while the map still
      // trusts the report; once stale, the flag below takes over.
      if (st.confirmed && sources.length) {
        const quiet = goneQuiet(pl, today, days);
        if (quiet)
          out.push({
            kind: 'no-status',
            source_id: quiet.last.source_id ?? sources[0]!.id,
            subject: pl.id,
            text: `${name}: ${STAGE_LABELS[pl.kind][quiet.last.level]?.ja ?? quiet.last.level} ${md(quiet.last.date)} (official), usually every ${quiet.gap} day${quiet.gap === 1 ? '' : 's'}, nothing since: quiet ${quiet.silent} days; ${sources.map((s) => s.url).join(' ')}`,
            since: quiet.since,
          });
        continue;
      }
      // Inside the flag span: the usual 咲き始め start to the end of the usual window.
      const w = windowInstances(pl, today).find(
        (x) => addDays(x.start, -days) <= today && today <= x.end,
      );
      if (!w) continue;
      const spanStart = addDays(w.start, -days);
      const r = st.report;
      const label = (level: number) => STAGE_LABELS[pl.kind][level]?.ja ?? `level ${level}`;

      // No source: flagged from the day its report starts aging, while the map still trusts it,
      // so R re-checks before it goes stale (R, 2026-12-05: nothing else would prompt a check).
      if (st.confirmed) {
        if (sources.length || st.freshness !== 'aging' || !r || r.level >= 4) continue;
        const limits = FRESHNESS[r.level as 0 | 1 | 2 | 3];
        const agingSince = addDays(r.date, limits.fresh + 1);
        out.push({
          kind: 'no-status',
          source_id: '',
          subject: pl.id,
          text: `${name}: ${r.kind} row ${label(r.level)} ${md(r.date)}, aging since ${md(agingSince)}, stale from ${md(addDays(r.date, limits.aging + 1))}; ${NO_SOURCE}`,
          since: later(spanStart, agingSince),
        });
        continue;
      }

      const stage = label(st.level);
      // Stale since: the day after its aging limit (status.ts, FRESHNESS).
      const staleSince =
        r && r.level < 4
          ? addDays(r.date, FRESHNESS[r.level as 0 | 1 | 2 | 3].aging + 1)
          : undefined;
      const why =
        st.basis === 'usual-window'
          ? 'usual window'
          : st.basis === 'forecast'
            ? `forecast${r ? ` ${md(r.date)}` : ''}`
            : 'last report';
      const reportText = r
        ? `last report ${label(r.level)} ${md(r.date)} (${r.kind}), stale since ${md(staleSince ?? r.date)}`
        : 'no report yet this season';
      const where = sources.length
        ? sources.map((s) => s.url).join(' ')
        : `${NO_SOURCE}${st.basis === 'usual-window' ? '：例年の見頃で表示中' : ''}`;
      out.push({
        kind: 'no-status',
        source_id: sources[0]?.id ?? '',
        subject: pl.id,
        text: `${name}: shows ${stage} (estimate: ${why}); ${reportText}; ${where}`,
        since: staleSince ? later(spanStart, staleSince) : spanStart,
      });
    }
  }
  return out;
}

/** Reports from its sources this season before a planting counts as having a rhythm. */
export const QUIET_MIN_REPORTS = 3;
/** Gone quiet = more than this many times its usual gap since the last report. */
export const QUIET_GAPS = 2;

/**
 * A planting whose sources have a rhythm (QUIET_MIN_REPORTS official rows this season) and have
 * now gone more than QUIET_GAPS times its usual gap (the median between those rows) without a new
 * one, or undefined. Why (R, 2026-12-05): a source posting 見頃 every 2 days that stops has most
 * likely stopped because it's over, while the stage limits would keep 見頃 confirmed for 8 days.
 */
export function goneQuiet(
  pl: PublicData['places'][number]['plantings'][number],
  today: string,
  startingDays: number,
) {
  const w = windowForDate(pl, today, startingDays);
  if (!w) return undefined;
  const from = seasonOf(w, startingDays).from;
  const rows = pl.statuses
    .filter((s) => s.kind === 'official' && s.date >= from && s.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const dates = [...new Set(rows.map((s) => s.date))];
  if (dates.length < QUIET_MIN_REPORTS) return undefined;
  const gaps = dates
    .slice(1)
    .map((d, i) => daysBetween(dates[i]!, d))
    .sort((a, b) => a - b);
  const gap = gaps[Math.floor((gaps.length - 1) / 2)]!; // the median (lower middle)
  const last = rows.at(-1)!;
  const silent = daysBetween(last.date, today);
  if (silent <= QUIET_GAPS * gap) return undefined;
  return { last, gap, silent, since: addDays(last.date, QUIET_GAPS * gap + 1) };
}

export function editionFlags(docs: DataDocs, today: string): Flag[] {
  const plantings = new Map(
    docs.places.flatMap((p) => p.plantings ?? []).map((pl) => [pl.id, pl] as const),
  );
  const startingDays = new Map(docs.species.map((s) => [s.id, s.starting_days]));
  const days = (pl: { species: string }) => startingDays.get(pl.species) ?? DEFAULT_STARTING_DAYS;
  const out: Flag[] = [];

  const flag = (id: string, name: string, active: ActiveEdition, showFrom: string | undefined) => {
    const from = active.expectedFrom;
    const to = active.expectedTo ?? from;
    if (active.announced || active.cancelled || !from || !showFrom || !to) return;
    if (today < showFrom || today > to) return;
    const sources = sourcesOf(docs, id);
    const basis =
      active.basis === 'last-edition' ? 'last season one year on' : "its plantings' season";
    out.push({
      kind: 'no-status',
      source_id: sources[0]?.id ?? '',
      subject: id,
      text: `${name} ${active.label}: dates not announced; expected ${md(from)} (${basis}); the map shows nothing; ${sources.length ? sources.map((s) => s.url).join(' ') : NO_SOURCE}`,
      since: showFrom,
    });
  };

  for (const f of docs.festivals) {
    const seasonStart = (year: number) => plantingSeasonStart(f, plantings, days, year);
    const active = activeEdition(f.editions.map(festivalEd), today, seasonStart);
    // Shown (as 開催予定) from its plantings' season start; never later than its own start.
    const year = active.expectedFrom ? +active.expectedFrom.slice(0, 4) : active.year;
    const start = seasonStart(year);
    const showFrom =
      start && active.expectedFrom
        ? start < active.expectedFrom
          ? start
          : active.expectedFrom
        : active.expectedFrom;
    flag(f.id, f.name_ja, active, showFrom);
  }
  for (const p of docs.places)
    for (const il of p.illuminations ?? []) {
      const active = activeEdition(il.editions.map(illuminationEd), today, () => undefined);
      const showFrom = active.expectedFrom && addDays(active.expectedFrom, -LEAD);
      // An illumination's edition is its season (2027-28), assumed or not.
      const season = `${active.year}-${String((active.year + 1) % 100).padStart(2, '0')}`;
      flag(
        il.id,
        il.name_ja ?? `${p.name_ja} イルミネーション`,
        { ...active, label: season },
        showFrom,
      );
    }
  return out;
}
