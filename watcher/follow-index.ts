// Index sources (CLAUDE.md, "Index sources"; plan.md A8-11): the source's URL lists the pages that
// carry the status. Its own page is never read by the LLM; this module decides which of its links
// are fetched and read, and keeps their state. Pure: the fetching happens in watch.ts.
//
// Per index page fetched successfully:
//   1. The candidate links (postLinks): its main content's links on the same site (host,
//      ignoring www.), in page order, without #fragments, files (PDF, images…), mailto/tel, or
//      pages at the index's own path (paging and sorting: 弘道館's ?page=2).
//   2. First run (no state for the source yet): every candidate is marked seen, none is read. The
//      links already there were posted while the source wasn't being checked.
//   3. Later runs: candidates not yet seen are new. The first MAX_NEW_LINKS are fetched; any more
//      are marked seen unread and flagged (a redesign, or a long gap).
//   4. The last page with findings (state, set by the LLM stages) is fetched too, and read if
//      its hashes changed: a season page updated in place.
// After fetching (applyFollow): a new post that loaded is seen and read. One that failed is tried
// again on later runs while it's still on the index; after MAX_POST_FAILURES failed runs it's
// marked seen and flagged. The last page with findings is read when its hashes changed (or it
// has none stored); if it fails, it's only logged: the next post with findings replaces it.

import { compareHashes, READABLE, type PageCheck } from './compare-pages.ts';
import type { FetchedPage, PageRequest } from './fetch-pages.ts';
import type { IndexState } from './state.ts';

/** New links read per index source per run; any more are skipped and flagged. */
export const MAX_NEW_LINKS = 10;
/** Runs a new post may fail to load before it's given up on and flagged. */
export const MAX_POST_FAILURES = 3;
/** Links to files, not pages: never followed. */
const FILE_LINK = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|csv|mp3|mp4)$/i;

import type { Flag } from './flags.ts';
export type { Flag } from './flags.ts';

export interface IndexPlan {
  sourceId: string;
  firstRun: boolean;
  /** Candidate links on the page, in page order (what the first run marks seen). */
  candidates: string[];
  /** New links fetched this run (at most MAX_NEW_LINKS). */
  fetch: string[];
  /** New links over the cap: marked seen, not read. */
  skipped: string[];
  /** The last page with findings, fetched to see whether it changed. */
  recheck?: string;
}

const host = (u: URL) => u.host.replace(/^www\./, '');
const path = (u: URL) => u.pathname.replace(/\/+$/, '') || '/';

/** The index page's candidate links, in page order, each once. */
export function postLinks(index: Pick<FetchedPage, 'url' | 'finalUrl' | 'links'>): string[] {
  const base = new URL(index.finalUrl ?? index.url);
  const out = new Set<string>();
  for (const { href } of index.links ?? []) {
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    if (host(u) !== host(base) || path(u) === path(base) || FILE_LINK.test(u.pathname)) continue;
    u.hash = '';
    out.add(u.href);
  }
  return [...out];
}

/** What to fetch from an index page that loaded. */
export function planIndex(
  sourceId: string,
  index: Pick<FetchedPage, 'url' | 'finalUrl' | 'links'>,
  st: IndexState | undefined,
): IndexPlan {
  const candidates = postLinks(index);
  if (!st) return { sourceId, firstRun: true, candidates, fetch: [], skipped: [] };
  const seen = new Set(st.seen);
  const fresh = candidates.filter((l) => !seen.has(l));
  const fetch = fresh.slice(0, MAX_NEW_LINKS);
  const recheck = st.last_findings?.url;
  return {
    sourceId,
    firstRun: false,
    candidates,
    fetch,
    skipped: fresh.slice(MAX_NEW_LINKS),
    recheck: recheck && !fetch.includes(recheck) ? recheck : undefined,
  };
}

/** The pages to fetch for a plan: with screenshots, since they go on to the LLM. */
export function followRequests(plan: IndexPlan): PageRequest[] {
  return [...plan.fetch, ...(plan.recheck ? [plan.recheck] : [])].map((url) => ({
    id: plan.sourceId,
    url,
    screenshot: true,
  }));
}

/**
 * The plan's pages, fetched: their log lines, the source's next index state and any flags.
 * Also returns a note for the index page's own log line.
 */
export function applyFollow(
  plan: IndexPlan,
  fetched: FetchedPage[],
  st: IndexState | undefined,
): { checks: PageCheck[]; state: IndexState; flags: Flag[]; note: string } {
  const id = plan.sourceId;
  if (plan.firstRun) {
    const n = plan.candidates.length;
    return {
      checks: [],
      state: { seen: plan.candidates },
      flags: [],
      note: `first run: ${n} link${n === 1 ? '' : 's'} marked seen, none read`,
    };
  }
  const seen = [...st!.seen];
  const failures = { ...st!.failures };
  let lastFindings = st!.last_findings;
  const flags: Flag[] = [];
  const checks: PageCheck[] = [];
  const byUrl = new Map(fetched.map((p) => [p.url, p]));

  for (const url of plan.fetch) {
    const p = byUrl.get(url)!;
    const base = { id, page: url, status: p.status, detail: p.detail, firstSeen: true };
    if (READABLE.includes(p.status)) {
      seen.push(url);
      delete failures[url];
      checks.push({ ...base, outcome: 'changed', note: 'new post', read: true });
      continue;
    }
    const n = (failures[url] ?? 0) + 1;
    if (n >= MAX_POST_FAILURES) {
      seen.push(url);
      delete failures[url];
      flags.push({
        kind: 'page-broken',
        source_id: id,
        text: `a new post couldn't be read in ${n} runs (${p.status}${p.detail ? `: ${p.detail}` : ''}), given up: ${url}`,
      });
    } else failures[url] = n;
    checks.push({
      ...base,
      firstSeen: false,
      outcome: 'failed',
      note: `new post, failed run ${n} of ${MAX_POST_FAILURES}`,
      read: false,
    });
  }

  seen.push(...plan.skipped);
  if (plan.skipped.length)
    flags.push({
      kind: 'page-broken',
      source_id: id,
      text: `${plan.fetch.length + plan.skipped.length} new links in one run: read ${plan.fetch.length}, skipped ${plan.skipped.length} (a site redesign?)`,
    });

  if (plan.recheck) {
    const p = byUrl.get(plan.recheck)!;
    const base = { id, page: plan.recheck, status: p.status, detail: p.detail, firstSeen: false };
    if (READABLE.includes(p.status)) {
      const cmp = compareHashes(lastFindings!, p);
      lastFindings = { url: plan.recheck, ...cmp.after };
      // No stored hashes (set without them): can't tell, so read it.
      const changed = cmp.firstSeen || cmp.what.length > 0;
      checks.push({
        ...base,
        outcome: changed ? 'changed' : 'unchanged',
        what: changed ? cmp.what : undefined,
        note: 'last page with findings',
        read: changed,
      });
    } else {
      checks.push({ ...base, outcome: 'failed', note: 'last page with findings', read: false });
    }
  }

  const parts = [
    `${plan.fetch.length} new link${plan.fetch.length === 1 ? '' : 's'}`,
    plan.skipped.length ? `${plan.skipped.length} skipped` : '',
  ].filter(Boolean);
  // A failing post that has left the index page won't be tried again: forget its count.
  for (const url of Object.keys(failures)) if (!plan.candidates.includes(url)) delete failures[url];
  const state: IndexState = { seen };
  if (Object.keys(failures).length) state.failures = failures;
  if (lastFindings) state.last_findings = lastFindings;
  return { checks, state, flags, note: parts.join(', ') };
}
