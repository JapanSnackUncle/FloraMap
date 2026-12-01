// Stage 4 in a run: every page compare-pages and follow-index marked `read` goes to the LLM
// (read-pages-llm.ts), one call at a time. Then settleReads fixes up the state:
//   - A page that wasn't read (the call failed, the answer didn't fit, no API key) gets its old
//     state back, so the next run sees it as changed again and retries: the source's hashes, a
//     new post's "seen" mark, or the last page with findings' hashes. Otherwise a failed read
//     would look "unchanged" from then on and the page would never be read.
//   - On an index source, the first followed page (page order: newest first on news lists) that
//     gave findings becomes the source's last page with findings, re-read whenever it changes.
// Each check's log note says what the read gave.

import type { DataDocs } from '../scripts/build-data.ts';
import { fingerprint, type PageCheck } from './compare-pages.ts';
import type { FetchedPage } from './fetch-pages.ts';
import type { Flag } from './follow-index.ts';
import { readPage, subjectsFor, type LlmProvider, type PageReading } from './read-pages-llm.ts';
import type { WatcherState } from './state.ts';

/** Pause between LLM calls: the free tier limits calls per minute too. */
export const LLM_GAP_MS = 4000;

export interface ReadResult {
  check: PageCheck;
  page: FetchedPage;
  reading: PageReading;
}

/** The fetched page behind a check: a followed page by its URL, else the source's own page. */
export function pageFor(
  c: PageCheck,
  pages: FetchedPage[],
  followed: FetchedPage[],
): FetchedPage | undefined {
  return c.page
    ? followed.find((f) => f.id === c.id && f.url === c.page)
    : pages.find((p) => p.id === c.id);
}

/**
 * Reads every check marked `read`, in order. Without a provider (no API key) nothing is read and
 * each page counts as not read, so the next run retries it.
 */
export async function readChanged(
  checks: PageCheck[],
  pages: FetchedPage[],
  followed: FetchedPage[],
  docs: DataDocs,
  provider: LlmProvider | null,
  today: string,
  gapMs = LLM_GAP_MS,
): Promise<ReadResult[]> {
  const out: ReadResult[] = [];
  for (const check of checks.filter((c) => c.read)) {
    const page = pageFor(check, pages, followed);
    const source = docs.sources.find((s) => s.id === check.id);
    if (!page || !source) continue;
    if (!provider) {
      out.push({ check, page, reading: { read: false, findings: [], flags: [] } });
      continue;
    }
    if (out.length) await new Promise((ok) => setTimeout(ok, gapMs));
    const reading = await readPage(
      { ...page, hint: source.format },
      subjectsFor(source, docs),
      provider,
      today,
    );
    out.push({ check, page, reading });
  }
  return out;
}

/**
 * The state, log notes and flags after the reads (pure).
 * @param before the state at the start of the run, @param next the state after compare and follow
 */
export function settleReads(
  results: ReadResult[],
  before: WatcherState,
  next: WatcherState,
): { state: WatcherState; checks: Map<PageCheck, PageCheck>; flags: Flag[] } {
  const state: WatcherState = { sources: { ...next.sources }, index: { ...next.index } };
  const checks = new Map<PageCheck, PageCheck>();
  const flags: Flag[] = [];
  const lastSet = new Set<string>();

  for (const { check, page, reading } of results) {
    flags.push(...reading.flags);
    const id = check.id;
    if (!reading.read) {
      checks.set(check, {
        ...check,
        read: false,
        note: join(check.note, 'not read, retried next run'),
      });
      if (!check.page) {
        // Keep this run's last_checked and last_status; put the hashes back as they were.
        const src = { ...state.sources[id] };
        delete src.text_hash;
        delete src.image_hash;
        const old = before.sources[id];
        if (old?.text_hash) src.text_hash = old.text_hash;
        if (old?.image_hash) src.image_hash = old.image_hash;
        state.sources[id] = src;
      } else if (state.index[id]) {
        const ix = { ...state.index[id] };
        if (check.page === before.index[id]?.last_findings?.url)
          ix.last_findings = before.index[id]!.last_findings;
        else ix.seen = ix.seen.filter((u) => u !== check.page);
        state.index[id] = ix;
      }
      continue;
    }
    const n = reading.findings.length;
    checks.set(check, {
      ...check,
      note: join(check.note, n ? `${n} finding${n === 1 ? '' : 's'}` : 'no findings'),
    });
    if (check.page && n && !lastSet.has(id) && state.index[id]) {
      lastSet.add(id);
      state.index[id] = {
        ...state.index[id],
        last_findings: { url: check.page, ...fingerprint(page) },
      };
    }
  }
  return { state, checks, flags };
}

const join = (a: string | undefined, b: string) => (a ? `${a}; ${b}` : b);
