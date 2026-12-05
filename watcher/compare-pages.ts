// Stage 3 of the watcher: which fetched pages changed since the last run (plan.md A8-10). Pure:
// takes the fetched pages and the state, returns each page's outcome and the next state.
//
// Per page, in order:
//   failed     the fetch didn't give a readable page (not-found, blocked, empty, error): the
//              stored hashes are kept, so the next good fetch compares with the last good one
//   changed    first time seen, or the main text's hash or the main images' hash differs
//              (a swapped banner with the same text counts: 日立さくらまつり's dates)
//   unchanged  both hashes match. Never read by the LLM.
// A changed page goes on to the LLM, except an index source's page, which is never read itself:
// its links are (follow-index.ts). Every fetched source's `last_checked` becomes today, whatever
// the outcome (the weekly cadence counts from the last attempt).

import { createHash } from 'node:crypto';
import type { FetchedPage, FetchStatus } from './fetch-pages.ts';
import type { PageHashes, WatcherState } from './state.ts';

export type Outcome = 'changed' | 'unchanged' | 'failed';

export interface PageCheck {
  /** The source ID. */
  id: string;
  /** A page followed from an index source (a post, or its last page with findings). */
  page?: string;
  outcome: Outcome;
  status: FetchStatus;
  detail?: string;
  /** What follow-index did with an index page's links, or why a followed page was read. */
  note?: string;
  /** First time this page was fetched successfully. */
  firstSeen: boolean;
  /** What changed: text, images, or both (changed only). */
  what?: ('text' | 'images')[];
  /** Goes on to the LLM. */
  read: boolean;
}

export const READABLE: FetchStatus[] = ['ok', 'redirect'];

export const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

/**
 * What the change check compares, not what's read: lines that are only a number are left out
 * (page-view counters: 常陸太田's news list went 196232 -> 196233 between two fetches; a real
 * status line has words or units around its numbers), and images are compared as a set, so a
 * carousel showing its banners in a different order isn't a change but a new banner is.
 */
export function fingerprint(p: Pick<FetchedPage, 'text' | 'images'>) {
  const text = (p.text ?? '')
    .split('\n')
    .filter((line) => !/^[\d,]+$/.test(line.trim()))
    .join('\n');
  return {
    text_hash: hash(text),
    image_hash: hash([...new Set(p.images ?? [])].sort().join('\n')),
  };
}

/** A readable page against its stored hashes: what changed, and the hashes to store now. */
export function compareHashes(
  before: PageHashes,
  p: Pick<FetchedPage, 'text' | 'images'>,
): { after: Required<PageHashes>; firstSeen: boolean; what: ('text' | 'images')[] } {
  const after = fingerprint(p);
  const firstSeen = before.text_hash === undefined;
  const what = (
    [
      ['text', before.text_hash !== after.text_hash],
      ['images', before.image_hash !== after.image_hash],
    ] as const
  )
    .filter(([, differs]) => differs)
    .map(([w]) => w);
  return { after, firstSeen, what: firstSeen ? [] : [...what] };
}

/** What's wrong with a fetch, for the page-broken flag; undefined for a clean ok. */
export function troubleOf(
  p: Pick<FetchedPage, 'url' | 'status' | 'detail' | 'certificateError'>,
): string | undefined {
  if (p.status === 'ok' && !p.certificateError) return undefined;
  return `${p.status}${p.detail ? ` (${p.detail})` : ''}: ${p.url}`;
}

/** @param indexIds index sources: their own page is compared but never read. */
export function comparePages(
  pages: FetchedPage[],
  state: WatcherState,
  today: string,
  indexIds: Set<string> = new Set(),
): { checks: PageCheck[]; state: WatcherState } {
  const sources = { ...state.sources };
  const checks = pages.map((p): PageCheck => {
    const before = sources[p.id] ?? {};
    const after = { ...before, last_checked: today, last_status: p.status };
    delete after.trouble;
    const trouble = troubleOf(p);
    if (trouble) after.trouble = { since: before.trouble?.since ?? today, what: trouble };
    sources[p.id] = after;
    const base = { id: p.id, status: p.status, detail: p.detail };
    if (!READABLE.includes(p.status))
      return { ...base, outcome: 'failed', firstSeen: false, read: false };

    const cmp = compareHashes(before, p);
    Object.assign(after, cmp.after);
    if (cmp.firstSeen || cmp.what.length)
      return {
        ...base,
        outcome: 'changed',
        firstSeen: cmp.firstSeen,
        what: cmp.firstSeen ? undefined : cmp.what,
        read: !indexIds.has(p.id),
      };
    return { ...base, outcome: 'unchanged', firstSeen: false, read: false };
  });
  return { checks, state: { ...state, sources } };
}
