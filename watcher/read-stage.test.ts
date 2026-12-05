import { describe, expect, it } from 'vitest';
import type { DataDocs } from '../scripts/build-data.ts';
import { fingerprint, type PageCheck } from './compare-pages.ts';
import type { FetchedPage } from './fetch-pages.ts';
import { fakeProvider } from './llm/fake.ts';
import type { PageReading } from './read-pages-llm.ts';
import { readChanged, settleReads, type ReadResult } from './read-stage.ts';
import type { WatcherState } from './state.ts';

const docs = {
  species: [{ id: 'ume', kind: 'bloom', name_ja: '梅' }],
  places: [
    {
      id: 'kodokan',
      name_ja: '弘道館',
      plantings: [{ id: 'kodokan-ume', kind: 'bloom', species: 'ume' }],
    },
  ],
  festivals: [],
  sources: [
    { id: 'top', url: 'https://a.jp/', planting_ids: ['kodokan-ume'], format: 'counts trees' },
    { id: 'news', url: 'https://b.jp/news/', index: true, planting_ids: ['kodokan-ume'] },
  ],
} as unknown as DataDocs;

const page = (id: string, url: string, text: string): FetchedPage => ({
  id,
  url,
  status: 'ok',
  text,
});
const top = page('top', 'https://a.jp/', '梅は3分咲きです');
const post1 = page('news', 'https://b.jp/news/1', '梅が咲き始めました');
const post2 = page('news', 'https://b.jp/news/2', 'お知らせ');

const check = (id: string, over: Partial<PageCheck> = {}): PageCheck => ({
  id,
  outcome: 'changed',
  status: 'ok',
  firstSeen: false,
  read: true,
  ...over,
});
const topCheck = check('top');
const post1Check = check('news', { page: post1.url, note: 'new post' });
const post2Check = check('news', { page: post2.url, note: 'new post' });

const read = (n: number): PageReading => ({
  read: true,
  findings: Array.from({ length: n }, () => ({}) as PageReading['findings'][number]),
  flags: [],
});
const unread: PageReading = {
  read: false,
  findings: [],
  flags: [{ kind: 'watcher-fault', source_id: 'x', text: 'LLM call failed' }],
};

const before: WatcherState = {
  sources: { top: { text_hash: 'old', image_hash: 'oldi', last_checked: '2027-01-30' } },
  index: {
    news: {
      seen: ['https://b.jp/news/0'],
      last_findings: { url: 'https://b.jp/news/0', text_hash: 'lf' },
    },
  },
};
const next: WatcherState = {
  sources: {
    top: { text_hash: 'new', image_hash: 'newi', last_checked: '2027-01-31', last_status: 'ok' },
  },
  index: {
    news: {
      seen: ['https://b.jp/news/0', post1.url, post2.url],
      last_findings: { url: 'https://b.jp/news/0', text_hash: 'lf2' },
    },
  },
};

describe('readChanged', () => {
  it('reads each check marked read, with the source hint, and skips the rest', async () => {
    const p = fakeProvider({ findings: [] });
    const r = await readChanged(
      [topCheck, check('top', { read: false }), post1Check],
      [top],
      [post1],
      docs,
      p,
      '2027-01-31',
      0,
    );
    expect(r.map((x) => x.page.url)).toEqual([top.url, post1.url]);
    expect(p.requests).toHaveLength(2);
    expect(p.requests[0]!.prompt).toContain(
      'Source note (ours, about how this source reports): counts trees',
    );
  });

  it('without a provider, marks every page as not read', async () => {
    const r = await readChanged([topCheck], [top], [], docs, null, '2027-01-31', 0);
    expect(r[0]!.reading.read).toBe(false);
  });
});

describe('settleReads', () => {
  it('notes the findings and keeps the new state when pages were read', () => {
    const s = settleReads(
      [
        { check: topCheck, page: top, reading: read(2) },
        { check: post2Check, page: post2, reading: read(0) },
      ],
      before,
      next,
    );
    expect(s.state.sources.top!.text_hash).toBe('new');
    expect(s.checks.get(topCheck)!.note).toBe('2 findings');
    expect(s.checks.get(post2Check)!.note).toBe('new post; no findings');
  });

  it("puts a source's old hashes back when its page wasn't read, keeping last_checked", () => {
    const s = settleReads([{ check: topCheck, page: top, reading: unread }], before, next);
    expect(s.state.sources.top).toEqual({
      text_hash: 'old',
      image_hash: 'oldi',
      last_checked: '2027-01-31',
      last_status: 'ok',
    });
    expect(s.checks.get(topCheck)).toMatchObject({
      read: false,
      note: 'not read, retried next run',
    });
    expect(s.flags).toEqual(unread.flags);
  });

  it('drops the hashes of a source first seen this run when its page was not read', () => {
    const s = settleReads(
      [{ check: topCheck, page: top, reading: unread }],
      { sources: {}, index: {} },
      next,
    );
    expect(s.state.sources.top).toEqual({ last_checked: '2027-01-31', last_status: 'ok' });
  });

  it("un-sees a new post that wasn't read, so the next run reads it", () => {
    const s = settleReads([{ check: post1Check, page: post1, reading: unread }], before, next);
    expect(s.state.index.news!.seen).toEqual(['https://b.jp/news/0', post2.url]);
  });

  it("puts back the last page with findings' old hashes when its re-read failed", () => {
    const lf = page('news', 'https://b.jp/news/0', 'x');
    const c = check('news', { page: lf.url, note: 'last page with findings' });
    const s = settleReads([{ check: c, page: lf, reading: unread }], before, next);
    expect(s.state.index.news!.last_findings).toEqual(before.index.news!.last_findings);
    expect(s.state.index.news!.seen).toEqual(next.index.news!.seen);
  });

  it('makes the first followed page with findings the last page with findings', () => {
    const results: ReadResult[] = [
      { check: post2Check, page: post2, reading: read(0) },
      { check: post1Check, page: post1, reading: read(1) },
      { check: check('news', { page: 'https://b.jp/news/3' }), page: post2, reading: read(1) },
    ];
    const s = settleReads(results, before, next);
    expect(s.state.index.news!.last_findings).toEqual({ url: post1.url, ...fingerprint(post1) });
  });

  it("doesn't touch the last page with findings when no followed page gave any", () => {
    const s = settleReads([{ check: post1Check, page: post1, reading: read(0) }], before, next);
    expect(s.state.index.news!.last_findings).toEqual(next.index.news!.last_findings);
  });
});
