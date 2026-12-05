import { describe, expect, it } from 'vitest';
import { hoursText } from '../listText';
import { buildData } from '../../scripts/build-data.ts';
import { addDays, daysBetween, seasonLabel, thirdEnd, todayJst, weekdayOf } from './dates';
import type { PublicFestival, PublicPlace, PublicPlanting, PublicStatus } from './schema';
import {
  choosePin,
  closedToday,
  closuresExpired,
  festivalsOn,
  illuminationState,
  pageOrder,
  filterMenus,
  passesFilters,
  pinForFilters,
  speciesOrder,
  type Filters,
  placeStatus,
  plantingState,
  type FeatureState,
  type IlluminationState,
  type PlantingState,
} from './status';

// ---------- builders

type Status = Partial<PublicStatus> & Pick<PublicStatus, 'date' | 'level'>;

function planting(
  over: Omit<Partial<PublicPlanting>, 'statuses'> & { statuses?: Status[] } = {},
): PublicPlanting {
  const { statuses = [], ...rest } = over;
  const defaults: Omit<PublicStatus, 'date' | 'level'> = {
    planting_id: 'p-ume',
    kind: 'official',
    source_id: 'src',
  };
  return {
    id: 'p-ume',
    kind: 'bloom',
    species: 'ume',
    windows: [{ start: '02-3', end: '03-1' }], // 2/21 – 3/10
    starting_days: 7, // 咲き始め 2/14 – 2/20, 開花前 1/31 – 2/13
    statuses: statuses.map((s) => ({ ...defaults, ...s })),
    ...rest,
  } as PublicPlanting;
}

type Illumination = PublicPlace['illuminations'][number];
function illumination(editions: Illumination['editions']): Illumination {
  return { id: 'p-lights', kind: 'illumination', name_ja: 'イルミ', editions };
}

function place(over: Partial<PublicPlace> = {}): PublicPlace {
  return {
    id: 'p',
    name_ja: '公園',
    prefecture: 'ibaraki',
    municipality: '水戸市',
    lat: 36.3,
    lng: 140.4,
    plantings: [],
    illuminations: [],
    one_off_closures: [],
    festival_ids: [],
    ...over,
  } as PublicPlace;
}

const state = (p: PublicPlanting, today: string) => plantingState(p, today);

// ---------- dates

describe('dates', () => {
  it("gives Japan's date, not the visitor's", () => {
    // 2027-02-21 23:30 in California is already 2027-02-22 16:30 in Japan.
    expect(todayJst(new Date('2027-02-22T07:30:00Z'))).toBe('2027-02-22');
    // 2027-02-22 08:59 JST is still 2027-02-21 23:59 UTC.
    expect(todayJst(new Date('2027-02-21T23:59:00Z'))).toBe('2027-02-22');
    expect(todayJst(new Date('2027-02-21T14:59:00Z'))).toBe('2027-02-21');
  });

  it('turns month-thirds into dates, including February and leap years', () => {
    expect(thirdEnd('02-3', 2027)).toBe('2027-02-28');
    expect(thirdEnd('02-3', 2028)).toBe('2028-02-29');
    expect(thirdEnd('04-2', 2027)).toBe('2027-04-20');
  });

  it('labels illumination seasons across the new year', () => {
    expect(seasonLabel('2026-11-30')).toBe('2026-27');
    expect(seasonLabel('2027-01-15')).toBe('2026-27');
    expect(seasonLabel('2027-07-01')).toBe('2027-28');
  });

  it('knows weekdays and day differences', () => {
    expect(weekdayOf('2027-02-23')).toBe('tue');
    expect(daysBetween('2027-02-27', '2027-03-02')).toBe(3);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

// ---------- lead window and off season

describe('usual window only (no reports)', () => {
  const p = planting(); // window 2/21 – 3/10

  it('is シーズン外 before the 開花前 period', () => {
    expect(state(p, '2027-01-30')).toMatchObject({ level: 4, basis: 'off-season' });
  });

  it('is 開花前 for 14 days before 咲き始め, as an estimate', () => {
    expect(state(p, '2027-01-31')).toMatchObject({
      level: 0,
      confirmed: false,
      basis: 'usual-window',
    });
    expect(state(p, '2027-02-13')).toMatchObject({ level: 0 });
  });

  it("is 咲き始め for the species' starting_days before the window, half filled", () => {
    expect(state(p, '2027-02-14')).toMatchObject({ level: 1, confirmed: false, bloomPct: 50 });
    expect(state(p, '2027-02-20')).toMatchObject({ level: 1 });
  });

  it('uses each species’ own number of 咲き始め days', () => {
    const quick = planting({ starting_days: 3 }); // 咲き始め 2/18 – 2/20
    expect(state(quick, '2027-02-17').level).toBe(0);
    expect(state(quick, '2027-02-18').level).toBe(1);
    const none = planting({ starting_days: 0 });
    expect(state(none, '2027-02-20').level).toBe(0);
    expect(state(none, '2027-02-21').level).toBe(2);
  });

  it('is 見頃 inside the window, 見頃過ぎ for 10 days after, then シーズン外', () => {
    expect(state(p, '2027-02-21').level).toBe(2);
    expect(state(p, '2027-03-10').level).toBe(2);
    expect(state(p, '2027-03-11').level).toBe(3);
    expect(state(p, '2027-03-20').level).toBe(3);
    expect(state(p, '2027-03-21').level).toBe(4);
  });

  it('points at next year’s window when out of season', () => {
    expect(state(p, '2027-06-01').window).toEqual({ start: '2028-02-21', end: '2028-03-10' });
  });

  it('never shows the clock badge from a usual window alone', () => {
    expect(state(p, '2027-02-18').peakSoon).toBe(false);
  });
});

describe('season rollover', () => {
  it('handles a window that crosses the new year', () => {
    const p = planting({ windows: [{ start: '12-3', end: '01-2' }] }); // 12/21 – 1/20
    expect(state(p, '2026-12-10').level).toBe(0);
    expect(state(p, '2027-01-05').level).toBe(2);
    expect(state(p, '2027-01-05').window).toEqual({ start: '2026-12-21', end: '2027-01-20' });
    expect(state(p, '2027-01-25').level).toBe(3);
  });

  it('handles a lead window that starts in the previous year', () => {
    const p = planting({ windows: [{ start: '01-1', end: '01-3' }] }); // 1/1 – 1/31
    expect(state(p, '2026-12-27').level).toBe(1);
    expect(state(p, '2026-12-20').level).toBe(0);
    expect(state(p, '2026-12-10').level).toBe(4);
  });

  it('uses the right one of two windows (spring and autumn roses)', () => {
    const p = planting({
      windows: [
        { start: '05-2', end: '06-1' },
        { start: '10-3', end: '11-1' },
      ],
    });
    expect(state(p, '2027-05-20').level).toBe(2);
    expect(state(p, '2027-08-01').level).toBe(4);
    expect(state(p, '2027-08-01').window?.start).toBe('2027-10-21');
    expect(state(p, '2027-10-25').level).toBe(2);
  });

  it('on 2026-11-30 at ひたち海浜公園, the autumn rose is シーズン外 pointing at spring', () => {
    // Past the autumn window's 見頃過ぎ (to 11/20) but still in its season's tail (to 12/10).
    const p = planting({
      windows: [
        { start: '05-2', end: '06-1' },
        { start: '10-3', end: '11-1' },
      ],
    });
    expect(state(p, '2026-11-30')).toMatchObject({
      level: 4,
      basis: 'off-season',
      window: { start: '2027-05-11', end: '2027-06-10' },
      nextWindow: { start: '2027-05-11', end: '2027-06-10' },
    });
  });

  it("doesn't carry last season's reports into this season", () => {
    const p = planting({ statuses: [{ date: '2026-03-01', level: 2 }] });
    expect(state(p, '2027-02-10')).toMatchObject({ level: 0, basis: 'usual-window' });
  });
});

// ---------- reports and freshness

describe('reports', () => {
  it('shows a fresh report as confirmed, with its 分咲き as the ring fill', () => {
    const s = state(
      planting({ statuses: [{ date: '2027-02-20', level: 1, detail: '3分' }] }),
      '2027-02-22',
    );
    expect(s).toMatchObject({
      level: 1,
      confirmed: true,
      basis: 'report',
      freshness: 'fresh',
      ageDays: 2,
      bloomPct: 30,
    });
  });

  it('fills by a share of the planting in bloom (the watcher detail for tree counts)', () => {
    const fill = (detail: string) =>
      state(planting({ statuses: [{ date: '2027-02-20', level: 1, detail }] }), '2027-02-21')
        .bloomPct;
    expect(fill('107本開花（約20%）')).toBe(20);
    expect(fill('開花率 約35%')).toBe(35);
    expect(fill('開花率 約３５％')).toBe(35); // full-width
    expect(fill('5分咲き')).toBe(50);
  });

  it('fills half when there is no 分咲き figure', () => {
    const s = state(planting({ statuses: [{ date: '2027-02-20', level: 1 }] }), '2027-02-21');
    expect(s.bloomPct).toBe(50);
  });

  it('marks it aging past the fresh limit (咲き始め: 3 / 6 days)', () => {
    const p = planting({ statuses: [{ date: '2027-02-15', level: 1 }] });
    expect(state(p, '2027-02-18').freshness).toBe('fresh');
    expect(state(p, '2027-02-19')).toMatchObject({ freshness: 'aging', confirmed: true });
    expect(state(p, '2027-02-21')).toMatchObject({ freshness: 'aging', confirmed: true });
  });

  it('uses the latest report', () => {
    const p = planting({
      statuses: [
        { date: '2027-02-18', level: 1 },
        { date: '2027-02-24', level: 2 },
      ],
    });
    expect(state(p, '2027-02-25')).toMatchObject({ level: 2, confirmed: true });
  });

  it('counts admin reports as confirmed, and ignores reports dated in the future', () => {
    const p = planting({
      statuses: [
        { date: '2027-02-20', level: 1, kind: 'admin', source_id: undefined },
        { date: '2027-03-01', level: 2 },
      ],
    });
    expect(state(p, '2027-02-21')).toMatchObject({ level: 1, confirmed: true });
  });
});

describe('never backwards', () => {
  it('keeps the highest confirmed level this season', () => {
    const p = planting({
      statuses: [
        { date: '2027-02-24', level: 2 },
        { date: '2027-02-26', level: 1, kind: 'admin', source_id: undefined },
      ],
    });
    expect(state(p, '2027-02-27').level).toBe(2);
  });

  it('a forecast cannot lower the level either', () => {
    const p = planting({
      statuses: [
        { date: '2027-02-01', level: 2 },
        { date: '2027-02-15', level: 1, kind: 'forecast' },
      ],
      windows: [{ start: '01-3', end: '03-2' }],
    });
    expect(state(p, '2027-02-20')).toMatchObject({ level: 2, basis: 'forecast' });
  });
});

describe('stale fallback', () => {
  // 見頃 limits: fresh 4, aging 8.
  const report = { date: '2027-02-22', level: 2 as const };

  it('1. uses a forecast dated after the last report, as an estimate', () => {
    const p = planting({ statuses: [report, { date: '2027-03-01', level: 3, kind: 'forecast' }] });
    expect(state(p, '2027-03-03')).toMatchObject({ level: 3, confirmed: false, basis: 'forecast' });
  });

  it('2. otherwise keeps the last confirmed stage, thin', () => {
    const p = planting({ statuses: [report] });
    expect(state(p, '2027-03-03')).toMatchObject({
      level: 2,
      confirmed: false,
      basis: 'last-report',
      ageDays: 9,
    });
  });

  it('ignores a forecast older than the report', () => {
    const p = planting({ statuses: [{ date: '2027-02-20', level: 3, kind: 'forecast' }, report] });
    expect(state(p, '2027-03-03')).toMatchObject({ basis: 'last-report', level: 2 });
  });

  it('3. uses a forecast when there is no report this season', () => {
    const p = planting({ statuses: [{ date: '2027-02-19', level: 1, kind: 'forecast' }] });
    expect(state(p, '2027-02-20')).toMatchObject({ level: 1, basis: 'forecast', confirmed: false });
  });

  it('a report silent for weeks stays an estimate at its level (no separate "no recent info")', () => {
    const p = planting({
      windows: [{ start: '02-1', end: '04-1' }],
      statuses: [{ date: '2027-02-10', level: 1 }],
    });
    expect(state(p, '2027-03-04')).toMatchObject({
      level: 1,
      basis: 'last-report',
      confirmed: false,
      ageDays: 22,
    });
  });

  describe('after the usual window, a stale 見頃 follows the window down', () => {
    // 弘道館 2026: last post 2/25 (about 見頃), nothing after. Window 2/21 – 3/10, season to 4/9.
    const kodokan = (statuses: Status[]) => planting({ starting_days: 21, statuses });
    const peak = { date: '2027-02-25', level: 2 as const };

    it('stays 見頃 (thin) while the window lasts', () => {
      expect(state(kodokan([peak]), '2027-03-08')).toMatchObject({
        level: 2,
        basis: 'last-report',
      });
    });

    it('is 見頃過ぎ for 10 days after the window, then シーズン外', () => {
      expect(state(kodokan([peak]), '2027-03-11')).toMatchObject({
        level: 3,
        confirmed: false,
        basis: 'last-report',
      });
      expect(state(kodokan([peak]), '2027-03-20').level).toBe(3);
      expect(state(kodokan([peak]), '2027-03-21')).toMatchObject({
        level: 4,
        basis: 'off-season',
      });
    });

    it('does the same to a stale forecast', () => {
      const p = kodokan([peak, { date: '2027-03-01', level: 2, kind: 'forecast' }]);
      expect(state(p, '2027-03-15')).toMatchObject({ level: 3, basis: 'forecast' });
    });

    it('never raises a stale 開花前 or 咲き始め (a late year)', () => {
      const p = kodokan([{ date: '2027-03-05', level: 1 }]);
      expect(state(p, '2027-03-25')).toMatchObject({ level: 1, basis: 'last-report' });
    });

    it('leaves a fresh or aging report alone (a late year)', () => {
      const p = kodokan([{ date: '2027-03-25', level: 2 }]);
      expect(state(p, '2027-03-28')).toMatchObject({ level: 2, confirmed: true });
    });
  });

  it('ignores statuses older than 60 days', () => {
    const p = planting({
      windows: [{ start: '01-1', end: '04-3' }],
      statuses: [{ date: '2027-01-02', level: 1 }],
    });
    expect(state(p, '2027-03-03').basis).toBe('last-report');
    expect(state(p, '2027-03-04').basis).toBe('usual-window');
  });
});

describe('clock badge (planting)', () => {
  const official = { date: '2027-02-20', level: 1 as const };

  it('shows when an official report is current and a sourced forecast puts 見頃 within 5 days', () => {
    const p = planting({
      statuses: [official, { date: '2027-02-26', level: 2, kind: 'forecast' }],
    });
    expect(state(p, '2027-02-21').peakSoon).toBe(true);
  });

  it('not when the forecast is further out', () => {
    const p = planting({
      statuses: [official, { date: '2027-02-28', level: 2, kind: 'forecast' }],
    });
    expect(state(p, '2027-02-21').peakSoon).toBe(false);
  });

  it('not without an official report (admin only)', () => {
    const p = planting({
      statuses: [
        { ...official, kind: 'admin', source_id: undefined },
        { date: '2027-02-24', level: 2, kind: 'forecast' },
      ],
    });
    expect(state(p, '2027-02-21').peakSoon).toBe(false);
  });

  it('not for a forecast with no source', () => {
    const p = planting({
      statuses: [
        official,
        { date: '2027-02-24', level: 2, kind: 'forecast', source_id: undefined },
      ],
    });
    expect(state(p, '2027-02-21').peakSoon).toBe(false);
  });
});

// ---------- illuminations

describe('illuminations', () => {
  const announced = illumination([
    {
      season: '2026-27',
      from: '2026-11-07',
      to: '2027-01-31',
      dates_announced: true,
      hours: [
        { from: '2026-11-07', to: '2026-11-30', hours_ja: '16:30〜20:00' },
        { from: '2026-12-01', to: '2027-01-31', hours_ja: '16:30〜19:00' },
      ],
    },
  ]);

  it('is 点灯中 during its run, carrying all its hours rows whatever the date', () => {
    for (const d of ['2026-11-25', '2027-01-02'])
      expect(illuminationState(announced, d)).toMatchObject({
        state: 'lit',
        confirmed: true,
        from: '2026-11-07',
        to: '2027-01-31',
        hours: announced.editions[0]!.hours,
      });
  });

  it('is まもなく within 14 days of announced dates, with the same rows; clock within 5', () => {
    expect(illuminationState(announced, '2026-10-24')).toMatchObject({
      state: 'soon',
      hours: announced.editions[0]!.hours,
      peakSoon: false,
    });
    expect(illuminationState(announced, '2026-11-03')).toMatchObject({
      state: 'soon',
      peakSoon: true,
    });
    expect(illuminationState(announced, '2026-10-23').state).toBe('off');
  });

  it('is シーズン外 after the run', () => {
    expect(illuminationState(announced, '2027-02-01').state).toBe('off');
  });

  it("never borrows last season's dates: unannounced = シーズン外, 日程未発表 (A8-14c)", () => {
    const placeholder = illumination([
      {
        season: '2025-26',
        from: '2025-11-28',
        to: '2025-12-25',
        dates_announced: true,
        hours: [{ from: '2025-11-28', to: '2025-12-25', hours_ja: '16:30〜20:30' }],
      },
      { season: '2026-27', dates_announced: false },
    ]);
    // Where last season's dates one year on would have given まもなく and 点灯中.
    for (const d of ['2026-11-20', '2026-12-01']) {
      const s = illuminationState(placeholder, d);
      expect(s).toMatchObject({ state: 'off', confirmed: false, unannounced: true });
      expect(s.from).toBeUndefined(); // no borrowed dates to show
    }
  });

  it('dates entered but not announced count as unannounced', () => {
    const il = illumination([
      { season: '2026-27', from: '2026-11-28', to: '2026-12-25', dates_announced: false },
    ]);
    expect(illuminationState(il, '2026-12-01')).toMatchObject({ state: 'off', unannounced: true });
  });

  it('a far-off announced run is シーズン外 without 日程未発表', () => {
    const il = illumination([
      { season: '2026-27', from: '2026-11-28', to: '2026-12-25', dates_announced: true },
    ]);
    const s = illuminationState(il, '2026-10-01');
    expect(s).toMatchObject({ state: 'off', from: '2026-11-28' });
    expect(s.unannounced).toBeUndefined();
  });

  describe('cancelled', () => {
    const lastSeason = {
      season: '2025-26',
      from: '2025-11-28',
      to: '2025-12-25',
      dates_announced: true,
    };

    it('is シーズン外 all season, even with dates: no gold pin', () => {
      const il = illumination([
        {
          season: '2026-27',
          from: '2026-11-07',
          to: '2027-01-31',
          dates_announced: true,
          cancelled: true,
        },
      ]);
      expect(illuminationState(il, '2026-11-25')).toMatchObject({ state: 'off', cancelled: true });
      expect(illuminationState(il, '2026-11-01')).toMatchObject({ state: 'off', cancelled: true });
    });

    it("doesn't borrow last season's dates", () => {
      const il = illumination([
        lastSeason,
        { season: '2026-27', dates_announced: false, cancelled: true },
      ]);
      expect(illuminationState(il, '2026-12-01')).toMatchObject({ state: 'off', cancelled: true });
    });

    it('lends nothing to next season: unannounced, 日程未発表 (A8-14c)', () => {
      const il = illumination([
        {
          season: '2026-27',
          from: '2026-11-07',
          to: '2027-01-31',
          dates_announced: true,
          cancelled: true,
        },
        { season: '2027-28', dates_announced: false },
      ]);
      expect(illuminationState(il, '2027-11-20')).toMatchObject({
        state: 'off',
        unannounced: true,
      });
    });
  });
});

// ---------- closures

describe('closures', () => {
  const p = place({
    closures: {
      weekly: ['tue'],
      fixed_dates: ['12-31', '01-01'],
      dates_closed: ['2027-02-24'],
      dates_open: ['2027-02-23'],
      periods_open: [{ from: '2027-03-26', to: '2027-05-31' }],
      valid_until: '2027-06-30',
    },
    one_off_closures: [{ date: '2027-04-06' }],
  });

  it('applies the weekly day off', () => {
    expect(closedToday(p, '2027-02-16')).toBe(true); // Tue
    expect(closedToday(p, '2027-02-17')).toBe(false);
  });

  it('dates_open beats the weekly day off (holiday Tuesday)', () => {
    expect(closedToday(p, '2027-02-23')).toBe(false);
  });

  it('dates_closed and fixed dates close it', () => {
    expect(closedToday(p, '2027-02-24')).toBe(true);
    expect(closedToday(p, '2026-12-31')).toBe(true);
  });

  it('an open period beats the weekly day off', () => {
    expect(closedToday(p, '2027-04-13')).toBe(false); // Tue inside 3/26–5/31
  });

  it('a closures.csv row beats everything', () => {
    expect(closedToday(p, '2027-04-06')).toBe(true); // Tue inside the open period
  });

  it('no closures data means no pill', () => {
    expect(closedToday(place(), '2027-02-16')).toBe(false);
  });

  it('flags closures past valid_until', () => {
    expect(closuresExpired(p, '2027-06-30')).toBe(false);
    expect(closuresExpired(p, '2027-07-01')).toBe(true);
  });

  it('never changes the pin: a lit illumination stays gold on a closed day', () => {
    const lit = place({
      closures: { weekly: ['tue'] },
      illuminations: [
        illumination([
          { season: '2026-27', from: '2026-11-01', to: '2026-12-31', dates_announced: true },
        ]),
      ],
    });
    const ps = placeStatus(lit, [], '2026-11-17'); // Tuesday
    expect(ps.closed).toBe(true);
    expect(ps.pin).toMatchObject({ type: 'illumination', state: 'lit' });
  });
});

// ---------- pin choice

describe('pin choice', () => {
  const pin = (states: FeatureState[]) => choosePin(states)!;
  const ps = (over: Partial<PlantingState>): PlantingState => ({
    type: 'planting',
    id: 'x',
    species: 'ume',
    kind: 'bloom',
    level: 2,
    confirmed: false,
    basis: 'usual-window',
    peakSoon: false,
    featured: false,
    why: '',
    ...over,
  });

  it('ranks 見頃 = lit illumination > 咲き始め > 見頃過ぎ > まもなく > シーズン外', () => {
    const lit = illuminationState(
      illumination([
        { season: '2026-27', from: '2027-03-01', to: '2027-03-31', dates_announced: true },
      ]),
      '2027-03-05',
    );
    const order = [
      ps({ id: 'off', level: 4 }),
      ps({ id: 'soon', level: 0 }),
      ps({ id: 'past', level: 3 }),
      ps({ id: 'start', level: 1 }),
      ps({ id: 'peak', level: 2 }),
    ];
    expect(pin([...order, lit]).id).toBe('p-lights'); // same tier as 見頃; announced beats estimate
    expect(pin(order).id).toBe('peak');
    expect(pin(order.slice(0, 4)).id).toBe('start');
    expect(pin(order.slice(0, 3)).id).toBe('past');
    expect(pin(order.slice(0, 2)).id).toBe('soon');
  });

  it('featured wins a tie but never jumps a rank', () => {
    const a = ps({ id: 'a', level: 2, window: { start: '2027-04-01', end: '2027-04-30' } });
    const b = ps({
      id: 'b',
      level: 2,
      featured: true,
      window: { start: '2027-04-01', end: '2027-04-10' },
    });
    expect(pin([a, b]).id).toBe('b');
    expect(pin([a, ps({ id: 'c', level: 1, featured: true })]).id).toBe('a');
  });

  const report = (over: Partial<PlantingState>) =>
    ps({ confirmed: true, basis: 'report', freshness: 'fresh', ...over });
  const litLights = (dates_announced: boolean) =>
    illuminationState(
      illumination([{ season: '2026-27', from: '2026-11-07', to: '2026-11-29', dates_announced }]),
      '2026-11-28',
    );

  it('puts a confirmed status before an estimate within a tier', () => {
    expect(pin([ps({ id: 'a' }), report({ id: 'b' })]).id).toBe('b');
    expect(pin([ps({ id: 'a', level: 1 }), report({ id: 'b', level: 1, bloomPct: 10 })]).id).toBe(
      'b',
    );
    // But never across tiers: a confirmed 咲き始め stays below an estimated 見頃.
    expect(pin([ps({ id: 'b', level: 2 }), report({ id: 'a', level: 1 })]).id).toBe('b');
  });

  it('on 2026-11-28 at 偕楽園: announced lights beat the estimated momiji; unannounced ones are シーズン外', () => {
    const momiji = ps({
      id: 'kairakuen-momiji',
      window: { start: '2026-11-11', end: '2026-11-30' },
    });
    expect(pin([momiji, litLights(true)]).id).toBe('p-lights');
    // Unannounced lights are シーズン外 (A8-14c), so the momiji's tier wins whatever the IDs.
    expect(litLights(false).state).toBe('off');
    expect(pin([ps({ id: 'z-momiji' }), litLights(false)]).id).toBe('z-momiji');
  });

  it('puts fresh before aging; announced dates count as fresh', () => {
    expect(pin([report({ id: 'a', freshness: 'aging' }), report({ id: 'b' })]).id).toBe('b');
    expect(pin([report({ id: 'a', freshness: 'aging' }), litLights(true)]).id).toBe('p-lights');
  });

  it('a fresh report beats announced lights on a tie', () => {
    expect(pin([litLights(true), report({ id: 'z-momiji' })]).id).toBe('z-momiji');
  });

  it('ignores end dates: an ending-soon feature neither rises nor sinks', () => {
    const early = { start: '2027-04-01', end: '2027-04-10' };
    const late = { start: '2027-04-01', end: '2027-04-25' };
    expect(
      pin([ps({ id: 'a', level: 2, window: early }), ps({ id: 'b', level: 2, window: late })]).id,
    ).toBe('a');
    expect(
      pin([ps({ id: 'a', level: 3, window: early }), ps({ id: 'b', level: 3, window: late })]).id,
    ).toBe('a');
  });

  it('puts the higher bloom % first among 咲き始め', () => {
    expect(
      pin([
        report({ id: 'a', level: 1, bloomPct: 30 }),
        report({ id: 'b', level: 1, bloomPct: 50 }),
      ]).id,
    ).toBe('b');
  });

  it('puts the sooner start first among まもなく', () => {
    const a = ps({ id: 'a', level: 0, window: { start: '2027-04-10', end: '2027-04-20' } });
    const b = ps({ id: 'b', level: 0, window: { start: '2027-04-05', end: '2027-04-30' } });
    expect(pin([a, b]).id).toBe('b');
  });

  it('an announced illumination at まもなく beats an estimated 開花前', () => {
    const lights = illuminationState(
      illumination([
        { season: '2026-27', from: '2027-04-03', to: '2027-04-30', dates_announced: true },
      ]),
      '2027-03-25',
    );
    const a = ps({ id: 'a', level: 0, window: { start: '2027-04-10', end: '2027-04-20' } });
    expect(lights.state).toBe('soon');
    expect(pin([a, lights]).id).toBe('p-lights');
  });
});

// ---------- festivals, filters, page order

const F = (stage: Filters['stage'], feature: Filters['feature'] = 'all'): Filters => ({
  stage,
  feature,
});

describe('festivals and filters', () => {
  const fest = {
    id: 'f',
    name_ja: '梅まつり',
    place_ids: ['p'],
    planting_ids: ['p-ume'],
    editions: [
      { id: 'f-2027', from: '2027-02-11', to: '2027-03-22', dates_announced: true },
      { id: 'f-2028', dates_announced: false },
    ],
  } as PublicFestival;
  const p = place({ plantings: [planting()] });

  it('a festival is on only between its dates', () => {
    expect(festivalsOn([fest], 'p', '2027-02-10')).toEqual([]);
    expect(festivalsOn([fest], 'p', '2027-02-11')).toEqual([fest]);
    expect(festivalsOn([fest], 'other', '2027-02-11')).toEqual([]);
  });

  // p-ume: 開花前 1/31–2/13, 咲き始め 2/14–2/20, 見頃 2/21–3/10, 見頃過ぎ 3/11–3/20.
  describe('the イベント section', () => {
    const events = (f: PublicFestival, today: string) =>
      placeStatus(p, [f], today).events.map((e) => ({
        status: e.status,
        from: e.from,
        year: e.year,
      }));
    const cancelled2027 = {
      ...fest,
      editions: [{ id: 'f-2027', dates_announced: false, cancelled: true as const }],
    } as PublicFestival;

    it('is 開催中 between its dates, with the dot', () => {
      expect(events(fest, '2027-02-11')).toEqual([
        { status: 'on', from: '2027-02-11', year: undefined },
      ]);
      expect(placeStatus(p, [fest], '2027-02-11').festivals).toEqual([fest]);
    });

    it('is 開催予定 before them while the planting is in season, without the dot', () => {
      expect(events(fest, '2027-02-01')).toEqual([
        { status: 'upcoming', from: '2027-02-11', year: undefined },
      ]);
      expect(placeStatus(p, [fest], '2027-02-01').festivals).toEqual([]);
      expect(events(fest, '2027-01-20')).toEqual([]); // planting シーズン外
    });

    it('is 中止 from the season start until the planting passes 見頃', () => {
      expect(events(cancelled2027, '2027-01-31')).toEqual([
        { status: 'cancelled', from: undefined, year: 2027 },
      ]);
      expect(events(cancelled2027, '2027-03-10')[0]?.status).toBe('cancelled'); // 見頃
      expect(events(cancelled2027, '2027-03-11')).toEqual([]); // 見頃過ぎ
      expect(events(cancelled2027, '2027-01-30')).toEqual([]); // before the season
    });

    it('ignores a cancelled edition’s dates: no dot, not 開催中', () => {
      const f = {
        ...fest,
        editions: [
          {
            id: 'f-2027',
            from: '2027-02-11',
            to: '2027-03-22',
            dates_announced: true,
            cancelled: true as const,
          },
        ],
      } as PublicFestival;
      expect(placeStatus(p, [f], '2027-02-15').festivals).toEqual([]);
      expect(events(f, '2027-02-15')).toEqual([
        { status: 'cancelled', from: undefined, year: 2027 },
      ]);
    });

    it("links the shown edition's own pages if it has any, else the festival's", () => {
      const f = {
        ...fest,
        official_url: 'https://example.com/matsuri/',
        editions: [
          {
            id: 'f-2027',
            from: '2027-02-11',
            to: '2027-03-22',
            dates_announced: true,
            official_url: 'https://example.com/matsuri-2027.pdf',
          },
          { id: 'f-2028', from: '2028-02-11', to: '2028-03-22', dates_announced: true },
        ],
      } as PublicFestival;
      const url = (today: string) => placeStatus(p, [f], today).events[0]?.url;
      expect(url('2027-02-01')).toBe('https://example.com/matsuri-2027.pdf'); // 開催予定
      expect(url('2027-02-11')).toBe('https://example.com/matsuri-2027.pdf'); // 開催中
      expect(url('2028-02-11')).toBe('https://example.com/matsuri/'); // 2028: none of its own
    });

    it("shows the edition's hours, fee, parking and evening text pair by pair, else the festival's", () => {
      const f = {
        ...fest,
        hours_ja: '9:00〜16:00',
        hours_en: '9:00–16:00',
        parking_ja: '専用なし',
        parking_en: 'No parking',
        fee_ja: '無料',
        editions: [
          {
            id: 'f-2027',
            from: '2027-02-11',
            to: '2027-03-22',
            dates_announced: true,
            parking_ja: '専用なし。メイン日のみ臨時無料',
          },
        ],
      } as PublicFestival;
      const e = placeStatus(p, [f], '2027-02-11').events[0]!;
      // The edition's pair replaces the festival's: no stale English beside the new Japanese.
      expect([e.parking_ja, e.parking_en]).toEqual(['専用なし。メイン日のみ臨時無料', undefined]);
      expect(e.fee_ja).toBe('無料');
      expect([e.hours_ja, e.hours_en]).toEqual(['9:00〜16:00', '9:00–16:00']);
    });

    it("takes a detail link with its text: the edition's set, else the festival's", () => {
      const f = {
        ...fest,
        fee_ja: '無料',
        fee_url: 'https://example.com/fee/',
        parking_ja: '専用なし',
        parking_url: 'https://example.com/parking/',
        editions: [
          {
            id: 'f-2027',
            from: '2027-02-11',
            to: '2027-03-22',
            dates_announced: true,
            parking_ja: 'メイン日のみ臨時無料',
          },
        ],
      } as PublicFestival;
      const e = placeStatus(p, [f], '2027-02-11').events[0]!;
      // The edition's parking text replaces the festival's link too: it may describe last year.
      expect([e.parking_ja, e.parking_url]).toEqual(['メイン日のみ臨時無料', undefined]);
      expect([e.fee_ja, e.fee_url]).toEqual(['無料', 'https://example.com/fee/']);
    });

    it("ignores another year's cancellation", () => {
      const f = {
        ...fest,
        editions: [{ id: 'f-2028', dates_announced: false, cancelled: true as const }],
      } as PublicFestival;
      expect(events(f, '2027-02-01')).toEqual([]);
    });
  });

  it('シーズン中 hides シーズン外 places; すべての時期 shows them', () => {
    const off = placeStatus(p, [fest], '2027-06-01');
    expect(passesFilters(off, F('in-season'))).toBe(false);
    expect(passesFilters(off, F('all'))).toBe(true);
  });

  it('見頃のみ, 開催中のイベント and イルミネーション', () => {
    const peak = placeStatus(p, [fest], '2027-02-25');
    expect(passesFilters(peak, F('peak'))).toBe(true);
    expect(passesFilters(peak, F('festivals'))).toBe(true);
    expect(passesFilters(peak, F('in-season', 'illumination'))).toBe(false);
    expect(passesFilters(placeStatus(p, [fest], '2027-02-15'), F('peak'))).toBe(false);
  });

  it("開催中のイベント goes by the festival's planting_ids", () => {
    const sakuraFest = { ...fest, planting_ids: ['p-sakura'] } as PublicFestival;
    const ps = placeStatus(p, [sakuraFest], '2027-02-25');
    expect(ps.festivals).toEqual([sakuraFest]); // the dot still shows: it's the place's
    expect(passesFilters(ps, F('festivals'))).toBe(false);
  });

  it('both filters must match the same feature', () => {
    // Like ひたち海浜公園 in early April: スイセン at 見頃, ネモフィラ not yet in its lead window.
    const two = place({
      plantings: [
        planting({ id: 'narc', species: 'suisen', windows: [{ start: '04-1', end: '04-2' }] }),
        planting({ id: 'nemo', species: 'nemophila', windows: [{ start: '05-1', end: '05-2' }] }),
      ],
    });
    const ps = placeStatus(two, [], '2027-04-05');
    expect(passesFilters(ps, F('peak', 'suisen'))).toBe(true);
    expect(passesFilters(ps, F('peak', 'nemophila'))).toBe(false);
    expect(passesFilters(ps, F('in-season', 'nemophila'))).toBe(false);
    expect(passesFilters(ps, F('all', 'nemophila'))).toBe(true);
    expect(pinForFilters(ps, F('all', 'nemophila'))?.id).toBe('nemo');
    expect(passesFilters(ps, F('all', 'ume'))).toBe(false);
  });
});

describe('pin under the filters', () => {
  const lit = illumination([
    { season: '2026-27', from: '2027-04-01', to: '2027-04-30', dates_announced: true },
  ]);
  const p = place({
    plantings: [
      planting({ id: 'sakura', species: 'sakura', windows: [{ start: '04-1', end: '04-2' }] }),
    ],
    illuminations: [lit],
  });
  const ps = placeStatus(p, [], '2027-04-05');

  it('at the defaults, the normal pin (the lit illumination)', () => {
    expect(ps.pin?.id).toBe('p-lights');
    expect(pinForFilters(ps, F('in-season'))?.id).toBe('p-lights');
  });

  it('見頃のみ fronts the 見頃 planting instead', () => {
    expect(pinForFilters(ps, F('peak'))?.id).toBe('sakura');
  });

  it('a species fronts its planting; イルミネーション the illumination', () => {
    expect(pinForFilters(ps, F('in-season', 'sakura'))?.id).toBe('sakura');
    expect(pinForFilters(ps, F('in-season', 'illumination'))?.id).toBe('p-lights');
  });

  it('with nothing matching (the open place), the normal pin', () => {
    expect(pinForFilters(ps, F('in-season', 'ume'))?.id).toBe('p-lights');
  });
});

describe('filter menus', () => {
  const ume = place({
    id: 'a',
    plantings: [
      planting({ id: 'a-ume', species: 'ume', windows: [{ start: '02-3', end: '03-1' }] }),
    ],
  });
  const garden = place({
    id: 'b',
    plantings: [
      planting({ id: 'b-sakura', species: 'sakura', windows: [{ start: '04-1', end: '04-2' }] }),
      planting({
        id: 'b-momiji',
        species: 'momiji',
        kind: 'foliage',
        windows: [{ start: '11-2', end: '11-3' }],
      }),
    ],
    illuminations: [
      illumination([
        { season: '2026-27', from: '2026-11-01', to: '2027-01-31', dates_announced: true },
      ]),
    ],
  });
  const at = (d: string) => [ume, garden].map((x) => placeStatus(x, [], d));

  it('species in rolling-year order: in season first, then upcoming by next start', () => {
    expect(speciesOrder(at('2027-02-25'))).toEqual(['ume', 'sakura', 'momiji']);
    expect(speciesOrder(at('2027-04-05'))).toEqual(['sakura', 'momiji', 'ume']);
    expect(speciesOrder(at('2026-11-15'))).toEqual(['momiji', 'ume', 'sakura']);
  });

  it('hides feature options that would show nothing; イルミネーション last', () => {
    expect(filterMenus(at('2026-11-15'), F('in-season')).feature).toEqual([
      'all',
      'momiji',
      'illumination',
    ]);
    expect(filterMenus(at('2026-11-15'), F('all')).feature).toEqual([
      'all',
      'momiji',
      'ume',
      'sakura',
      'illumination',
    ]);
  });

  it('greys stage options that would show nothing, and × when its default would', () => {
    const m = filterMenus(at('2026-12-15'), F('all', 'ume'));
    expect(m.stage).toEqual([
      { id: 'in-season', enabled: false },
      { id: 'peak', enabled: false },
      { id: 'festivals', enabled: false },
      { id: 'all', enabled: true },
    ]);
    expect(m.stageResetEnabled).toBe(false);
    expect(m.featureResetEnabled).toBe(true);
  });

  it('keeps the chosen option listed even when it shows nothing', () => {
    expect(filterMenus(at('2026-12-15'), F('in-season', 'ume')).feature).toContain('ume');
  });
});

describe('place page order', () => {
  it('lit illuminations first, then in season by start, then upcoming; finished ones end up last', () => {
    const p = place({
      plantings: [
        planting({ id: 'ume', windows: [{ start: '01-3', end: '03-2' }] }),
        planting({ id: 'suisen', windows: [{ start: '03-3', end: '04-2' }] }),
        planting({ id: 'nemophila', windows: [{ start: '04-2', end: '05-1' }] }),
        planting({ id: 'rose', windows: [{ start: '05-2', end: '06-1' }] }),
      ],
      illuminations: [
        illumination([
          { season: '2026-27', from: '2027-04-01', to: '2027-04-30', dates_announced: true },
        ]),
      ],
    });
    const ids = pageOrder(placeStatus(p, [], '2027-04-15').features).map((s) => s.id);
    expect(ids).toEqual(['p-lights', 'suisen', 'nemophila', 'rose', 'ume']);
  });
});

// ---------- real data fixtures (CLAUDE.md: every real-date bug becomes one of these)

describe('real data', () => {
  const { data } = buildData();
  const at = (id: string, today: string) => {
    const p = data!.places.find((x) => x.id === id)!;
    return placeStatus(p, data!.festivals, today);
  };

  it('on 2027-04-16, hitachi-kaihin pin = ネモフィラ', () => {
    expect(at('hitachi-kaihin', '2027-04-16').pin?.id).toBe('hitachi-kaihin-nemophila');
  });

  it('on 2027-02-25, kairakuen shows plum at 見頃 with 水戸の梅まつり on', () => {
    const s = at('kairakuen', '2027-02-25');
    expect(s.pin).toMatchObject({ id: 'kairakuen-ume', level: 2 });
    expect(s.festivals.map((f) => f.id)).toEqual(['mito-ume-matsuri']);
  });

  it('on 2026-11-25, fukuroda is lit, its hours the same as before it started', () => {
    const lit = at('fukuroda', '2026-11-25').pin as IlluminationState;
    expect(lit).toMatchObject({ state: 'lit', confirmed: true });
    expect(hoursText(lit.hours, lit.from!, lit.to!, 'ja')).toBe(
      '11/7〜11/30 16:30〜20:00、12/1〜1/31 16:30〜19:00',
    );
    const soon = at('fukuroda', '2026-11-01').features.find(
      (f) => f.type === 'illumination',
    ) as IlluminationState;
    expect(soon.state).toBe('soon');
    expect(soon.hours).toEqual(lit.hours);
  });

  it('kirakuyama-fureai 2026 (announced 12/1–12/25): まもなく on 11/28, lit on 12/1', () => {
    expect(at('kirakuyama-fureai', '2026-11-28').pin).toMatchObject({ state: 'soon' });
    expect(at('kirakuyama-fureai', '2026-12-01').pin).toMatchObject({
      state: 'lit',
      confirmed: true,
    });
  });

  it('kasumigaura-park: the whole run alone, then the 大晦日 night with its date and note', () => {
    const s = at('kasumigaura-park', '2026-12-30').pin as IlluminationState;
    expect(hoursText(s.hours, s.from!, s.to!, 'ja')).toBe(
      '17:00〜21:00、12/31 17:00〜翌6:30頃（大晦日オールナイト点灯）',
    );
  });

  it('every place has a pin on every day of the year, and the date logic never throws', () => {
    for (let d = '2026-11-01'; d <= '2027-10-31'; d = addDays(d, 1)) {
      for (const p of data!.places)
        expect(placeStatus(p, data!.festivals, d).pin, `${p.id} ${d}`).toBeDefined();
    }
  });
});
