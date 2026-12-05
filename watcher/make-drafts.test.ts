import { describe, expect, it } from 'vitest';
import type { PageCheck } from './compare-pages.ts';
import {
  detailFor,
  makeDrafts,
  seasonFor,
  type EditionDraft,
  type RowDraft,
} from './make-drafts.ts';
import type { CheckedFinding, Subject } from './read-pages-llm.ts';
import type { ReadResult } from './read-stage.ts';

const ume: Subject = {
  label: '弘道館 梅',
  type: 'planting',
  id: 'kodokan-ume',
  scale: 'bloom',
  treeTotal: 500,
};
const fest: Subject = {
  label: '水戸の梅まつり',
  type: 'festival',
  id: 'mito-ume-matsuri',
  scale: 'event',
};
const light: Subject = {
  label: 'かわち',
  type: 'illumination',
  id: 'kawachi-light',
  scale: 'event',
};

const finding = (subjectRef: Subject, over: Partial<CheckedFinding> = {}): CheckedFinding =>
  ({
    subject: subjectRef.label,
    subjectRef,
    evidence: [{ where: 'text', quote: '梅は 3分咲き\nです' }],
    date_kind: 'as_of',
    date: '2027-02-06',
    flags: [],
    ...over,
  }) as CheckedFinding;

const check: PageCheck = {
  id: 'src',
  outcome: 'changed',
  status: 'ok',
  firstSeen: false,
  read: true,
};
const result = (...findings: CheckedFinding[]): ReadResult => ({
  check,
  page: { id: 'src', url: 'https://a.jp/1', status: 'ok' },
  reading: { read: true, findings, flags: [] },
});
const drafts = (...f: CheckedFinding[]) => makeDrafts([result(...f)], '2027-02-07');

describe('makeDrafts: status rows', () => {
  it('drafts an official row with the finding date, basis, raw text, detail and note', () => {
    const { drafts: d, flags } = drafts(
      finding(ume, { level: 1, stage_words: '3分咲き', parts: '早咲きは 見頃' }),
    );
    expect(flags).toEqual([]);
    expect((d[0] as RowDraft).row).toEqual({
      planting_id: 'kodokan-ume',
      date: '2027-02-06',
      date_basis: 'as_of',
      level: '1',
      kind: 'official',
      source_id: 'src',
      raw_text: '梅は 3分咲き です',
      detail: '3分咲き',
      note: '早咲きは 見頃',
    });
  });

  it('dates an undated finding by the day the page was read', () => {
    const { drafts: d } = drafts(finding(ume, { level: 1, date_kind: 'none', date: undefined }));
    expect((d[0] as RowDraft).row).toMatchObject({ date: '2027-02-07', date_basis: 'fetched' });
  });

  it('turns a flagged finding into a flag that carries the drafted row', () => {
    const { drafts: d, flags } = drafts(
      finding(ume, { level: 1, stage_words: '咲いています', flags: ['unsure: no stage'] }),
    );
    expect(d).toEqual([]);
    expect(flags[0]!.text).toBe(
      'kodokan-ume: unsure: no stage. Not proposed; drafted: kodokan-ume 2027-02-06 (as_of) level 1 「咲いています」 (https://a.jp/1)',
    );
  });
});

describe('detailFor', () => {
  const f = (over: Partial<CheckedFinding>) => finding(ume, { level: 1, ...over });
  it('gives a computed share with its count', () => {
    expect(detailFor(f({ trees_open: 107, sharePct: 20 }))).toBe('107本開花（約20%）');
  });
  it("gives the page's own % as given, with the count when there is one", () => {
    expect(detailFor(f({ share_pct: 30, trees_open: 150, sharePct: 30 }))).toBe(
      '150本開花（約30%）',
    );
    expect(detailFor(f({ share_pct: 30, sharePct: 30 }))).toBe('開花率 約30%');
  });
  it("else the source's own stage words, ranges with 〜", () => {
    expect(detailFor(f({ stage_words: '見頃（後半）' }))).toBe('見頃（後半）');
    expect(detailFor(f({ stage_words: '3～5分咲き' }))).toBe('3〜5分咲き');
    expect(detailFor(f({}))).toBe('');
  });
});

describe('makeDrafts: edition changes', () => {
  it('keys a festival edition by its year and keeps the text quotes for the 曜日 check', () => {
    const { drafts: d } = drafts(
      finding(fest, {
        date_kind: 'none',
        date: undefined,
        from: '2027-02-11',
        to: '2027-03-22',
        announced: true,
      }),
    );
    expect(d[0]).toMatchObject({
      type: 'edition',
      feature: 'festival',
      featureId: 'mito-ume-matsuri',
      key: 'mito-ume-matsuri-2027',
      from: '2027-02-11',
      to: '2027-03-22',
      dates_announced: true,
      textQuotes: ['梅は 3分咲き\nです'],
    });
  });

  it('keys an illumination by season, with its hours (ranges with 〜)', () => {
    const { drafts: d } = drafts(
      finding(light, {
        from: '2026-11-03',
        to: '2027-02-14',
        lighting_hours: [{ from: '2026-11-03', to: '2027-02-14', hours_ja: '17:00～21:00' }],
      }),
    );
    const e = d[0] as EditionDraft;
    expect([e.key, e.dates_announced, e.hours]).toEqual([
      '2026-27',
      false,
      [{ from: '2026-11-03', to: '2027-02-14', hours_ja: '17:00〜21:00' }],
    ]);
  });

  it('flags a festival finding with no year at all', () => {
    const { drafts: d, flags } = drafts(finding(fest, { cancelled: true }));
    expect(d).toEqual([]);
    expect(flags[0]!.text).toContain('no year or dates');
  });

  it('seasonFor: a run from July on is that winter', () => {
    expect([
      seasonFor('2026-11-03', 2026),
      seasonFor('2027-01-05', 2027),
      seasonFor(undefined, 2026),
    ]).toEqual(['2026-27', '2026-27', '2026-27']);
  });
});
