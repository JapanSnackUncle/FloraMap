// fetch-pages against small made-up pages on a local server (plan.md A8-9). Runs a real
// headless Chromium, so it needs `npx playwright install chromium` once (CI does it).

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fetchPages, samePage, USER_AGENT, type FetchedPage } from './fetch-pages.ts';

// Longer than MIN_TEXT_CHARS (50) on its own, so a page holding only this isn't "empty".
const STATUS_TEXT =
  '弘道館の梅の開花情報。現在、園内全体で55本が開花しています。三分咲きの木が4本、五分咲きの木が3本、八分咲きの木が1本あります。';

const page = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>テスト</title></head><body>${body}</body></html>`;

const ROUTES: Record<string, (res: import('node:http').ServerResponse) => void> = {
  '/robots.txt': (res) => res.end('User-agent: *\nDisallow: /private\n'),
  '/ok': (res) =>
    res.end(
      page(
        `<header>サイト名 メニュー</header><nav><a href="/">ホーム</a> お知らせ</nav>` +
          `<main><h1>開花情報</h1><p>${STATUS_TEXT}</p><a href="/news/1">第1回</a></main>` +
          `<footer>〒310-0011 水戸市 電話 029-000-0000</footer>`,
      ),
    ),
  '/no-main': (res) =>
    res.end(
      page(
        `<nav><a href="/menu">メニュー</a></nav><div><p>${STATUS_TEXT}</p><a href="/news/2">第2回</a></div><footer>住所</footer>`,
      ),
    ),
  '/js': (res) =>
    res.end(
      page(`<div id="app"></div><script>setTimeout(() => {
        document.getElementById('app').textContent = ${JSON.stringify(STATUS_TEXT)};
      }, 300);</script>`),
    ),
  '/empty-202': (res) => {
    res.statusCode = 202;
    res.end('');
  },
  '/missing': (res) => {
    res.statusCode = 404;
    res.end(page('<p>ページが見つかりません</p>'));
  },
  '/forbidden': (res) => {
    res.statusCode = 403;
    res.end('');
  },
  '/moved': (res) => {
    res.statusCode = 302;
    res.setHeader('Location', '/elsewhere');
    res.end();
  },
  '/elsewhere': (res) => res.end(page(`<p>${STATUS_TEXT}</p>`)),
  '/slash/': (res) => res.end(page(`<p>${STATUS_TEXT}</p>`)),
  '/slash': (res) => {
    res.statusCode = 301;
    res.setHeader('Location', '/slash/');
    res.end();
  },
  '/private/page': (res) => res.end(page(`<p>${STATUS_TEXT}</p>`)),
};

Object.assign(ROUTES, {
  // A dead page served with HTTP 200, as most Japanese CMSs do.
  '/soft-404': (res: import('node:http').ServerResponse) =>
    res.end(
      page(
        '<p>お探しのページは見つかりませんでした。URLが変更されたか、削除された可能性があります。トップページからお探しください。</p>',
      ),
    ),
  '/busy': (res: import('node:http').ServerResponse) =>
    res.end(
      page(
        '<p>ただいまアクセスが集中しております。しばらく時間をおいてから再度アクセスしてください。</p>',
      ),
    ),
  // A real page that mentions the phrase in passing: long, so it doesn't count.
  '/long-mention': (res: import('node:http').ServerResponse) =>
    res.end(
      page(
        `<p>${STATUS_TEXT.repeat(15)}</p><p>まつり期間中は駐車場へのアクセスが集中しますので公共交通機関をご利用ください。</p>`,
      ),
    ),
  // The status lives in a sidebar box: kept.
  '/aside': (res: import('node:http').ServerResponse) =>
    res.end(page(`<nav>メニュー</nav><aside><h2>開花情報</h2><p>${STATUS_TEXT}</p></aside>`)),
  // Text that appears only once scrolled into view (lazy loading).
  '/lazy': (res: import('node:http').ServerResponse) =>
    res.end(
      page(`<p>イベント情報のページです。下にスクロールすると最新の開花状況が表示されます。ご確認ください。</p>
        <div style="height:4000px"></div><div id="late"></div>
        <script>new IntersectionObserver((es, o) => { if (es[0].isIntersecting) {
          document.getElementById('late').textContent = ${JSON.stringify(STATUS_TEXT)}; o.disconnect(); }
        }).observe(document.getElementById('late'));</script>`),
    ),
});

let server: Server;
let base = '';
const seenAgents = new Set<string>();
let results: Map<string, FetchedPage>;

beforeAll(async () => {
  server = createServer((req, res) => {
    seenAgents.add(String(req.headers['user-agent']));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    (ROUTES[req.url ?? ''] ?? ROUTES['/missing']!)(res);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const paths = [
    '/ok',
    '/no-main',
    '/js',
    '/empty-202',
    '/missing',
    '/forbidden',
    '/moved',
    '/slash',
    '/private/page',
    '/soft-404',
    '/busy',
    '/long-mention',
    '/aside',
    '/lazy',
  ];
  const pages = await fetchPages(
    paths.map((p) => ({ id: p, url: base + p, screenshot: p === '/ok' })),
    { gapMs: 0, timeoutMs: 10_000, settleMs: 2_000 },
  );
  results = new Map(pages.map((p) => [p.id, p]));
}, 60_000);

afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

const get = (id: string) => results.get(id)!;

describe('fetchPages', () => {
  it('identifies itself with our user agent on every request, robots.txt included', () => {
    expect([...seenAgents]).toEqual([USER_AGENT]);
  });

  it('reads the main text without the header, menus and footer', () => {
    expect(get('/ok')).toMatchObject({ status: 'ok', httpStatus: 200, title: 'テスト' });
    expect(get('/ok').text).toContain('55本が開花');
    expect(get('/ok').text).not.toMatch(/メニュー|水戸市/);
  });

  it('without a <main>, still leaves out the menus and footer', () => {
    expect(get('/no-main').text).toContain('55本が開花');
    expect(get('/no-main').text).not.toMatch(/メニュー|住所/);
  });

  it('reads text a script adds after loading (pages built by JavaScript)', () => {
    expect(get('/js')).toMatchObject({ status: 'ok' });
    expect(get('/js').text).toContain('55本が開花');
  });

  it("lists the main content's links, absolute, for index sources (menus left out)", () => {
    expect(get('/ok').links).toEqual([{ href: `${base}/news/1`, text: '第1回' }]);
    expect(get('/no-main').links).toEqual([{ href: `${base}/news/2`, text: '第2回' }]);
  });

  it('takes a PNG screenshot only when asked', () => {
    const png = get('/ok').screenshot!;
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(get('/no-main').screenshot).toBeUndefined();
  });

  it('reports empty, not-found, blocked and redirect', () => {
    expect(get('/empty-202')).toMatchObject({ status: 'empty', httpStatus: 202 });
    expect(get('/missing')).toMatchObject({ status: 'not-found', httpStatus: 404 });
    expect(get('/forbidden')).toMatchObject({ status: 'blocked', httpStatus: 403 });
    expect(get('/moved')).toMatchObject({ status: 'redirect', finalUrl: `${base}/elsewhere` });
    expect(get('/moved').text).toContain('55本が開花'); // still read, and flagged
  });

  it('ignores a redirect that only adds a trailing slash', () => {
    expect(get('/slash')).toMatchObject({ status: 'ok', finalUrl: `${base}/slash/` });
  });

  it('reports a "not found" page served as HTTP 200 as not-found', () => {
    expect(get('/soft-404')).toMatchObject({ status: 'not-found', httpStatus: 200 });
    expect(get('/soft-404').detail).toMatch(/page says 「.+」/);
  });

  it('reports an overload or bot-check page as blocked, but not a long page that mentions it', () => {
    expect(get('/busy')).toMatchObject({ status: 'blocked', httpStatus: 200 });
    expect(get('/long-mention').status).toBe('ok');
  });

  it('keeps a status box in a sidebar', () => {
    expect(get('/aside').text).toContain('55本が開花');
    expect(get('/aside').text).not.toContain('メニュー');
  });

  it('scrolls first, so text that loads when scrolled into view is read', () => {
    expect(get('/lazy').text).toContain('55本が開花');
  });

  it('obeys robots.txt: a disallowed page is never requested', () => {
    expect(get('/private/page')).toMatchObject({
      status: 'blocked',
      detail: 'robots.txt disallows it',
    });
  });
});

describe('samePage', () => {
  it('ignores scheme, www., trailing slash and #fragment, but not the path or query', () => {
    expect(samePage('http://www.example.jp/a/', 'https://example.jp/a#top')).toBe(true);
    expect(samePage('https://example.jp/a', 'https://example.jp/b')).toBe(false);
    expect(samePage('https://example.jp/a?id=1', 'https://example.jp/a?id=2')).toBe(false);
  });
});
