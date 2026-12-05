// The status line under each place in the list (CLAUDE.md: source, age, 分咲き figure and dates
// go in the list, never on the pin). One pure function per feature state; tested.

import { t, type Lang } from './i18n';
import { daysBetween } from './lib/dates';
import {
  compareFeatures,
  type FeatureState,
  type HoursRow,
  type PlaceStatus,
  type WindowInstance,
} from './lib/status';

/** The visible map area: west, south, east, north (MapView reports it). */
export type ViewBounds = [number, number, number, number];

const inside = (ps: PlaceStatus, [w, s, e, n]: ViewBounds) =>
  ps.place.lng >= w && ps.place.lng <= e && ps.place.lat >= s && ps.place.lat <= n;

/** Places that pass the filter and are on screen, best pin first (CLAUDE.md, "List"). */
export function listedPlaces(places: PlaceStatus[], bounds: ViewBounds | null): PlaceStatus[] {
  return places
    .filter((ps) => ps.pin && (!bounds || inside(ps, bounds)))
    .sort((a, b) => compareFeatures(a.pin!, b.pin!));
}

/** The list's count line: 一覧（Nか所） / "List (N places)". */
export function listCountText(n: number, lang: Lang): string {
  return n === 1 ? t('listCountOne', lang) : t('listCount', lang).replace('{n}', String(n));
}

export interface RowText {
  /** The main part: stage figure, tonight's hours, usual window… */
  main: string;
  /** The secondary part, shown smaller after a gap: source and age, end date, last check. */
  sub: string;
  /** Aging report: the secondary part (source and age) is shown prominently. */
  aging: boolean;
}

/** 2027-02-05 -> 2/5 (both languages). */
export const md = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;

const THIRDS = {
  ja: ['上旬', '中旬', '下旬'],
  en: ['early', 'mid', 'late'],
};
const MONTHS_EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** A window edge as month + third: "2027-02-21" -> 2月下旬 / late Feb. */
function monthThird(iso: string, lang: Lang): string {
  const m = +iso.slice(5, 7);
  const d = +iso.slice(8, 10);
  const third = THIRDS[lang][d <= 10 ? 0 : d <= 20 ? 1 : 2];
  return lang === 'ja' ? `${m}月${third}` : `${third} ${MONTHS_EN[m - 1]}`;
}

/** 例年 2月下旬〜3月上旬 / Usually late Feb – early Mar (one third only when both ends match). */
export function usualWindowText(w: WindowInstance, lang: Lang): string {
  const a = monthThird(w.start, lang);
  const b = monthThird(w.end, lang);
  if (lang === 'ja') return `例年 ${a === b ? a : `${a}〜${b}`}`;
  return `Usually ${a === b ? a : `${a} – ${b}`}`;
}

function ageText(days: number, lang: Lang): string {
  if (lang === 'ja') return days === 0 ? '今日' : days === 1 ? '昨日' : `${days}日前`;
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

const REPORT_KIND = {
  official: { ja: '公式', en: 'Official' },
  admin: { ja: '編集部', en: 'Our check' },
  user: { ja: '投稿', en: 'Visitor report' },
} as const;

/** An illumination with no announced run ahead (CLAUDE.md, "Dates and lighting hours"). */
const UNANNOUNCED = { ja: '日程未発表', en: 'Dates not announced yet' };

/** 期間 / Dates: 12/1〜12/25, English 12/1 – 12/25; one day alone when from = to. */
export function periodText(from: string, to: string, lang: Lang): string {
  if (from === to) return md(from);
  return lang === 'ja' ? `${md(from)}〜${md(to)}` : `${md(from)} – ${md(to)}`;
}

/** One hours row's hours: R's English when there is one, else the Japanese as is. */
const rowHours = (h: HoursRow, lang: Lang) => (lang === 'en' && h.hours_en) || h.hours_ja;

/** One hours row's hours, with its note in brackets (English falls back to the Japanese note). */
function hoursWithNote(h: HoursRow, lang: Lang): string {
  const hours = rowHours(h, lang);
  const note = (lang === 'en' && h.note_en) || h.note_ja;
  if (!note) return hours;
  return lang === 'ja' ? `${hours}（${note}）` : `${hours} (${note})`;
}

/**
 * 点灯時間 / Hours, the same whatever today is (CLAUDE.md, "Illumination states"):
 * rows in date order (a longer row first where two start together); a row covering the whole run
 * shows its hours alone, any other row its dates first. Empty with no rows.
 */
export function hoursText(rows: HoursRow[] | undefined, from: string, to: string, lang: Lang) {
  return [...(rows ?? [])]
    .sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to))
    .map((h) => {
      const hours = hoursWithNote(h, lang);
      return h.from === from && h.to === to ? hours : `${periodText(h.from, h.to, lang)} ${hours}`;
    })
    .join(lang === 'ja' ? '、' : '; ');
}

/** The list's short form: the longest row's hours alone (the place page lists them all). */
function mainHours(rows: HoursRow[] | undefined, lang: Lang): string {
  const row = [...(rows ?? [])].sort(
    (a, b) => daysBetween(b.from, b.to) - daysBetween(a.from, a.to),
  )[0];
  return row ? rowHours(row, lang) : '';
}

/** The status line for one feature on `today` (CLAUDE.md, Status lines). Empty = nothing to show. */
export function rowText(s: FeatureState, today: string, lang: Lang): RowText {
  const line = (main: string, sub = '', aging = false): RowText => ({ main, sub, aging });
  const ja = lang === 'ja';

  if (s.type === 'illumination') {
    // The same from the lead-up to the last night: 期間, then the hours (CLAUDE.md, "Illumination
    // states"). A closed night needs nothing here: the place's 本日休園 says it.
    // Only announced dates reach here as lit or soon (A8-14c).
    if ((s.state === 'lit' || s.state === 'soon') && s.from && s.to)
      return line(periodText(s.from, s.to, lang), mainHours(s.hours, lang));
    if (s.cancelled) return line(ja ? '今シーズンは中止' : 'Cancelled this season');
    if (s.unannounced) return line(UNANNOUNCED[lang]);
    return line('');
  }

  switch (s.basis) {
    case 'report': {
      const r = s.report!;
      const kind = REPORT_KIND[r.kind as keyof typeof REPORT_KIND]?.[lang] ?? r.kind;
      const age = ageText(s.ageDays ?? daysBetween(r.date, today), lang);
      return line(
        r.detail ?? '',
        ja ? `${kind}（${age}）` : `${kind} (${age})`,
        s.freshness === 'aging',
      );
    }
    case 'forecast':
      if (s.report?.kind === 'forecast') {
        return line(ja ? `予想（${md(s.report.date)}時点）` : `Forecast for ${md(s.report.date)}`);
      }
      return line(s.window ? usualWindowText(s.window, lang) : '');
    case 'last-report': {
      const checked = ja ? `最終確認 ${md(s.report!.date)}` : `Last checked ${md(s.report!.date)}`;
      return line('', checked);
    }
    case 'usual-window':
      return line(s.window ? usualWindowText(s.window, lang) : '');
    case 'off-season':
      return line(
        s.nextWindow ? `${ja ? '次回 ' : 'Next: '}${usualWindowText(s.nextWindow, lang)}` : '',
      );
  }
  return line('');
}
