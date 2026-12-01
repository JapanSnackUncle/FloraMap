// Runs the LLM eval: reads every case in watcher/eval/pages/ with the model and scores the findings
// against R's answers (cases.ts). Each case is one LLM call, so mind the free tier's daily limit.
//
//   npm run eval                          Gemini, DEFAULT_GEMINI_MODEL (or GEMINI_MODEL)
//   npm run eval -- --model gemini-3.8-flash
//   npm run eval -- --only hitachi-sakura-banner
//
// Prints one line per expected or unexpected finding, then the score. Draft cases (answers not
// yet checked by R) are scored separately. Each case's raw LLM answer is saved in
// watcher/eval/results/<model>/<case>.json (git-ignored), replaced on the next run of that model.
// Needs GEMINI_API_KEY in .env.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildData } from '../../scripts/build-data.ts';
import { geminiProvider } from '../llm/gemini.ts';
import { describeFinding, rawRecord, readPage, subjectsFor } from '../read-pages-llm.ts';
import { judge, loadCases, PAGES_DIR } from './cases.ts';

const RESULTS_DIR = join(dirname(PAGES_DIR), 'results');

/** Pause between calls: the free tier also limits calls per minute. */
const GAP_MS = Number(process.env.EVAL_GAP_MS ?? 5000);

if (existsSync('.env')) process.loadEnvFile('.env');
const args = process.argv.slice(2);
const arg = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const only = arg('--only');

const { docs, errors } = buildData();
if (!docs) {
  console.error(`Data check failed:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
const cases = loadCases().filter((c) => !only || c.name === only);
if (!cases.length) {
  console.error(
    `No cases in ${PAGES_DIR}${only ? ` named ${only}` : ''} (see watcher/eval/cases.ts)`,
  );
  process.exit(1);
}
const provider = geminiProvider(arg('--model'));
// "gemini:gemini-3.5-flash-lite" -> folder "gemini-gemini-3.5-flash-lite" (no ":" on Windows).
const resultsDir = join(RESULTS_DIR, provider.name.replace(/[^\w.-]+/g, '-'));
mkdirSync(resultsDir, { recursive: true });
console.log(`${provider.name}: ${cases.length} case(s)\n`);

const score: Record<'checked' | 'draft', [number, number]> = { checked: [0, 0], draft: [0, 0] };
for (const [n, c] of cases.entries()) {
  if (n) await new Promise((ok) => setTimeout(ok, GAP_MS));
  const source = docs.sources.find((s) => s.id === c.data.source_id);
  if (!source) {
    console.log(`${c.name}: no source ${c.data.source_id} in sources.yaml\n`);
    continue;
  }
  const page = {
    id: source.id,
    url: c.data.url,
    text: c.text,
    screenshot: c.screenshot,
    hint: source.format,
  };
  const started = Date.now();
  const r = await readPage(page, subjectsFor(source, docs), provider, c.data.today);
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  writeFileSync(
    join(resultsDir, `${c.name}.json`),
    rawRecord(provider.name, c.data.url, c.data.today, r),
  );
  console.log(`${c.name}${c.data.draft ? ' (draft)' : ''}  ${secs}s`);
  for (const f of r.flags) console.log(`  flag: ${f.text}`);
  const judged = r.read ? judge(c.data, r.findings) : [];
  for (const j of judged)
    console.log(`  ${j.ok ? 'ok  ' : 'MISS'} ${j.id}${j.why ? `: ${j.why}` : ''}`);
  for (const f of r.findings) console.log(`       ${describeFinding(f)}`);
  const s = c.data.draft ? score.draft : score.checked;
  // An unread page, or a page expected to give nothing that gave nothing, counts as one item.
  const items = judged.length || 1;
  const good = r.read ? judged.filter((j) => j.ok).length + (judged.length ? 0 : 1) : 0;
  s[0] += good;
  s[1] += items;
  console.log();
}
console.log(`Checked cases: ${score.checked[0]}/${score.checked[1]} right`);
if (score.draft[1])
  console.log(`Draft cases:   ${score.draft[0]}/${score.draft[1]} match the draft answers`);
