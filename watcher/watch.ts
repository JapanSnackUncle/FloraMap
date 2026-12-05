// The watcher (CLAUDE.md, "Status pipeline"). Every stage but the pull request itself (step 15)
// exists: index sources' links followed (follow-index.ts), changed pages read by the LLM
// (read-stage.ts), proposals written into data/ and the digest (digest.ts):
//
//   npm run watch -- --dry-run                    sources due today, and why
//   npm run watch -- --dry-run --date 2027-01-15  the same for another day
//   npm run watch -- --fetch                      fetch the sources due today
//   npm run watch -- --fetch --all                fetch every source, due or not
//   npm run watch -- --fetch --only kodokan-status   one source
//   npm run watch -- --read mito-ume-matsuri-status        fetch one source now and read it with the LLM
//   npm run watch -- --read kodokan-status --url https://kodokan-ibaraki.jp/news/detail?id=2269
//   npm run watch -- --run                        schedule, fetch, compare, read, propose; write
//                                                 state, log and the digest
//
// --read writes no state or log: it prints the findings, and saves the page and the raw LLM answer
// in watcher/out/<date>/ like a local --run (<name>.txt, .png, .llm.json). On an index source it
// reads what the next run would (new links, the last page with findings), or the --url page.
// The LLM needs GEMINI_API_KEY (.env locally, a secret in Actions); without it --run reads
// nothing, and the pages it would have read are retried next run.
// --dry-run and --fetch only read the state. --fetch saves each page's text and screenshot in
// watcher/out/<date>/ (git-ignored) for R to look at, pages followed from an index source as
// <source id>+1, +2…, and lists what each index source would do with its links; the real run
// keeps pages in memory only.
// --run writes its state, log and digest record to watcher/out/ (git-ignored) so local tries don't
// touch the real ones; --run --live writes watcher/state.json, log.csv and digest.json (the GitHub
// Actions run). Both write the digest to watcher/out/<date>/digest.md (digest.ts). The digest
// covers everything since the last merge: locally, delete watcher/out/digest.json to start again.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData, DATA_DIR } from '../scripts/build-data.ts';
import { todayJst } from '../src/lib/dates.ts';
import { comparePages, READABLE, type PageCheck } from './compare-pages.ts';
import { fetchPages, HOST_GAP_MS, type FetchedPage } from './fetch-pages.ts';
import {
  applyFollow,
  followRequests,
  planIndex,
  type Flag,
  type IndexPlan,
} from './follow-index.ts';
import { geminiProvider } from './llm/gemini.ts';
import { appendLog, logLines, runStamp } from './log.ts';
import {
  describeFinding,
  rawRecord,
  readPage,
  subjectsFor,
  type LlmProvider,
  type PageReading,
} from './read-pages-llm.ts';
import { assessPlantings } from './assess-plantings.ts';
import {
  addToRecord,
  loadRecord,
  ongoingFlags,
  pruneRecord,
  renderDigest,
  saveRecord,
  updateFaults,
  wasForEdition,
  wasForRow,
} from './digest.ts';
import { festivalTextFlags } from './festival-text.ts';
import { describeDraft, makeDrafts } from './make-drafts.ts';
import { readChanged, settleReads } from './read-stage.ts';
import { readRows, validateDrafts, type Proposal } from './validate-drafts.ts';
import { appendRows, writeEdition } from './write-proposals.ts';
import { scheduleChecks } from './schedule-checks.ts';
import { loadState, saveState } from './state.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
const ENV_FILE = join(HERE, '..', '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const args = process.argv.slice(2);
const arg = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const dateArg = arg('--date');
const only = arg('--only');
const live = args.includes('--live');
const readId = arg('--read');
const urlArg = arg('--url');
const mode = args.includes('--run')
  ? 'run'
  : args.includes('--read')
    ? 'read'
    : args.includes('--fetch')
      ? 'fetch'
      : args.includes('--dry-run')
        ? 'dry-run'
        : null;
if (!mode) {
  console.error('Use --dry-run, --fetch, --read or --run (see the top of watcher/watch.ts).');
  process.exit(1);
}
if (mode === 'read' && !readId) {
  console.error('Use --read <source-id> [--url <page>]');
  process.exit(1);
}
if (dateArg !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
  console.error(`--date must be YYYY-MM-DD, got "${dateArg}"`);
  process.exit(1);
}
const today = dateArg ?? todayJst();
// A local --run keeps its own state next to its output; only --live uses the real one.
// --read looks at the same state a local --run would use, read only.
const stateFile =
  (mode === 'run' || mode === 'read') && !live ? join(OUT, 'state.json') : join(HERE, 'state.json');
const logFile = live ? join(HERE, 'log.csv') : join(OUT, 'log.csv');
const recordFile = live ? join(HERE, 'digest.json') : join(OUT, 'digest.json');

const { docs, data, errors } = buildData();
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
  // The no-status flags a run would show today (assess-plantings.ts): data/ and the date only.
  const noStatus = assessPlantings(docs, data!, today);
  console.log(`\nNo status (${noStatus.length}):`);
  for (const f of noStatus) console.log(`  ${f.subject}: ${f.text} (since ${f.since})`);
} else if (mode === 'read') {
  await readOne(readId!, urlArg);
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
  console.log(`${runAt}: fetching ${sources.length} source${sources.length === 1 ? '' : 's'}…
`);
  // The index page itself is never read, so it needs no screenshot: only the posts do.
  const pages = await fetchPages(
    sources.map((s) => ({ id: s.id, url: s.url, screenshot: !s.index })),
  );
  const indexIds = new Set(sources.filter((s) => s.index).map((s) => s.id));

  // Index sources: which links to follow (follow-index.ts), then fetch them in a second pass.
  const plans = pages
    .filter((p) => indexIds.has(p.id) && READABLE.includes(p.status))
    .map((p) => planIndex(p.id, p, state.index[p.id]));
  const requests = plans.flatMap(followRequests);
  if (requests.length) await new Promise((ok) => setTimeout(ok, HOST_GAP_MS)); // after the index pages
  const followed = requests.length ? await fetchPages(requests) : [];

  mkdirSync(join(OUT, today), { recursive: true });
  // Each page's file name in watcher/out/<date>/ (its text, screenshot and raw LLM answer).
  const names = new Map<FetchedPage, string>();
  for (const p of pages) names.set(p, p.id);
  followed.forEach((p, i) => names.set(p, `${p.id}+${i + 1}`));
  for (const [p, name] of names) save(join(OUT, today), p, name);

  if (mode === 'fetch') {
    const width = Math.max(...pages.map((p) => p.id.length));
    for (const p of pages) {
      const size = p.text ? `${p.text.length} chars` : '';
      console.log(`${p.id.padEnd(width)}  ${p.status.padEnd(9)}  ${p.detail ?? ''}  ${size}`);
      const plan = plans.find((x) => x.sourceId === p.id);
      if (plan)
        printPlan(
          plan,
          followed.filter((f) => f.id === p.id),
        );
    }
    console.log(
      `
${countText([...pages, ...followed].map((p) => p.status))}. Pages: ${join(OUT, today)}`,
    );
  } else {
    const compared = comparePages(pages, state, today, indexIds);
    const next = { ...compared.state, index: { ...compared.state.index } };
    const checks: PageCheck[] = [];
    const flags: Flag[] = [];
    for (const c of compared.checks) {
      const plan = plans.find((x) => x.sourceId === c.id);
      if (!plan) {
        checks.push(c);
        continue;
      }
      const r = applyFollow(
        plan,
        followed.filter((f) => f.id === c.id),
        state.index[c.id],
      );
      next.index[c.id] = r.state;
      checks.push({ ...c, note: r.note }, ...r.checks);
      flags.push(...r.flags);
    }
    // Stage 4: read the changed pages (read-stage.ts); a page not read keeps its old state.
    const toRead = checks.filter((c) => c.read).length;
    const provider = toRead ? makeProvider() : null;
    if (toRead) console.log(`Reading ${toRead} page${toRead === 1 ? '' : 's'}…\n`);
    const results = await readChanged(checks, pages, followed, docs, provider, today);
    if (provider)
      for (const r of results)
        saveRaw(join(OUT, today), names.get(r.page)!, provider.name, r.page.url, r.reading);
    const settled = settleReads(results, state, next);
    const logged = checks.map((c) => settled.checks.get(c) ?? c);
    flags.push(...settled.flags);

    // Stages 5–6: findings -> drafts -> proposals, written into data/ (locally too: review with
    // git diff, undo with git restore; see README).
    const drafted = makeDrafts(results, today);
    const checked = validateDrafts(drafted.drafts, DATA_DIR, docs, today);
    flags.push(...drafted.flags, ...checked.flags, ...festivalTextFlags(results, docs));
    // What each proposal replaces, from data/ before it's written (earlier ones in this run count).
    const rowsBefore = readRows(DATA_DIR);
    const withWas = checked.proposals.map(({ draft }) => {
      const was =
        draft.type === 'row' ? wasForRow(draft, rowsBefore, docs) : wasForEdition(draft, docs);
      if (draft.type === 'row') rowsBefore.push(draft.row);
      return { draft, was };
    });
    writeProposals(checked.proposals);
    const proposed = new Map<string, number>();
    for (const p of checked.proposals)
      proposed.set(p.draft.sourceId, (proposed.get(p.draft.sourceId) ?? 0) + 1);

    const finalState = {
      ...settled.state,
      faults: updateFaults(settled.state.faults, flags, results, today),
    };
    saveState(stateFile, finalState);
    const lines = logLines(runAt, logged, proposed);
    appendLog(logFile, lines);
    for (const l of lines) console.log(l);
    for (const r of results)
      for (const f of r.reading.findings)
        console.log(
          `FINDING ${r.check.id}${r.check.page ? ` ${r.check.page}` : ''}: ${describeFinding(f)}`,
        );
    for (const p of checked.proposals)
      console.log(`PROPOSED ${p.draft.sourceId} -> ${p.file}: ${describeDraft(p.draft)}`);
    for (const f of flags) console.log(`FLAG ${f.kind} ${f.source_id}: ${f.text}`);

    // Stage 8's text part: the digest, everything since the last merge (digest.ts).
    const built = buildData();
    const docsNow = built.docs ?? docs;
    // No-status flags on data/ as it is now, the proposals included (a report just proposed
    // counts: if R merges it, the flag is gone).
    const noStatus = assessPlantings(docsNow, built.data ?? data!, today);
    const record = pruneRecord(
      addToRecord(loadRecord(recordFile), today, withWas, flags),
      readRows(DATA_DIR),
      docsNow,
    );
    saveRecord(recordFile, record);
    const sourcesWith = (o: string) =>
      new Set(logged.filter((c) => c.outcome === o).map((c) => c.id));
    const ongoing = [...ongoingFlags(finalState, docsNow), ...noStatus];
    const digest = renderDigest(record, ongoing, docsNow, {
      at: runAt,
      checked: logged.filter((c) => !c.page).length,
      changed: sourcesWith('changed').size,
      failed: sourcesWith('failed').size,
      proposed: checked.proposals.length,
    });
    const digestFile = join(OUT, today, 'digest.md');
    writeFileSync(digestFile, digest);
    const read = results.filter((r) => r.reading.read).length;
    const findings = results.reduce((n, r) => n + r.reading.findings.length, 0);
    console.log(
      `
${countText(logged.map((c) => c.outcome))}; ${read} of ${toRead} read, ${findings} findings; ` +
        `${checked.proposals.length} proposed; ${flags.length} flagged.` +
        `
State: ${stateFile}
Log: ${logFile}
Digest: ${digestFile}` +
        (checked.proposals.length ? '\nProposals written into data/: review with git diff.' : ''),
    );
  }
}

/** --fetch: what an index source's run would do with its links (the state isn't changed). */
function printPlan(plan: IndexPlan, followed: FetchedPage[]) {
  const pad = '    ';
  if (plan.firstRun) {
    console.log(`${pad}first run: would mark ${plan.candidates.length} links seen and read none:`);
    for (const l of plan.candidates) console.log(`${pad}  ${l}`);
    return;
  }
  console.log(
    `${pad}${plan.fetch.length} new link(s) to read` +
      (plan.skipped.length ? `, ${plan.skipped.length} over the cap (skipped)` : '') +
      (plan.recheck ? ', plus the last page with findings' : ''),
  );
  for (const f of followed) console.log(`${pad}  ${f.status.padEnd(9)} ${f.url}`);
}

/** The LLM, or null (with a warning) when there's no API key: pages are then retried next run. */
function makeProvider(): LlmProvider | null {
  try {
    return geminiProvider();
  } catch (e) {
    console.warn(`Not reading pages: ${e instanceof Error ? e.message : e}\n`);
    return null;
  }
}

/** --read: fetch one source's page(s) now and print what the LLM finds. Writes nothing. */
async function readOne(id: string, url: string | undefined) {
  const source = docs!.sources.find((s) => s.id === id);
  if (!source) {
    console.error(`No source "${id}" in sources.yaml`);
    process.exit(1);
  }
  let targets = [{ id, url: url ?? source.url, screenshot: true }];
  if (source.index && !url) {
    // The index page is never read itself: read what the next run would follow from it.
    const [index] = await fetchPages([{ id, url: source.url, screenshot: false }]);
    if (!index || !READABLE.includes(index.status)) {
      console.error(`${id}: index page ${index?.status ?? 'not fetched'} ${index?.detail ?? ''}`);
      process.exit(1);
    }
    const plan = planIndex(id, index, state.index[id]);
    targets = plan.firstRun ? [] : followRequests(plan);
    if (!targets.length) {
      console.log(
        `${id} is an index source with ${plan.firstRun ? 'no state yet' : 'nothing new'} (${stateFile}).` +
          ` Read one of its posts with --url, e.g.:`,
      );
      for (const l of plan.candidates.slice(0, 5)) console.log(`  ${l}`);
      return;
    }
    await new Promise((ok) => setTimeout(ok, HOST_GAP_MS));
  }
  const provider = makeProvider();
  if (!provider) process.exit(1);
  const fetched = await fetchPages(targets);
  const subjects = subjectsFor(source, docs!);
  console.log(
    `${provider.name}, today ${today}; ${id} covers: ${subjects.map((s) => s.id).join(', ')}\n`,
  );
  const dir = join(OUT, today);
  mkdirSync(dir, { recursive: true });
  for (const [i, p] of fetched.entries()) {
    console.log(`${p.url}  ${p.status}${p.detail ? ` (${p.detail})` : ''}`);
    if (!READABLE.includes(p.status)) continue;
    const name = source.index && !url ? `${id}+${i + 1}` : id;
    const r = await readPage({ ...p, hint: source.format }, subjects, provider, today);
    save(dir, p, name);
    saveRaw(dir, name, provider.name, p.url, r);
    if (!r.read) console.log('  not read');
    else if (!r.findings.length) console.log('  no findings');
    if (r.newestUpdateDate) console.log(`  newest update on the page: ${r.newestUpdateDate}`);
    for (const f of r.findings) console.log(`  ${describeFinding(f)}`);
    for (const f of r.flags) console.log(`  FLAG: ${f.text}`);
    // What a run would propose from this page (checked like a run, nothing written).
    const check = {
      id,
      outcome: 'changed',
      status: p.status,
      firstSeen: false,
      read: true,
    } as const;
    const drafted = makeDrafts([{ check, page: p, reading: r }], today);
    const checked = validateDrafts(drafted.drafts, DATA_DIR, docs!, today);
    for (const x of checked.proposals)
      console.log(`  WOULD PROPOSE -> ${x.file}: ${describeDraft(x.draft)}`);
    const textFlags = festivalTextFlags([{ check, page: p, reading: r }], docs!);
    for (const f of [...drafted.flags, ...checked.flags, ...textFlags])
      console.log(`  FLAG: ${f.text}`);
    console.log();
  }
}

/** Stage 8's file part: the proposals into data/ (statuses.csv rows appended, YAML editions). */
function writeProposals(proposals: Proposal[]) {
  appendRows(
    DATA_DIR,
    proposals.flatMap((p) => (p.draft.type === 'row' ? [p.draft.row] : [])),
  );
  for (const p of proposals)
    if (p.draft.type === 'edition') writeEdition(DATA_DIR, p.file, p.draft);
}

function countText(values: string[]): string {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([v, c]) => `${c} ${v}`).join(', ') || 'nothing';
}

/** The LLM's raw answer beside the page's copy: <name>.llm.json (rawRecord). */
function saveRaw(dir: string, name: string, model: string, url: string, r: PageReading) {
  writeFileSync(join(dir, `${name}.llm.json`), rawRecord(model, url, today, r));
}

function save(dir: string, p: FetchedPage, name: string) {
  const head = [p.url, p.finalUrl && `-> ${p.finalUrl}`, `${p.status}: ${p.detail ?? ''}`, p.title]
    .filter(Boolean)
    .join('\n');
  writeFileSync(join(dir, `${name}.txt`), `${head}\n\n${p.text ?? ''}\n`);
  if (p.screenshot) writeFileSync(join(dir, `${name}.png`), p.screenshot);
}
