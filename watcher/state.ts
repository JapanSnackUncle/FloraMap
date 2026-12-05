// watcher/state.json: what the watcher remembers between runs (plan.md A8-10, A8-11). Hashes and
// URLs only, never page copies (A1). Committed to the watcher branch with each run, so R can read it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** What the change check compares (compare-pages' `fingerprint`). */
export interface PageHashes {
  /** Hash of the main text at the last successful fetch. */
  text_hash?: string;
  /** Hash of the main content's image URLs at the last successful fetch. */
  image_hash?: string;
}

export interface SourceState extends PageHashes {
  /** The last day the source was fetched (any outcome): the weekly cadence counts from it. */
  last_checked?: string;
  /** The last fetch's status (ok, not-found, blocked…). */
  last_status?: string;
  /**
   * While the source's page has trouble (anything but a clean ok: not-found, redirect, blocked,
   * a certificate error…): what, and the first run day of the streak. Gone after a clean fetch.
   * The digest shows it as a page-broken flag for as long as it's here.
   */
  trouble?: { since: string; what: string };
}

/** An index source (CLAUDE.md, "Index sources"). */
export interface IndexState {
  /**
   * Every link already dealt with: read, skipped over the cap, given up on after failing, or
   * on the page at the source's first run. Kept forever, so a link that drops off the page and
   * comes back (a rotating "popular posts" box) isn't new.
   */
  seen: string[];
  /** Posts that failed to load, with the number of runs they've failed (MAX_POST_FAILURES). */
  failures?: Record<string, number>;
  /**
   * The last followed page that gave findings, re-read whenever it changes (a season page
   * updated in place). Set by the LLM stages (A8-12, A8-13).
   */
  last_findings?: { url: string } & PageHashes;
}

/** A watcher fault (LLM call failed, answer in the wrong format) on one page, run after run. */
export interface FaultState {
  /** Runs in a row it has happened on. The digest shows it from FAULT_RUNS on. */
  count: number;
  since: string;
  /** The last run's flag text. */
  text: string;
}

export interface WatcherState {
  sources: Record<string, SourceState>;
  index: Record<string, IndexState>;
  /** Watcher faults by `<source id> <page URL>`, until that page is read. */
  faults?: Record<string, FaultState>;
}

export const EMPTY_STATE: WatcherState = { sources: {}, index: {} };

export function loadState(file: string): WatcherState {
  if (!existsSync(file)) return EMPTY_STATE;
  const got = JSON.parse(readFileSync(file, 'utf8')) as Partial<WatcherState>;
  return { sources: got.sources ?? {}, index: got.index ?? {}, faults: got.faults ?? {} };
}

const sortKeys = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/** Sorted keys and one source per line, so git diffs of the state stay readable. */
export function saveState(file: string, state: WatcherState): void {
  const out = {
    sources: sortKeys(state.sources),
    index: sortKeys(state.index),
    faults: sortKeys(state.faults ?? {}),
  };
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
}
