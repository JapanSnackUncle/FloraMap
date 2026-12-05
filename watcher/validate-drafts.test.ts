// Runs on a scratch copy of the real data/ (validateDrafts never writes to data/ itself).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildData, DATA_DIR } from '../scripts/build-data.ts';
import type { EditionDraft, RowDraft, RowValues } from './make-drafts.ts';
import { validateDrafts, weekdayMismatch } from './validate-drafts.ts';

const docs = buildData().docs!;
const TODAY = '2027-01-31';

const row = (over: Partial<RowValues>): RowDraft => ({
  type: 'row',
  sourceId: 'kodokan-status',
  url: 'https://kodokan-ibaraki.jp/news/detail?id=1',
  evidence: [{ where: 'text', quote: '107本が開花しています' }],
  row: {
    planting_id: 'kodokan-ume',
    date: '2027-01-30',
    date_basis: 'as_of',
    level: '1',
    kind: 'official',
    source_id: 'kodokan-status',
    raw_text: '107本が開花しています',
    detail: '107本開花（約20%）',
    note: '',
    ...over,
  },
});

const edition = (over: Partial<EditionDraft>): EditionDraft => ({
  type: 'edition',
  feature: 'festival',
  featureId: 'tsukubasan-ume-matsuri',
  key: 'tsukubasan-ume-matsuri-2027',
  from: '2027-02-06',
  to: '2027-03-07',
  dates_announced: true,
  sourceId: 'tsukubasan-bairin-status',
  url: 'https://umematsuri.jp/?p=3556',
  evidence: [{ where: 'text', quote: '令和9年2/6(土)〜3/7(日)' }],
  textQuotes: ['令和9年2/6(土)〜3/7(日)'],
  ...over,
});

const run = (...drafts: (RowDraft | EditionDraft)[]) =>
  validateDrafts(drafts, DATA_DIR, docs, TODAY);

describe('validateDrafts', () => {
  it('proposes a clean row and a clean edition change, and leaves data/ alone', () => {
    const before = readFileSync(join(DATA_DIR, 'statuses.csv'), 'utf8');
    // A day off the dates data/ holds (2/6), so it stays a change whatever gets announced.
    const r = run(row({}), edition({ from: '2027-02-07', textQuotes: [] }));
    expect(r.flags).toEqual([]);
    expect(r.proposals.map((p) => p.file.replace(/\\/g, '/'))).toEqual([
      'statuses.csv',
      'festivals/ibaraki/tsukubasan-ume-matsuri.yaml',
    ]);
    expect(readFileSync(join(DATA_DIR, 'statuses.csv'), 'utf8')).toBe(before);
  });

  it('drops a row twice in one run, and flags the same day at another level', () => {
    const r = run(row({}), row({}), row({ level: '2' }));
    expect(r.proposals).toHaveLength(1);
    expect(r.flags.map((f) => f.text)).toEqual([
      expect.stringContaining('already has level 1 for that date from that source; not proposed'),
    ]);
  });

  it('drops an edition change data/ already holds', () => {
    const r = run(
      edition({
        featureId: 'mito-ume-matsuri',
        key: 'mito-ume-matsuri-2027',
        from: '2027-02-11',
        to: '2027-03-22',
        textQuotes: [],
      }),
    );
    expect(r).toEqual({ proposals: [], flags: [] });
  });

  it('proposes a row dated before its season, flagged with check-data’s warning', () => {
    const r = run(row({ date: '2026-12-23', level: '0', detail: '' }));
    expect(r.proposals).toHaveLength(1);
    expect(r.flags[0]!.text).toContain('outside every season of this planting, saved but not used');
  });

  it('flags a row check-data rejects (backwards) and proposes the rest', () => {
    const r = run(row({ date: '2027-02-10', level: '2' }), row({ date: '2027-02-12', level: '1' }));
    expect(r.proposals.map((p) => (p.draft as RowDraft).row.date)).toEqual(['2027-02-10']);
    expect(r.flags[0]!.text).toContain('fails check-data, not proposed');
    expect(r.flags[0]!.text).toContain('never backwards');
  });

  it("flags 筑波山's copied dates (a 曜日 that doesn't fit 2027), still proposed", () => {
    const r = run(
      edition({
        from: '2027-02-07',
        to: '2027-03-15',
        textQuotes: ['日 程：令和８年２月７日（土） ～ ３月１５日（日）'],
      }),
    );
    expect(r.proposals).toHaveLength(1);
    expect(r.flags.map((f) => f.text)).toEqual([
      expect.stringContaining('the page says 2/7(土), but 2027-02-07 is a 日曜日'),
    ]);
  });

  it('flags dates already past, a twin of another edition, a big drift and no overlap', () => {
    const texts = (d: EditionDraft) =>
      run(d)
        .flags.map((f) => f.text)
        .join('\n');
    expect(texts(edition({ from: '2027-01-02', to: '2027-01-20', textQuotes: [] }))).toMatch(
      /already past[\s\S]*days earlier[\s\S]*doesn't overlap/,
    );
    expect(
      texts(
        edition({
          key: 'tsukubasan-ume-matsuri-2028',
          from: '2026-02-07',
          to: '2026-03-15',
          textQuotes: [],
        }),
      ),
    ).toContain('the same dates as edition tsukubasan-ume-matsuri-2026');
  });
});

describe('weekdayMismatch', () => {
  it('reads 2月7日（土） and 2/7(土), full width too', () => {
    expect(weekdayMismatch('２月７日（土）', '2027-02-07')).toContain('2027-02-07 is a 日曜日');
    expect(weekdayMismatch('2/6(土)〜3/7(日)', '2027-02-06')).toBeNull();
  });
  it('puts a month before the start month in the next year', () => {
    expect(weekdayMismatch('11/3(火)〜2/14(日)', '2026-11-03')).toBeNull(); // 2027-02-14 is a Sunday
  });
});
