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
    expect(due('2027-01-16').has('kodokan-status')).toBe(false);
    const d = due('2027-01-17').get('kodokan-status')!;
    expect(d.reasons.map((r) => r.text)).toEqual(['kodokan-ume in season (1/17〜4/9)']);
  });

  it('is due every run to the season’s end (4/9), not after', () => {
    expect(due('2027-04-09').has('kodokan-status')).toBe(true);
    expect(due('2027-04-10').has('kodokan-status')).toBe(false);
  });
});

describe('festivals and illuminations, on real dates', () => {
  it('an announced festival is weekly: due if not checked for 7 days', () => {
    const checked = (last: string) => ({
      ...EMPTY_STATE,
      sources: { 'mito-ume-matsuri-status': { last_checked: last } },
    });
    // 12/1: 梅まつり 2027 announced; no plum planting in season yet, so weekly only.
    expect(due('2026-12-01', checked('2026-11-25')).has('mito-ume-matsuri-status')).toBe(false);
    expect(due('2026-12-01', checked('2026-11-24')).has('mito-ume-matsuri-status')).toBe(true);
    expect(due('2026-12-01').has('mito-ume-matsuri-status')).toBe(true); // never checked
  });

  it('an unannounced festival expects last year’s dates one year on (あじさい祭り: 2026-06-13)', () => {
    const r = due('2027-04-01')
      .get('kitaibaraki-ajisai-status')!
      .reasons.map((x) => x.text);
    expect(r).toContain(
      'kitaibaraki-ajisai-matsuri kitaibaraki-ajisai-matsuri-2027 not announced, expected 2027-06-13 (73 days): weekly',
    );
  });

  it('a festival with no dated edition expects its plantings’ season (あじさい祭り without its 2026 dates: hydrangea season start)', () => {
    // No real festival lacks a dated edition now, so drop あじさい祭り's dated ones from a copy.
    const undated = {
      ...docs,
      festivals: docs.festivals.map((f) =>
        f.id === 'kitaibaraki-ajisai-matsuri'
          ? { ...f, editions: f.editions.filter((e) => !e.from) }
          : f,
      ),
    };
    // Window 6/11 − starting_days 7 − LEAD 14 = 5/21.
    const r = scheduleChecks(undated, EMPTY_STATE, '2027-04-01')
      .find((d) => d.source.id === 'kitaibaraki-ajisai-status')!
      .reasons.map((x) => x.text);
    expect(r).toContain(
      'kitaibaraki-ajisai-matsuri kitaibaraki-ajisai-matsuri-2027 not announced, expected 2027-05-21 (50 days): weekly',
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
