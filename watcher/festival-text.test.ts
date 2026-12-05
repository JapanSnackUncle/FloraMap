import { describe, expect, it } from 'vitest';
import { buildData } from '../scripts/build-data.ts';
import { datesIn, endTime, festivalTextFlags, timesIn } from './festival-text.ts';
import type { CheckedFinding } from './read-pages-llm.ts';

const docs = buildData().docs!;

describe('times and dates in a text', () => {
  it('reads times however the page writes them', () => {
    expect([...timesIn('9:00〜17:00、夜桜期間中は20時まで')]).toEqual(['9:00', '17:00', '20:00']);
    expect([...timesIn('午後4時30分〜午後8時、18：00〜翌6:30')]).toEqual([
      '16:30',
      '20:00',
      '18:00',
      '6:30',
    ]);
    expect([...timesIn('日没〜21時半')]).toEqual(['21:30']);
  });

  it('reads month/day dates, including a range that gives only the end day', () => {
    expect([...datesIn('ライトアップ 4/14〜4/21 18:00〜20:00')]).toEqual(['4/14', '4/21']);
    expect([...datesIn('4月9日（木）〜22日（水）9:00〜17:00')]).toEqual(['4/9', '4/22']);
    expect([...datesIn('4/14〜21 18:00〜20:00')]).toEqual(['4/14', '4/21']);
  });
});

/** A festival finding as read-pages-llm hands it on. */
const finding = (festivalId: string, over: Partial<CheckedFinding>): CheckedFinding =>
  ({
    subject: festivalId,
    subjectRef: { label: festivalId, type: 'festival', id: festivalId, scale: 'event' },
    evidence: [{ where: 'text', quote: 'x' }],
    date_kind: 'none',
    flags: [],
    ...over,
  }) as CheckedFinding;

const run = (f: CheckedFinding) =>
  festivalTextFlags(
    [
      {
        check: { id: 'src' } as never,
        page: { url: 'https://example.jp/' } as never,
        reading: { read: true, findings: [f], flags: [] },
      },
    ],
    docs,
  );

describe('festival hours and night events against our text', () => {
  // 八重桜まつり's 2026 page (R's screenshot, 2026-12-05): 9:00〜17:00, open to 20:00 during the
  // 夜桜ライトアップ, 4/14〜4/21 18:00〜20:00. Our data has the light-up, no opening hours.
  const yaezakura = (over: Partial<CheckedFinding>) =>
    finding('shizumine-furusato-yaezakura-matsuri', {
      year: 2026,
      from: '2026-04-09',
      to: '2026-04-22',
      ...over,
    });

  it('the light-up as we have it: no flag', () => {
    const f = yaezakura({
      night_events: [
        { what: '夜桜ライトアップ', from: '2026-04-14', to: '2026-04-21', hours: '18:00〜20:00' },
      ],
    });
    expect(run(f)).toEqual([]);
  });

  it("opening hours we don't have: flagged with what is missing", () => {
    const flags = run(yaezakura({ opening_hours: '9:00〜17:00、夜桜期間中は20:00まで開園' }));
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      kind: 'check-reading',
      subject: 'shizumine-furusato-yaezakura-matsuri',
    });
    expect(flags[0]!.text).toContain('(not in ours: 9:00, 17:00)');
  });

  it('a light-up moved with the bloom: flagged', () => {
    const flags = run(
      yaezakura({
        night_events: [
          { what: '夜桜ライトアップ', from: '2026-04-13', to: '2026-04-20', hours: '18:00〜20:00' },
        ],
      }),
    );
    expect(flags[0]!.text).toContain(
      '夜桜ライトアップ 4/13〜4/20 18:00〜20:00 (not in ours: 4/13, 4/20)',
    );
  });

  it("a light-up over the festival's own dates (水戸の桜まつり): no flag", () => {
    const f = finding('mito-sakura-matsuri', {
      year: 2026,
      from: '2026-03-28',
      to: '2026-04-12',
      night_events: [
        { what: '桜のライトアップ', from: '2026-03-28', to: '2026-04-12', hours: '18時〜22時' },
      ],
    });
    expect(run(f)).toEqual([]);
  });

  it('a new year with no edition in data: its light-up dates are flagged', () => {
    const f = finding('mito-sakura-matsuri', {
      year: 2028,
      night_events: [
        { what: '桜のライトアップ', from: '2028-03-25', to: '2028-04-09', hours: '18:00〜22:00' },
      ],
    });
    expect(run(f)[0]!.text).toContain('(not in ours: 3/25, 4/9)');
  });

  it('a light-up is judged by its end, not its start (R, 2026-12-05)', () => {
    const mito = (hours: string) =>
      run(
        finding('mito-sakura-matsuri', {
          year: 2026,
          from: '2026-03-28',
          to: '2026-04-12',
          night_events: [{ what: '桜のライトアップ', hours }],
        }),
      );
    expect(mito('17:30〜22:00')).toEqual([]); // another start: no flag
    expect(mito('夕暮れから')).toEqual([]); // no end given: nothing to compare
    expect(mito('18:00〜21:00')[0]!.text).toContain('(not in ours: ends 21:00)');
  });
});

describe('endTime', () => {
  it('is the last time the hours give', () => {
    expect(endTime('18:00〜20:00')).toBe('20:00');
    expect(endTime('20時まで開園')).toBe('20:00');
    expect(endTime('日没〜21:00（金土は21:30まで）')).toBe('21:30');
    expect(endTime('夕暮れから')).toBeUndefined();
  });
});
