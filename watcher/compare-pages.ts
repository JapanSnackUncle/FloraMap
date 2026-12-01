// Stage 3 of the watcher: which fetched pages changed since the last run (plan.md A8-10). Pure:
// takes the fetched pages and the state, returns each page's outcome and the next state.
//
// Per page, in order:
//   failed     the fetch didn't give a readable page (not-found, blocked, empty, error): the
//              stored hashes are kept, so the next good fetch compares with the last good one
//   changed    first time seen, or the main text's hash or the main images' hash differs
//              (a swapped banner with the same text counts: 日立さくらまつり's dates)
//   unchanged  both hashes match. Not read by the LLM, except at a start-of-season check.
// Every fetched source's `last_checked` becomes today, whatever the outcome (the weekly cadence
// counts from the last attempt). A start-of-season check is recorded as done once its source was
// fetched successfully, so a failed fetch tries again next run.

import { createHash } from 'node:crypto';
import type { FetchedPage, FetchStatus } from './fetch-pages.ts';
import type { WatcherState } from './state.ts';

export type Outcome = 'changed' | 'unchanged' | 'failed';

export interface PageCheck {
  id: string;
  outcome: Outcome;
  status: FetchStatus;
  detail?: string;
  /** First time this source was fetched successfully. */
  firstSeen: boolean;
  /** What changed: text, images, or both (changed only). */
  what?: ('text' | 'images')[];
  /** Goes on to the LLM: changed, or a start-of-season check (read even if unchanged). */
  read: boolean;
}

const READABLE: FetchStatus[] = ['ok', 'redirect'];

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

/**
 * @param startOfSeason per source ID, the start-of-season checks this run is for, as
 *   "<planting id> <season start>" (state.start_checks_done keys)
 */
export function comparePages(
  pages: FetchedPage[],
  state: WatcherState,
  today: string,
  startOfSeason: Map<string, string[]> = new Map(),
): { checks: PageCheck[]; state: WatcherState } {
  const sources = { ...state.sources };
  const startDone = new Set(state.start_checks_done);
  const checks = pages.map((p): PageCheck => {
    const before = sources[p.id] ?? {};
    const after = { ...before, last_checked: today, last_status: p.status };
    sources[p.id] = after;
    const base = { id: p.id, status: p.status, detail: p.detail };
    if (!READABLE.includes(p.status))
      return { ...base, outcome: 'failed', firstSeen: false, read: false };

    Object.assign(after, fingerprint(p));
    const firstSeen = before.text_hash === undefined;
    const what = (
      [
        ['text', before.text_hash !== after.text_hash],
        ['images', before.image_hash !== after.image_hash],
      ] as const
    )
      .filter(([, differs]) => differs)
      .map(([w]) => w);
    const starts = startOfSeason.get(p.id) ?? [];
    starts.forEach((k) => startDone.add(k));
    if (firstSeen || what.length)
      return {
        ...base,
        outcome: 'changed',
        firstSeen,
        what: firstSeen ? undefined : [...what],
        read: true,
      };
    return { ...base, outcome: 'unchanged', firstSeen: false, read: starts.length > 0 };
  });
  return { checks, state: { ...state, sources, start_checks_done: [...startDone] } };
}
