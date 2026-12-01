// Saves a page as an eval case (see cases.ts). Fetches it the way the watcher does (fetch-pages.ts),
// so the case's text and screenshot match what the LLM would get.
//
//   npm run eval:collect -- <case-name> <source-id> <url> [--today YYYY-MM-DD]
//
// The URL may be an archived copy (web.archive.org/web/<stamp>/<url>), for test cases only, never
// for data. Writes case.json with `expected: []` and `draft: true`; fill in the answers, then remove
// `draft` once R has checked them. An existing case.json is kept (only the page is fetched again).

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { todayJst } from '../../src/lib/dates.ts';
import { fetchPages } from '../fetch-pages.ts';
import { PAGES_DIR, type EvalCase } from './cases.ts';

const args = process.argv.slice(2);
const todayAt = args.indexOf('--today');
const today = (todayAt >= 0 ? args.splice(todayAt, 2)[1] : undefined) ?? todayJst();
const [name, sourceId, url] = args;
if (!name || !sourceId || !url) {
  console.error('Use: npm run eval:collect -- <case-name> <source-id> <url> [--today YYYY-MM-DD]');
  process.exit(1);
}

const [page] = (await fetchPages([{ id: sourceId, url, screenshot: true }])) as [
  Awaited<ReturnType<typeof fetchPages>>[number],
];
console.log(
  `${page.status}${page.detail ? `: ${page.detail}` : ''}, ${page.text?.length ?? 0} chars`,
);
if (!page.text) process.exit(1);

const dir = join(PAGES_DIR, name);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'page.txt'), page.text);
if (page.screenshot) writeFileSync(join(dir, 'page.png'), page.screenshot);
const caseFile = join(dir, 'case.json');
if (!existsSync(caseFile)) {
  const c: EvalCase = { source_id: sourceId, url, today, draft: true, expected: [] };
  writeFileSync(caseFile, `${JSON.stringify(c, null, 2)}\n`);
}
console.log(`Saved to ${dir}`);
