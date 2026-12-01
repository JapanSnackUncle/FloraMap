// watcher/state.json: what the watcher remembers between runs (plan.md A8-10). Hashes only,
// never page copies (A1). Committed to the watcher branch with each run, so R can read it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export interface SourceState {
  /** The last day the source was fetched (any outcome): the weekly cadence counts from it. */
  last_checked?: string;
  /** Hash of the main text at the last successful fetch. */
  text_hash?: string;
  /** Hash of the main content's image URLs at the last successful fetch. */
  image_hash?: string;
  /** The last fetch's status (ok, not-found, blocked…). */
  last_status?: string;
}

export interface WatcherState {
  sources: Record<string, SourceState>;
  /** Start-of-season checks done, as "<planting id> <season start>". */
  start_checks_done: string[];
  /** Index sources (A8-11): post URLs already read, per source. */
  posts_seen: Record<string, string[]>;
}

export const EMPTY_STATE: WatcherState = { sources: {}, start_checks_done: [], posts_seen: {} };

export function loadState(file: string): WatcherState {
  if (!existsSync(file)) return EMPTY_STATE;
  return { ...EMPTY_STATE, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<WatcherState>) };
}

/** Sorted keys and one source per line, so git diffs of the state stay readable. */
export function saveState(file: string, state: WatcherState): void {
  const sources = Object.fromEntries(
    Object.entries(state.sources).sort(([a], [b]) => a.localeCompare(b)),
  );
  const out = { ...state, sources, start_checks_done: [...state.start_checks_done].sort() };
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
}
