// The watcher log (plan.md A1, A8-10): watcher/log.csv, one line per source per run, kept across
// seasons and committed to the watcher branch. It's how R (or Claude) can see what happened on a
// given morning: what was fetched, what changed, what failed and what was proposed.
//
// Columns:
//   run_at     the run's start, Japan time, to the minute (2027-01-17T07:02)
//   source_id  sources.yaml ID
//   outcome    changed / unchanged / failed (compare-pages)
//   status     the fetch's status: ok / redirect / not-found / empty / blocked / error
//   detail     HTTP status or error, and what changed (text, images); "first fetch" on a new source
//   read       yes when the page went on to the LLM (changed, or a start-of-season check)
//   proposed   rows and edition changes proposed from it (filled once proposals exist: A8-13)

import { appendFileSync, existsSync } from 'node:fs';
import type { PageCheck } from './compare-pages.ts';

export const LOG_COLUMNS = [
  'run_at',
  'source_id',
  'outcome',
  'status',
  'detail',
  'read',
  'proposed',
];

/** A CSV cell: quoted when it holds a comma, quote or line break. */
const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function logLines(
  runAt: string,
  checks: PageCheck[],
  proposed: Map<string, number> = new Map(),
): string[] {
  return checks.map((c) => {
    const detail = [
      c.detail,
      c.firstSeen ? 'first fetch' : c.what?.length ? `${c.what.join(' and ')} changed` : '',
    ]
      .filter(Boolean)
      .join('; ');
    const n = proposed.get(c.id);
    return [runAt, c.id, c.outcome, c.status, detail, c.read ? 'yes' : '', n ? String(n) : '']
      .map(cell)
      .join(',');
  });
}

/** Append to the log, writing the header first if the file is new. */
export function appendLog(file: string, lines: string[]): void {
  const head = existsSync(file) ? '' : `${LOG_COLUMNS.join(',')}\n`;
  appendFileSync(file, head + lines.map((l) => `${l}\n`).join(''));
}

/** Now in Japan time, to the minute: 2027-01-17T07:02. */
export function runStamp(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 16);
}
