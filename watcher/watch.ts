// The watcher (CLAUDE.md, "Status pipeline"). Stages 1–3 exist so far:
//
//   npm run watch -- --dry-run                    sources due today, and why
//   npm run watch -- --dry-run --date 2027-01-15  the same for another day
//   npm run watch -- --fetch                      fetch the sources due today
//   npm run watch -- --fetch --all                fetch every source, due or not
//   npm run watch -- --fetch --only kodokan-ume-status   one source
//   npm run watch -- --run                        schedule, fetch, compare; write state and log
//
// --dry-run and --fetch only read the state. --fetch saves each page's text and screenshot in
// watcher/out/<date>/ (git-ignored) for R to look at; the real run keeps them in memory only.
// --run writes its state and log to watcher/out/ (git-ignored) so local tries don't touch the
// real ones; --run --live writes watcher/state.json and watcher/log.csv (the GitHub Actions run).

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../scripts/build-data.ts';
import { todayJst } from '../src/lib/dates.ts';
import { comparePages } from './compare-pages.ts';
import { fetchPages, type FetchedPage } from './fetch-pages.ts';
import { appendLog, logLines, runStamp } from './log.ts';
import { scheduleChecks } from './schedule-checks.ts';
import { loadState, saveState } from './state.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');

const args = process.argv.slice(2);
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dateArg = arg('--date');
const only = arg('--only');
const live = args.includes('--live');
const mode = args.includes('--run')
  ? 'run'
  : args.includes('--fetch')
    ? 'fetch'
    : args.includes('--dry-run')
      ? 'dry-run'
      : null;
if (!mode) {
  console.error('Use --dry-run, --fetch or --run (see the top of watcher/watch.ts).');
  process.exit(1);
}
if (dateArg !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
  console.error(`--date must be YYYY-MM-DD, got "${dateArg}"`);
  process.exit(1);
}
const today = dateArg ?? todayJst();
// A local --run keeps its own state next to its output; only --live uses the real one.
const stateFile = mode === 'run' && !live ? join(OUT, 'state.json') : join(HERE, 'state.json');
const logFile = live ? join(HERE, 'log.csv') : join(OUT, 'log.csv');

const { docs, errors } = buildData();
if (!docs) {
  console.error(`Data check failed (${errors.length}); fix it first:\n`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
const state = loadState(stateFile);
const due = scheduleChecks(docs, state, today);

if (mode === 'dry-run') {
  const noState = Object.keys(state.sources).length === 0;
  console.log(
    `${today}: ${due.length} of ${docs.sources.length} sources due` +
      (noState ? ' (no state yet: every weekly source counts as due)' : '') +
      '\n',
  );
  for (const d of due) {
    const tags = `${d.source.index ? ' [index]' : ''}${d.source.fetch ? ` [${d.source.fetch}]` : ''}`;
    console.log(`${d.source.id}${tags}`);
    for (const r of d.reasons) console.log(`  - ${r.text}`);
  }
} else {
  const sources =
    mode === 'fetch' && only
      ? docs.sources.filter((s) => s.id === only)
      : mode === 'fetch' && args.includes('--all')
        ? docs.sources
        : due.map((d) => d.source);
  if (only && !sources.length) {
    console.error(`No source "${only}" in sources.yaml`);
    process.exit(1);
  }
  const runAt = runStamp();
  console.log(`${runAt}: fetching ${sources.length} source${sources.length === 1 ? '' : 's'}…\n`);
  const pages = await fetchPages(
    // Index list pages need no screenshot: only the posts read from them do (A8-11).
    sources.map((s) => ({ id: s.id, url: s.url, screenshot: !s.index })),
  );
  mkdirSync(join(OUT, today), { recursive: true });
  for (const p of pages) save(join(OUT, today), p);

  if (mode === 'fetch') {
    const width = Math.max(...pages.map((p) => p.id.length));
    for (const p of pages) {
      const size = p.text ? `${p.text.length} chars` : '';
      console.log(`${p.id.padEnd(width)}  ${p.status.padEnd(9)}  ${p.detail ?? ''}  ${size}`);
    }
    console.log(`\n${countText(pages.map((p) => p.status))}. Pages: ${join(OUT, today)}`);
  } else {
    const starts = new Map(due.map((d) => [d.source.id, d.startOfSeason]));
    const { checks, state: next } = comparePages(pages, state, today, starts);
    saveState(stateFile, next);
    const lines = logLines(runAt, checks);
    appendLog(logFile, lines);
    for (const l of lines) console.log(l);
    const read = checks.filter((c) => c.read).length;
    console.log(
      `\n${countText(checks.map((c) => c.outcome))}; ${read} to read.` +
        `\nState: ${stateFile}\nLog: ${logFile}`,
    );
  }
}

function countText(values: string[]): string {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([v, c]) => `${c} ${v}`).join(', ') || 'nothing';
}

function save(dir: string, p: FetchedPage) {
  const head = [p.url, p.finalUrl && `-> ${p.finalUrl}`, `${p.status}: ${p.detail ?? ''}`, p.title]
    .filter(Boolean)
    .join('\n');
  writeFileSync(join(dir, `${p.id}.txt`), `${head}\n\n${p.text ?? ''}\n`);
  if (p.screenshot) writeFileSync(join(dir, `${p.id}.png`), p.screenshot);
}
