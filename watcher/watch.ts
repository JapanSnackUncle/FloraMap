// The watcher (CLAUDE.md, "Status pipeline"). Only stage 1 exists so far:
//
//   npm run watch -- --dry-run                    sources due today, and why
//   npm run watch -- --dry-run --date 2027-01-15  the same for another day
//
// A dry run reads watcher/state.json (if any) and writes nothing.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../scripts/build-data.ts';
import { todayJst } from '../src/lib/dates.ts';
import { EMPTY_STATE, scheduleChecks, type WatcherState } from './schedule-checks.ts';

const STATE_FILE = join(dirname(fileURLToPath(import.meta.url)), 'state.json');

const args = process.argv.slice(2);
const dateArg = args.includes('--date') ? args[args.indexOf('--date') + 1] : undefined;
if (!args.includes('--dry-run')) {
  console.error('Only --dry-run exists so far (plan.md A8-8). Fetching comes in A8-9.');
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
console.log(
  `${today}: ${due.length} of ${docs.sources.length} sources due` +
    (existsSync(STATE_FILE) ? '' : ' (no state.json yet: every weekly source counts as due)') +
    '\n',
);
for (const d of due) {
  console.log(
    `${d.source.id}${d.source.index ? ' [index]' : ''}${d.source.fetch ? ` [${d.source.fetch}]` : ''}`,
  );
  for (const r of d.reasons) console.log(`  - ${r.text}`);
}
