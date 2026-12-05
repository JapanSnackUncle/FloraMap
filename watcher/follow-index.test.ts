import { describe, expect, it } from 'vitest';
import { hash } from './compare-pages.ts';
import type { FetchedPage } from './fetch-pages.ts';
import {
  applyFollow,
  followRequests,
  MAX_NEW_LINKS,
  planIndex,
  postLinks,
  type IndexPlan,
} from './follow-index.ts';
import { logLines } from './log.ts';
import type { IndexState } from './state.ts';

const INDEX = 'https://kodokan-ibaraki.jp/news/';
const post = (n: number) => `https://kodokan-ibaraki.jp/news/detail?id=${n}`;
const index = (hrefs: string[], over: Partial<FetchedPage> = {}) => ({
  url: INDEX,
  links: hrefs.map((href) => ({ href, text: '' })),
  ...over,
});
const ok = (url: string, text = '弘道館の梅 開花情報 9本が開花しています'): FetchedPage => ({
  id: 'kodokan-status',
  url,
  status: 'ok',
  detail: 'HTTP 200',
  text,
});
const failed = (url: string): FetchedPage => ({
  id: 'kodokan-status',
  url,
  status: 'error',
  detail: 'timeout',
});
const run = (
  links: string[],
  st: IndexState | undefined,
  fetched: (p: IndexPlan) => FetchedPage[],
) => {
  const plan = planIndex('kodokan-status', index(links), st);
  return { plan, ...applyFollow(plan, fetched(plan), st) };
};

describe('postLinks', () => {
  it('keeps same-site pages in page order, once each, without fragments', () => {
    expect(
      postLinks(
        index([
          post(2),
          'https://www.kodokan-ibaraki.jp/news/detail?id=1#top', // www. is the same site
          post(2),
          'https://example.com/other', // another site
          'mailto:info@kodokan-ibaraki.jp',
          'tel:029-000-0000',
          'https://kodokan-ibaraki.jp/files/kaika.pdf', // a file
          'https://kodokan-ibaraki.jp/img/ume.JPG',
        ]),
      ),
    ).toEqual([post(2), 'https://www.kodokan-ibaraki.jp/news/detail?id=1']);
  });

  it('skips the index itself and its paging (same path, any query)', () => {
    expect(
      postLinks(
        index([
          'https://kodokan-ibaraki.jp/news/?page=2',
          'https://kodokan-ibaraki.jp/news',
          'https://kodokan-ibaraki.jp/news/#contents',
          post(5),
        ]),
      ),
    ).toEqual([post(5)]);
  });

  it('judges the site by where the index ended up after a redirect', () => {
    const links = postLinks(
      index(['https://new.example.jp/blog/1', post(1)], {
        finalUrl: 'https://new.example.jp/blog/',
      }),
    );
    expect(links).toEqual(['https://new.example.jp/blog/1']);
  });
});

describe('an index source, run by run', () => {
  it('first run: marks every link seen and reads none', () => {
    const r = run([post(3), post(2), post(1)], undefined, () => []);
    expect(r.plan.fetch).toEqual([]);
    expect(followRequests(r.plan)).toEqual([]);
    expect(r.state).toEqual({ seen: [post(3), post(2), post(1)] });
    expect(r.checks).toEqual([]);
    expect(r.note).toBe('first run: 3 links marked seen, none read');
  });

  it('later runs: reads only new links, with screenshots', () => {
    const st = { seen: [post(2), post(1)] };
    const r = run([post(3), post(2), post(1)], st, (p) => p.fetch.map((u) => ok(u)));
    expect(followRequests(r.plan)).toEqual([
      { id: 'kodokan-status', url: post(3), screenshot: true },
    ]);
    expect(r.checks).toEqual([
      expect.objectContaining({ page: post(3), outcome: 'changed', read: true, note: 'new post' }),
    ]);
    expect(r.state.seen).toEqual([post(2), post(1), post(3)]);
    expect(r.note).toBe('1 new link');
  });

  it('nothing new: fetches nothing', () => {
    const r = run([post(2), post(1)], { seen: [post(1), post(2)] }, () => []);
    expect(followRequests(r.plan)).toEqual([]);
    expect(r.note).toBe('0 new links');
  });

  it('a link that left the page and came back is not new (seen is kept forever)', () => {
    const st = { seen: [post(1), post(2), post(3)] };
    expect(run([post(1)], st, () => []).plan.fetch).toEqual([]);
  });

  it(`over ${MAX_NEW_LINKS} new links: reads the first ${MAX_NEW_LINKS}, skips and flags the rest`, () => {
    const links = Array.from({ length: 13 }, (_, i) => post(100 - i));
    const r = run(links, { seen: [] }, (p) => p.fetch.map((u) => ok(u)));
    expect(r.plan.fetch).toEqual(links.slice(0, 10));
    expect(r.checks.filter((c) => c.read)).toHaveLength(10);
    expect(r.state.seen).toEqual(links); // the skipped 3 too: never read later
    expect(r.flags).toEqual([
      {
        kind: 'page-broken',
        source_id: 'kodokan-status',
        text: '13 new links in one run: read 10, skipped 3 (a site redesign?)',
      },
    ]);
    expect(r.note).toBe('10 new links, 3 skipped');
  });
});

describe('a new post that fails to load', () => {
  it('is tried again next run, then given up on and flagged after 3 runs', () => {
    let st: IndexState = { seen: [] };
    for (const n of [1, 2]) {
      const r = run([post(9)], st, (p) => p.fetch.map(failed));
      expect(r.checks[0]).toMatchObject({ outcome: 'failed', read: false });
      expect(r.checks[0]!.note).toBe(`new post, failed run ${n} of 3`);
      expect(r.flags).toEqual([]);
      st = r.state;
      expect(st.seen).toEqual([]);
      expect(st.failures).toEqual({ [post(9)]: n });
    }
    const r = run([post(9)], st, (p) => p.fetch.map(failed));
    expect(r.state).toEqual({ seen: [post(9)] });
    expect(r.flags[0]!.text).toBe(
      `a new post couldn't be read in 3 runs (error: timeout), given up: ${post(9)}`,
    );
  });

  it('that loads on a retry is read and its count forgotten', () => {
    const st = { seen: [], failures: { [post(9)]: 2 } };
    const r = run([post(9)], st, (p) => p.fetch.map((u) => ok(u)));
    expect(r.checks[0]).toMatchObject({ outcome: 'changed', read: true });
    expect(r.state).toEqual({ seen: [post(9)] });
  });

  it('that has left the index page is forgotten', () => {
    const st = { seen: [post(1)], failures: { [post(9)]: 1 } };
    expect(run([post(1)], st, () => []).state).toEqual({ seen: [post(1)] });
  });
});

describe('the last page with findings (a season page updated in place)', () => {
  const SEASON = 'https://www.city.itako.lg.jp/kankou/kankou-ayame-kaika/page005229.html';
  const itako = (st: IndexState, page: FetchedPage) => {
    const plan = planIndex(
      'itako-ayame-status',
      {
        url: 'https://www.city.itako.lg.jp/kankou/kankou-ayame-kaika/',
        links: [{ href: SEASON, text: '' }],
      },
      st,
    );
    return { plan, ...applyFollow(plan, [page], st) };
  };
  const known = (text: string): IndexState => ({
    seen: [SEASON],
    last_findings: { url: SEASON, text_hash: hash(text), image_hash: hash('') },
  });

  it('is fetched every run and read when it changed', () => {
    const r = itako(known('6/1 三分咲き'), ok(SEASON, '6/5 見頃'));
    expect(followRequests(r.plan)).toEqual([
      { id: 'itako-ayame-status', url: SEASON, screenshot: true },
    ]);
    expect(r.checks[0]).toMatchObject({ outcome: 'changed', what: ['text'], read: true });
    expect(r.state.last_findings).toEqual({
      url: SEASON,
      text_hash: hash('6/5 見頃'),
      image_hash: hash(''),
    });
  });

  it('is not read when unchanged', () => {
    const r = itako(known('6/1 三分咲き'), ok(SEASON, '6/1 三分咲き'));
    expect(r.checks[0]).toMatchObject({ outcome: 'unchanged', read: false });
  });

  it('is read when no hashes were stored with it', () => {
    const r = itako({ seen: [SEASON], last_findings: { url: SEASON } }, ok(SEASON));
    expect(r.checks[0]!.read).toBe(true);
  });

  it('a failed fetch is logged only, and keeps the stored hashes', () => {
    const st = known('6/1 三分咲き');
    const r = itako(st, { ...failed(SEASON), id: 'itako-ayame-status' });
    expect(r.checks[0]).toMatchObject({ outcome: 'failed', read: false });
    expect(r.flags).toEqual([]);
    expect(r.state.last_findings).toEqual(st.last_findings);
  });
});

describe('log lines for followed pages', () => {
  it('carry the page URL in their own column', () => {
    const r = run([post(3), post(2)], { seen: [post(2)] }, (p) => p.fetch.map((u) => ok(u)));
    expect(logLines('t', r.checks)).toEqual([
      `t,kodokan-status,${post(3)},changed,ok,HTTP 200; new post,yes,`,
    ]);
  });
});
