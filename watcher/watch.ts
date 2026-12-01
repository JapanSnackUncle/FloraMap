// The watcher (CLAUDE.md, "Status pipeline"). Stages 1 and 2 exist so far:
//
//   npm run watch -- --dry-run                    sources due today, and why
//   npm run watch -- --dry-run --date 2027-01-15  the same for another day
//   npm run watch -- --fetch                      fetch the sources due today
//   npm run watch -- --fetch --all                fetch every source, due or not
//   npm run watch -- --fetch --only kodokan-ume-status   one source
//
// Neither touches watcher/state.json (it's only read). --fetch saves each page's text and
// screenshot in watcher/out/<date>/ (git-ignored) for R to look at; the real run will keep them
// in memory only.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../scripts/build-data.ts';
import { todayJst } from '../src/lib/dates.ts';
import { fetchPages, type FetchedPage } from './fetch-pages.ts';
import { EMPTY_STATE, scheduleChecks, type WatcherState } from './schedule-checks.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = join(HERE, 'state.json');

const args = process.argv.slice(2);
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dateArg = arg('--date');
const only = arg('--only');
const mode = args.includes('--fetch') ? 'fetch' : args.includes('--dry-run') ? 'dry-run' : null;
if (!mode) {
  console.error('Use --dry-run or --fetch (see the top of watcher/watch.ts).');
  process.exit(1);
}
if (dateArg !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
  console.error(`--date must be YYYY-MM-DD, got "${dateArg}"`);
  process.exit(1);
}
const today = dateArg ?? todayJst();

const { docs, errors } = buildData();
if (!docs) {
  console.error(`Data check failed (${errors.length}); fix it first:\n`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
const state: WatcherState = existsSync(STATE_FILE)
  ? { ...EMPTY_STATE, ...JSON.parse(readFileSync(STATE_FILE, 'utf8')) }
  : EMPTY_STATE;

const due = scheduleChecks(docs, state, today);

if (mode === 'dry-run') {
  console.log(
    `${today}: ${due.length} of ${docs.sources.length} sources due` +
      (existsSync(STATE_FILE) ? '' : ' (no state.json yet: every weekly source counts as due)') +
      '\n',
  );
  for (const d of due) {
    const tags = `${d.source.index ? ' [index]' : ''}${d.source.fetch ? ` [${d.source.fetch}]` : ''}`;
    console.log(`${d.source.id}${tags}`);
    for (const r of d.reasons) console.log(`  - ${r.text}`);
  }
} else {
  const sources = only
    ? docs.sources.filter((s) => s.id === only)
    : args.includes('--all')
      ? docs.sources
      : due.map((d) => d.source);
  if (only && !sources.length) {
    console.error(`No source "${only}" in sources.yaml`);
    process.exit(1);
  }
  console.log(`Fetching ${sources.length} source${sources.length === 1 ? '' : 's'}…\n`);
  const pages = await fetchPages(
    // Index list pages need no screenshot: only the posts read from them do (A8-11).
    sources.map((s) => ({ id: s.id, url: s.url, screenshot: !s.index })),
  );
  const outDir = join(HERE, 'out', today);
  mkdirSync(outDir, { recursive: true });
  for (const p of pages) save(outDir, p);
  const width = Math.max(...pages.map((p) => p.id.length));
  for (const p of pages) {
    const size = p.text ? `${p.text.length} chars` : '';
    console.log(`${p.id.padEnd(width)}  ${p.status.padEnd(9)}  ${p.detail ?? ''}  ${size}`);
  }
  const counts = Object.entries(
    pages.reduce<Record<string, number>>(
      (n, p) => ({ ...n, [p.status]: (n[p.status] ?? 0) + 1 }),
      {},
    ),
  );
  console.log(
    `\n${counts.map(([s, n]) => `${n} ${s}`).join(', ')}. Pages and screenshots: ${outDir}`,
  );
}

function save(dir: string, p: FetchedPage) {
  const head = [p.url, p.finalUrl && `-> ${p.finalUrl}`, `${p.status}: ${p.detail ?? ''}`, p.title]
    .filter(Boolean)
    .join('\n');
  writeFileSync(join(dir, `${p.id}.txt`), `${head}\n\n${p.text ?? ''}\n`);
  if (p.screenshot) writeFileSync(join(dir, `${p.id}.png`), p.screenshot);
}
