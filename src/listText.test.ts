import { describe, expect, it } from 'vitest';
import { hoursText, periodText, rowText, usualWindowText } from './listText';
import type { IlluminationState, PlantingState } from './lib/status';

const W = { start: '2027-02-21', end: '2027-03-10' };

function planting(over: Partial<PlantingState>): PlantingState {
  return {
    type: 'planting',
    id: 'p',
    species: 'ume',
    kind: 'bloom',
    level: 2,
    confirmed: false,
    basis: 'usual-window',
    peakSoon: false,
    featured: false,
    window: W,
    why: '',
    ...over,
  };
}

function lights(over: Partial<IlluminationState>): IlluminationState {
  return {
    type: 'illumination',
    id: 'l',
    state: 'lit',
    confirmed: true,
    from: '2026-11-01',
    to: '2027-01-31',
    peakSoon: false,
    featured: false,
    why: '',
    ...over,
  };
}

const report = (date: string, kind = 'official', detail?: string) =>
  ({ planting_id: 'p', date, level: 1, kind, source_id: 's', detail }) as PlantingState['report'];

describe('usualWindowText', () => {
  it('gives month thirds in both languages', () => {
    expect(usualWindowText(W, 'ja')).toBe('例年 2月下旬〜3月上旬');
    expect(usualWindowText(W, 'en')).toBe('Usually late Feb – early Mar');
  });
  it('collapses a single third', () => {
    expect(usualWindowText({ start: '2027-04-11', end: '2027-04-20' }, 'ja')).toBe('例年 4月中旬');
  });
});

describe('rowText', () => {
  const today = '2027-02-25';

  it('report: detail, source and age', () => {
    const s = planting({
      basis: 'report',
      confirmed: true,
      freshness: 'fresh',
      report: report('2027-02-23', 'official', '3分'),
      ageDays: 2,
    });
    expect(rowText(s, today, 'ja')).toEqual({ main: '3分', sub: '公式（2日前）', aging: false });
    expect(rowText(s, today, 'en')).toMatchObject({ main: '3分', sub: 'Official (2 days ago)' });
  });

  it('report today, and an aging report is flagged', () => {
    const s = planting({
      basis: 'report',
      freshness: 'aging',
      report: report(today, 'admin'),
      ageDays: 0,
    });
    // No 分咲き figure: source and age stay secondary, alone.
    expect(rowText(s, today, 'ja')).toEqual({ main: '', sub: '編集部（今日）', aging: true });
  });

  it('estimate from the usual window', () => {
    expect(rowText(planting({}), today, 'ja')).toMatchObject({
      main: '例年 2月下旬〜3月上旬',
      sub: '',
    });
  });

  it('forecast', () => {
    const s = planting({ basis: 'forecast', report: report('2027-02-24', 'forecast') });
    expect(rowText(s, today, 'ja').main).toBe('予想（2/24時点）');
  });

  it('stale report: its last check date only', () => {
    const s = planting({ basis: 'last-report', report: report('2027-01-30') });
    expect(rowText(s, today, 'ja')).toMatchObject({ main: '', sub: '最終確認 1/30' });
    expect(rowText(s, today, 'en')).toMatchObject({
      main: '',
      sub: 'Last checked 1/30',
    });
  });

  it('off season shows the next usual window, or nothing', () => {
    const next = { start: '2028-02-21', end: '2028-03-10' };
    expect(
      rowText(planting({ basis: 'off-season', level: 4, nextWindow: next }), today, 'ja').main,
    ).toBe('次回 例年 2月下旬〜3月上旬');
    expect(
      rowText(planting({ basis: 'off-season', level: 4, window: undefined }), today, 'ja'),
    ).toMatchObject({ main: '', sub: '' });
  });

  it('illumination: dates, then the longest row’s hours, the same lit or soon', () => {
    const hours = [
      { from: '2026-11-01', to: '2027-01-31', hours_ja: '16:30〜20:00' },
      { from: '2026-12-31', to: '2026-12-31', hours_ja: '16:30〜翌1:00' },
    ];
    for (const state of ['lit', 'soon'] as const) {
      expect(rowText(lights({ state, hours }), '2026-12-15', 'ja')).toMatchObject({
        main: '11/1〜1/31',
        sub: '16:30〜20:00',
      });
    }
    // English: an en dash with spaces, and the Japanese hours as they are (no hours_en).
    expect(rowText(lights({ hours }), '2026-12-15', 'en')).toMatchObject({
      main: '11/1 – 1/31',
      sub: '16:30〜20:00',
    });
  });

  it('no announced run ahead: 日程未発表, no dates (A8-14c)', () => {
    const none = lights({
      state: 'off',
      confirmed: false,
      unannounced: true,
      from: undefined,
      to: undefined,
    });
    expect(rowText(none, today, 'ja').main).toBe('日程未発表');
    expect(rowText(none, today, 'en').main).toBe('Dates not announced yet');
  });

  it('cancelled wins over unannounced', () => {
    const both = lights({ state: 'off', confirmed: false, cancelled: true, unannounced: true });
    expect(rowText(both, today, 'ja').main).toBe('今シーズンは中止');
  });
});

describe('periodText and hoursText (CLAUDE.md, "Dates and lighting hours")', () => {
  it('gives a span, or one day alone', () => {
    expect(periodText('2026-12-01', '2026-12-25', 'ja')).toBe('12/1〜12/25');
    expect(periodText('2026-12-01', '2026-12-25', 'en')).toBe('12/1 – 12/25');
    expect(periodText('2026-12-31', '2026-12-31', 'ja')).toBe('12/31');
  });

  it('shows a whole-run row alone and other rows with their dates, notes in brackets', () => {
    const rows = [
      { from: '2027-01-13', to: '2027-02-14', hours_ja: '17:00〜20:00' },
      { from: '2026-11-28', to: '2027-02-14', hours_ja: '17:00〜21:00', note_ja: '雨天中止' },
    ];
    expect(hoursText(rows, '2026-11-28', '2027-02-14', 'ja')).toBe(
      '17:00〜21:00（雨天中止）、1/13〜2/14 17:00〜20:00',
    );
    expect(hoursText(rows, '2026-11-28', '2027-02-14', 'en')).toBe(
      '17:00〜21:00 (雨天中止); 1/13 – 2/14 17:00〜20:00',
    );
    expect(hoursText(undefined, '2026-11-28', '2027-02-14', 'ja')).toBe('');
  });

  it('uses hours_en in English where R has written it, row by row', () => {
    const rows = [
      { from: '2026-11-28', to: '2027-02-14', hours_ja: '日没〜21:00', hours_en: 'Sunset – 21:00' },
      { from: '2027-01-13', to: '2027-02-14', hours_ja: '17:00〜20:00' },
    ];
    expect(hoursText(rows, '2026-11-28', '2027-02-14', 'en')).toBe(
      'Sunset – 21:00; 1/13 – 2/14 17:00〜20:00',
    );
    expect(hoursText(rows, '2026-11-28', '2027-02-14', 'ja')).toBe(
      '日没〜21:00、1/13〜2/14 17:00〜20:00',
    );
    expect(
      rowText(lights({ hours: rows, from: '2026-11-28', to: '2027-02-14' }), '2026-12-15', 'en')
        .sub,
    ).toBe('Sunset – 21:00');
  });
});
