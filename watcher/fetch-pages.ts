// Stage 2 of the watcher: download each due page, politely (CLAUDE.md, "Source and legal
// rules"). Every page is rendered in headless Chromium (Playwright), so pages built by JavaScript
// work and the LLM can be given a screenshot of what a visitor sees (plan.md A8: text and image
// together). Screenshots stay in memory; nothing here writes files.
//
// Politeness: user agent USER_AGENT; robots.txt read once per site per run and obeyed; one
// request at a time per site, HOST_GAP_MS apart (different sites run side by side).
//
// Each page ends as one status, in this order:
//   blocked    robots.txt disallows it, the site answers 401 / 403 / 429, or the page is a
//              bot check or 「アクセスが集中」 notice served as a normal page (BLOCKED_PHRASES)
//   not-found  404 / 410, or a "page not found" page served as a normal page (NOT_FOUND_PHRASES:
//              the usual Japanese CMS behaviour)
//   error      no answer, timeout, or a 5xx
//   empty      the page has less than MIN_TEXT_CHARS of text (e.g. 笠間's HTTP 202 with no body)
//   redirect   it ended at a different page (scheme, www., trailing slash and #fragment aside):
//              text and screenshot are kept, and the digest flags it so R can update the URL
//   ok
// A site with a broken HTTPS certificate (common on small municipal sites) is read anyway, since
// the page is public and only read, and `certificateError` flags it.

import { chromium, type BrowserContext } from 'playwright';
import robotsParser from 'robots-parser';

export const USER_AGENT = 'KisetsuDoki/1.0';
/** Pause between two requests to the same site. */
export const HOST_GAP_MS = 5000;
/** Longest wait for a page to load. */
export const PAGE_TIMEOUT_MS = 30_000;
/** Extra wait for a JavaScript-built page to finish its requests (ひたち海浜公園). */
export const SETTLE_MS = 10_000;
/** Less main text than this = an empty page. */
export const MIN_TEXT_CHARS = 50;
/** Screenshots are the full page, cut off at this height (a very long news page). */
export const SCREENSHOT_MAX_PX = 6000;
export const VIEWPORT = { width: 1280, height: 900 };

export type FetchStatus = 'ok' | 'redirect' | 'not-found' | 'empty' | 'blocked' | 'error';

export interface PageRequest {
  /** The source ID; a page followed from an index source keeps its source's ID (A8-11). */
  id: string;
  url: string;
  /** Index list pages need no screenshot, only the posts read from them. */
  screenshot: boolean;
}

export interface FetchedPage {
  id: string;
  url: string;
  status: FetchStatus;
  /** Why, in a few words (HTTP status, error message). */
  detail?: string;
  httpStatus?: number;
  /** Where the page ended up, when that's not `url`. */
  finalUrl?: string;
  title?: string;
  /** The main text (CHROME_SELECTOR left out; else the whole page's text), whitespace tidied. */
  text?: string;
  /** The main content's links (same parts as `text`), absolute: index sources follow them. */
  links?: { href: string; text: string }[];
  /**
   * The images in the main content (same parts as `text`), absolute URLs in page order: a
   * swapped banner with unchanged text still counts as a change (日立さくらまつり's dates).
   */
  images?: string[];
  /** PNG, full page up to SCREENSHOT_MAX_PX tall. */
  screenshot?: Buffer;
  /** Read despite a broken HTTPS certificate: the digest flags it. */
  certificateError?: true;
}

export interface FetchOptions {
  gapMs?: number;
  timeoutMs?: number;
  settleMs?: number;
}

/**
 * The parts of a page left out of its main text: the site's own header, menus and footer, which
 * change for reasons that have nothing to do with the status (a new banner in the menu) and would
 * bury it. Sidebars (`aside`) stay in: a 「開花情報」 box often lives there. Mozilla's Readability
 * was tried first (2026-12-01) and kept footers instead of content on most of our municipal pages.
 */
export const CHROME_SELECTOR =
  'header, nav, footer, [role=banner], [role=navigation], [role=contentinfo], script, style, noscript';

/** A "page not found" page served with HTTP 200 (soft 404). */
export const NOT_FOUND_PHRASES = [
  'ページが見つかりません',
  'ページは見つかりませんでした',
  'お探しのページは',
  'ページは削除された',
  'Page Not Found',
  '404 Not Found',
];
/** A bot check or overload notice served with HTTP 200. */
export const BLOCKED_PHRASES = [
  'アクセスが集中',
  'アクセスが制限',
  'ロボットではありません',
  'Just a moment',
  'Access denied',
  'Access Denied',
  'Attention Required',
];
/**
 * The phrases count in the title, or in the text of a short page only: a long real page may
 * mention 「アクセスが集中しますので」 in passing.
 */
export const SUSPECT_MAX_CHARS = 1000;

/** Which phrase marks this page as not found or blocked, if any. */
export function suspectPage(
  title: string,
  text: string,
): { status: 'not-found' | 'blocked'; phrase: string } | undefined {
  const where = text.length <= SUSPECT_MAX_CHARS ? `${title}\n${text}` : title;
  for (const [status, phrases] of [
    ['blocked', BLOCKED_PHRASES],
    ['not-found', NOT_FOUND_PHRASES],
  ] as const) {
    const phrase = phrases.find((p) => where.includes(p));
    if (phrase) return { status, phrase };
  }
  return undefined;
}

/** Fetch every page; pages on the same site one after another, sites side by side. */
export async function fetchPages(
  requests: PageRequest[],
  options: FetchOptions = {},
): Promise<FetchedPage[]> {
  const opts = { gapMs: HOST_GAP_MS, timeoutMs: PAGE_TIMEOUT_MS, settleMs: SETTLE_MS, ...options };
  const byHost = new Map<string, PageRequest[]>();
  for (const r of requests) {
    const host = new URL(r.url).host;
    byHost.set(host, [...(byHost.get(host) ?? []), r]);
  }
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ userAgent: USER_AGENT, viewport: VIEWPORT });
    // Only used to retry a page whose certificate Chromium refused.
    const lax = await browser.newContext({
      userAgent: USER_AGENT,
      viewport: VIEWPORT,
      ignoreHTTPSErrors: true,
    });
    const fetchPage = async (r: PageRequest): Promise<FetchedPage> => {
      const first = await fetchOne(context, r, opts);
      if (first.status !== 'error' || !/ERR_CERT|SSL|certificate/i.test(first.detail ?? ''))
        return first;
      const again = await fetchOne(lax, r, opts);
      return { ...again, certificateError: true, detail: `${again.detail}, certificate error` };
    };
    const results = await Promise.all(
      [...byHost.values()].map(async (list) => {
        const robots = await loadRobots(list[0]!.url, opts.timeoutMs);
        const out: FetchedPage[] = [];
        for (const [i, r] of list.entries()) {
          if (i > 0 && opts.gapMs) await new Promise((ok) => setTimeout(ok, opts.gapMs));
          if (robots && robots.isAllowed(r.url, USER_AGENT) === false) {
            out.push({
              id: r.id,
              url: r.url,
              status: 'blocked',
              detail: 'robots.txt disallows it',
            });
            continue;
          }
          out.push(await fetchPage(r));
        }
        return out;
      }),
    );
    const byId = new Map(results.flat().map((p) => [`${p.id} ${p.url}`, p]));
    return requests.map((r) => byId.get(`${r.id} ${r.url}`)!);
  } finally {
    await browser.close();
  }
}

/** The site's robots.txt, or undefined (no file, or unreachable: everything allowed). */
async function loadRobots(pageUrl: string, timeoutMs: number) {
  const robotsUrl = new URL('/robots.txt', pageUrl).href;
  try {
    const res = await fetch(robotsUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return undefined;
    return robotsParser(robotsUrl, await res.text());
  } catch {
    return undefined;
  }
}

/** The same page, written differently: scheme, www., trailing slash and #fragment don't count. */
export function samePage(a: string, b: string): boolean {
  const norm = (u: string) => {
    const x = new URL(u);
    const host = x.host.replace(/^www\./, '');
    const path = x.pathname.replace(/\/+$/, '') || '/';
    return `${host}${path}${x.search}`;
  };
  return norm(a) === norm(b);
}

const tidy = (s: string) =>
  s
    .replace(/[^\S\n]+/g, ' ') // runs of spaces of any kind (full-width included), not newlines
    .replace(/ *\n[\s]*/g, '\n')
    .trim();

async function fetchOne(
  context: BrowserContext,
  r: PageRequest,
  opts: Required<FetchOptions>,
): Promise<FetchedPage> {
  const base = { id: r.id, url: r.url };
  const page = await context.newPage();
  try {
    const res = await page.goto(r.url, { waitUntil: 'load', timeout: opts.timeoutMs });
    if (!res) return { ...base, status: 'error', detail: 'no response' };
    await page.waitForLoadState('networkidle', { timeout: opts.settleMs }).catch(() => {});
    const httpStatus = res.status();
    const finalUrl = page.url() === r.url ? undefined : page.url();
    const http = { httpStatus, finalUrl, detail: `HTTP ${httpStatus}` };
    if ([401, 403, 429].includes(httpStatus)) return { ...base, ...http, status: 'blocked' };
    if ([404, 410].includes(httpStatus)) return { ...base, ...http, status: 'not-found' };
    if (httpStatus >= 400) return { ...base, ...http, status: 'error' };

    // Some sites answer 202 with a small script that checks the browser and reloads the page
    // (笠間, 下妻, 筑西…): reading during that reload fails, so wait for it and try once more.
    const read = () =>
      page.evaluate((chrome) => {
        // Main text: the visible text without the site's header, menus and footer, read
        // with them hidden for a moment (innerText only works on what's displayed), then put back.
        const root = document.querySelector('main, [role=main]') ?? document.body;
        if (!root) throw new Error('no page body yet');
        const hidden = [...root.querySelectorAll<HTMLElement>(chrome)].map((el) => {
          const was = el.style.display;
          el.style.display = 'none';
          return () => (el.style.display = was);
        });
        const main = (root as HTMLElement).innerText ?? '';
        const inChrome = (el: Element) => !!el.parentElement?.closest(chrome);
        const images = [...root.querySelectorAll('img')]
          .filter((img) => !inChrome(img))
          .map((img) => img.currentSrc || img.src)
          .filter(Boolean);
        // Links from the same parts as the text: a site's menus aren't posts (A8-11).
        const links = [...root.querySelectorAll('a[href]')]
          .filter((a) => !a.closest(chrome))
          .map((a) => ({
            href: (a as HTMLAnchorElement).href,
            text: (a as HTMLElement).innerText.trim(),
          }));
        hidden.forEach((restore) => restore());
        return { title: document.title, main, images, body: document.body?.innerText ?? '', links };
      }, CHROME_SELECTOR);
    // Scroll down the page once (as far as the screenshot reaches) and back, so images and text
    // that load only when scrolled into view are there for the text and the screenshot.
    const scrollThrough = async () => {
      await page.evaluate(
        async ({ max, step }) => {
          const end = Math.min(document.documentElement.scrollHeight, max);
          for (let y = 0; y < end; y += step) {
            window.scrollTo(0, y);
            await new Promise((ok) => setTimeout(ok, 100));
          }
          window.scrollTo(0, 0);
        },
        { max: SCREENSHOT_MAX_PX, step: VIEWPORT.height },
      );
      await page.waitForLoadState('networkidle', { timeout: opts.settleMs }).catch(() => {});
    };
    const scrollAndRead = async () => {
      await scrollThrough();
      return read();
    };
    const got = await scrollAndRead().catch(async () => {
      await page.waitForLoadState('load', { timeout: opts.timeoutMs });
      await page.waitForLoadState('networkidle', { timeout: opts.settleMs }).catch(() => {});
      return scrollAndRead();
    });
    const main = tidy(got.main);
    // A page that puts everything in its header or menus: fall back to all of its text.
    const text = main.length >= MIN_TEXT_CHARS ? main : tidy(got.body);
    const found = { title: got.title, text, links: got.links, images: got.images };
    const suspect = suspectPage(got.title, text);
    if (suspect)
      return {
        ...base,
        ...http,
        ...found,
        status: suspect.status,
        detail: `HTTP ${httpStatus}, page says 「${suspect.phrase}」`,
      };
    if (text.length < MIN_TEXT_CHARS)
      return {
        ...base,
        ...http,
        ...found,
        status: 'empty',
        detail: `HTTP ${httpStatus}, ${text.length} characters`,
      };

    let screenshot: Buffer | undefined;
    if (r.screenshot) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      screenshot = await page.screenshot({
        fullPage: true,
        clip: { x: 0, y: 0, width: VIEWPORT.width, height: Math.min(height, SCREENSHOT_MAX_PX) },
      });
    }
    const moved = finalUrl !== undefined && !samePage(r.url, finalUrl);
    return {
      ...base,
      ...http,
      ...found,
      screenshot,
      status: moved ? 'redirect' : 'ok',
      detail: moved ? `HTTP ${httpStatus}, ended at ${finalUrl}` : http.detail,
    };
  } catch (e) {
    return { ...base, status: 'error', detail: String((e as Error).message).split('\n')[0] };
  } finally {
    await page.close();
  }
}
