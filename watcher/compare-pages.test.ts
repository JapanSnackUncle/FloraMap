import { describe, expect, it } from 'vitest';
import { comparePages, hash } from './compare-pages.ts';
import type { FetchedPage } from './fetch-pages.ts';
import { LOG_COLUMNS, logLines, runStamp } from './log.ts';
import { EMPTY_STATE } from './state.ts';

const page = (over: Partial<FetchedPage> = {}): FetchedPage => ({
  id: 'kodokan-ume-status',
  url: 'https://kodokan-ibaraki.jp/news/',
  status: 'ok',
  detail: 'HTTP 200',
  text: '弘道館の梅の開花情報（第2回）9本が開花しています',
  images: ['https://kodokan-ibaraki.jp/img/ume1.jpg'],
  ...over,
});

/** Run once to get a state, then compare `second` against it. */
const twice = (second: FetchedPage, starts?: Map<string, string[]>) => {
  const first = comparePages([page()], EMPTY_STATE, '2027-01-17');
  return comparePages([second], first.state, '2027-01-18', starts);
};

describe('comparePages', () => {
  it('a first fetch is changed, and read', () => {
    const { checks, state } = comparePages([page()], EMPTY_STATE, '2027-01-17');
    expect(checks[0]).toMatchObject({ outcome: 'changed', firstSeen: true, read: true });
    expect(state.sources['kodokan-ume-status']).toMatchObject({
      last_checked: '2027-01-17',
      last_status: 'ok',
      text_hash: hash(page().text!),
    });
  });

  it('the same text and images are unchanged, and not read', () => {
    const { checks, state } = twice(page());
    expect(checks[0]).toMatchObject({ outcome: 'unchanged', read: false });
    expect(state.sources['kodokan-ume-status']!.last_checked).toBe('2027-01-18');
  });

  it('new text is changed', () => {
    const { checks } = twice(page({ text: '弘道館の梅の開花情報（第3回）55本が開花しています' }));
    expect(checks[0]).toMatchObject({ outcome: 'changed', what: ['text'], read: true });
  });

  it('a swapped image with the same text is changed (日立さくらまつり’s banner)', () => {
    const { checks } = twice(page({ images: ['https://kodokan-ibaraki.jp/img/banner-2027.jpg'] }));
    expect(checks[0]).toMatchObject({ outcome: 'changed', what: ['images'] });
  });

  it('a failed fetch (404) is failed, keeps the last good hashes, and still counts as checked', () => {
    const { checks, state } = twice(
      page({ status: 'not-found', detail: 'HTTP 404', text: undefined }),
    );
    expect(checks[0]).toMatchObject({ outcome: 'failed', status: 'not-found', read: false });
    expect(state.sources['kodokan-ume-status']).toMatchObject({
      last_checked: '2027-01-18',
      last_status: 'not-found',
      text_hash: hash(page().text!),
    });
    // Back to normal next run: compared with the last good fetch, so unchanged.
    const again = comparePages([page()], state, '2027-01-19');
    expect(again.checks[0]!.outcome).toBe('unchanged');
  });

  it('ignores a page-view counter (a line that is only a number)', () => {
    const counted = (n: string) => page({ text: `${page().text}\n${n}` });
    const first = comparePages([counted('196,232')], EMPTY_STATE, '2027-01-17');
    const { checks } = comparePages([counted('196,233')], first.state, '2027-01-18');
    expect(checks[0]!.outcome).toBe('unchanged');
  });

  it('compares images as a set: a reshuffled carousel is unchanged', () => {
    const imgs = ['https://x.jp/a.jpg', 'https://x.jp/b.jpg'];
    const first = comparePages([page({ images: imgs })], EMPTY_STATE, '2027-01-17');
    const { checks } = comparePages(
      [page({ images: [...imgs].reverse() })],
      first.state,
      '2027-01-18',
    );
    expect(checks[0]!.outcome).toBe('unchanged');
  });

  it('a start-of-season check reads an unchanged page and is recorded as done', () => {
    const starts = new Map([['kodokan-ume-status', ['kodokan-ume 2027-01-17']]]);
    const { checks, state } = twice(page(), starts);
    expect(checks[0]).toMatchObject({ outcome: 'unchanged', read: true });
    expect(state.start_checks_done).toEqual(['kodokan-ume 2027-01-17']);
  });

  it('a failed start-of-season check is not recorded, so it tries again next run', () => {
    const starts = new Map([['kodokan-ume-status', ['kodokan-ume 2027-01-17']]]);
    const { state } = twice(page({ status: 'error', text: undefined }), starts);
    expect(state.start_checks_done).toEqual([]);
  });
});

describe('the log', () => {
  it('writes one CSV line per source, with what changed', () => {
    const { checks } = twice(page({ text: 'new, with a comma' }));
    expect(logLines('2027-01-18T07:02', checks)).toEqual([
      '2027-01-18T07:02,kodokan-ume-status,changed,ok,HTTP 200; text changed,yes,',
    ]);
    expect(LOG_COLUMNS).toHaveLength(7);
  });

  it('marks a first fetch and a failure', () => {
    const first = comparePages([page()], EMPTY_STATE, '2027-01-17').checks;
    expect(logLines('t', first)[0]).toContain('first fetch');
    const failed = twice(
      page({ status: 'blocked', detail: 'robots.txt disallows it', text: undefined }),
    );
    expect(logLines('t', failed.checks)[0]).toBe(
      't,kodokan-ume-status,failed,blocked,robots.txt disallows it,,',
    );
  });

  it('stamps runs in Japan time', () => {
    expect(runStamp(new Date('2027-01-16T22:02:30Z'))).toBe('2027-01-17T07:02');
  });
});
