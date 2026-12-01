import { describe, expect, it } from 'vitest';
import { buildData } from '../scripts/build-data.ts';
import {
  EMPTY_STATE,
  editionReason,
  scheduleChecks,
  type WatcherState,
} from './schedule-checks.ts';

const docs = buildData().docs!;
const due = (today: string, state: WatcherState = EMPTY_STATE) =>
  new Map(scheduleChecks(docs, state, today).map((d) => [d.source.id, d]));

// ---------- the real data (plan.md A8-8: real-date tests)

describe('plantings, on real dates', () => {
  it('弘道館 plum: not due on 2027-01-16, due from 1/17 (season = window 2/21 − 21 − 14)', () => {
    expect(due('2027-01-16').has('kodokan-ume-status')).toBe(false);
    const d = due('2027-01-17').get('kodokan-ume-status')!;
    expect(d.reasons.map((r) => r.text)).toContain('kodokan-ume in season (1/17〜4/9)');
    expect(d.startOfSeason).toEqual(['kodokan-ume 2027-01-17']);
  });

  it('is due every run to the season’s end (4/9), not after', () => {
    expect(due('2027-04-09').has('kodokan-ume-status')).toBe(true);
    expect(due('2027-04-10').has('kodokan-ume-status')).toBe(false);
  });

  it('does the start-of-season check once: state.json remembers it', () => {
    const state = { ...EMPTY_STATE, start_checks_done: ['kodokan-ume 2027-01-17'] };
    const d = due('2027-01-18', state).get('kodokan-ume-status')!;
    expect(d.startOfSeason).toEqual([]);
    expect(d.reasons).toHaveLength(1);
  });

  it('a missed day still gets the start-of-season check on the next run', () => {
    expect(due('2027-01-19').get('kodokan-ume-status')!.startOfSeason).toEqual([
      'kodokan-ume 2027-01-17',
    ]);
  });
});

describe('festivals and illuminations, on real dates', () => {
  it('an announced festival is weekly: due if not checked for 7 days', () => {
    const checked = (last: string) => ({
      ...EMPTY_STATE,
      sources: { 'mito-kanko-ume': { last_checked: last } },
    });
    // 12/1: 梅まつり 2027 announced; no plum planting in season yet, so weekly only.
    expect(due('2026-12-01', checked('2026-11-25')).has('mito-kanko-ume')).toBe(false);
    expect(due('2026-12-01', checked('2026-11-24')).has('mito-kanko-ume')).toBe(true);
    expect(due('2026-12-01').has('mito-kanko-ume')).toBe(true); // never checked
  });

  it('a festival with no dated edition expects its plantings’ season (春バラ: rose season start)', () => {
    const r = due('2027-03-01')
      .get('flowerpark-news-events')!
      .reasons.map((x) => x.text);
    expect(r).toContain(
      'flower-park-spring-rose flower-park-spring-rose-2027 not announced, expected 2027-04-20 (50 days): weekly',
    );
  });
});

// ---------- the cadence on its own

describe('editionReason', () => {
  const fallback = () => undefined;
  const lastYear = {
    label: 'f-2026',
    year: 2026,
    from: '2026-04-01',
    to: '2026-04-11',
    announced: true,
    cancelled: false,
  };
  const thisYear = { label: 'f-2027', year: 2027, announced: false, cancelled: false };

  it('not announced: nothing before 90 days, weekly from 90, every run from 30', () => {
    // expected 2027-04-01: 90 days before = 2027-01-01, 30 days before = 2027-03-02
    expect(editionReason('f', [lastYear, thisYear], '2026-12-31', fallback)).toBeUndefined();
    expect(editionReason('f', [lastYear, thisYear], '2027-01-01', fallback)?.cadence).toBe(
      'weekly',
    );
    expect(editionReason('f', [lastYear, thisYear], '2027-03-01', fallback)?.cadence).toBe(
      'weekly',
    );
    expect(editionReason('f', [lastYear, thisYear], '2027-03-02', fallback)?.cadence).toBe('every');
  });

  it('keeps checking every run until the expected run is over, then assumes the next', () => {
    expect(editionReason('f', [lastYear, thisYear], '2027-04-11', fallback)?.cadence).toBe('every');
    // After 4/11: 2028 assumed, expected 2028-04-01, too far off.
    expect(editionReason('f', [lastYear, thisYear], '2027-04-12', fallback)).toBeUndefined();
  });

  it('announced: weekly until it ends', () => {
    const announced = { ...thisYear, from: '2027-04-02', to: '2027-04-12', announced: true };
    expect(editionReason('f', [lastYear, announced], '2026-11-01', fallback)?.cadence).toBe(
      'weekly',
    );
    expect(editionReason('f', [lastYear, announced], '2027-04-12', fallback)?.cadence).toBe(
      'weekly',
    );
  });

  it('assumes the next edition once the last in the data is over (illumination, 2027-28)', () => {
    const il = {
      label: '2026-27',
      year: 2026,
      from: '2026-11-07',
      to: '2027-01-31',
      announced: true,
      cancelled: false,
    };
    const r = editionReason('il', [il], '2027-08-10', fallback);
    expect(r).toEqual({
      text: 'il 2027 (assumed) not announced, expected 2027-11-07 (89 days): weekly',
      cadence: 'weekly',
    });
  });

  it('never checks a cancelled edition', () => {
    const cancelled = { ...thisYear, cancelled: true };
    expect(editionReason('f', [lastYear, cancelled], '2027-03-20', fallback)).toBeUndefined();
  });

  it('with no dated edition, uses the fallback start (a festival’s plantings’ season)', () => {
    const r = editionReason('f', [thisYear], '2027-03-20', () => '2027-04-01');
    expect(r?.cadence).toBe('every');
    expect(editionReason('f', [thisYear], '2027-03-20', fallback)).toBeUndefined();
  });
});
