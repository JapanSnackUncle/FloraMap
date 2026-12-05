// The LLM eval's test cases (plan A8-12): real pages with the answers R confirmed.
//
// Each case is a folder in watcher/eval/pages/ (git-ignored: other sites' text and photos stay off
// the public repo, R's answers included):
//   case.json  { source_id, url, today, note?, expected: [...] }
//   page.txt   the page's main text, as the watcher reads it
//   page.png   its screenshot (optional)
// `today` is the date the read pretends it is (the page's own season, for an archived copy).
// `expected` lists the findings the page should give, by our IDs; any other subject should give
// none. Only the fields written in an expected item are compared.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { endTime, timesIn } from '../festival-text.ts';
import type { CheckedFinding } from '../read-pages-llm.ts';

export const PAGES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'pages');

const expected = z.strictObject({
  /** planting, festival or illumination ID */
  id: z.string(),
  level: z.number().int().min(0).max(4).optional(),
  date: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  cancelled: z.boolean().optional(),
  /**
   * Festivals: the times in its opening hours (["9:00", "17:00"]), compared as a set, the way
   * festival-text.ts compares them with our data. [] = no opening hours expected.
   */
  opening_times: z.array(z.string()).optional(),
  /**
   * Festivals: each light-up of its flowers, by its dates and end time (festival-text.ts's endTime;
   * no `end` = none expected). Its start isn't judged: it starts when it's dark.
   */
  night_events: z
    .array(
      z.strictObject({
        from: z.string().optional(),
        to: z.string().optional(),
        end: z.string().optional(),
      }),
    )
    .optional(),
  /** true: this finding should come with a flag (image only, conflict, unsure). */
  flagged: z.boolean().optional(),
});

export const evalCase = z.strictObject({
  source_id: z.string(),
  url: z.string(),
  today: z.string(),
  note: z.string().optional(),
  /** Unconfirmed: R hasn't checked `expected` yet; the eval runs it but reports it apart. */
  draft: z.boolean().optional(),
  expected: z.array(expected),
});

export type EvalCase = z.infer<typeof evalCase>;
export type Expected = z.infer<typeof expected>;

export interface LoadedCase {
  name: string;
  data: EvalCase;
  text: string;
  screenshot?: Buffer;
}

export function loadCases(dir = PAGES_DIR): LoadedCase[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'case.json')))
    .map((d) => {
      const folder = join(dir, d.name);
      const png = join(folder, 'page.png');
      return {
        name: d.name,
        data: evalCase.parse(JSON.parse(readFileSync(join(folder, 'case.json'), 'utf8'))),
        text: readFileSync(join(folder, 'page.txt'), 'utf8'),
        screenshot: existsSync(png) ? readFileSync(png) : undefined,
      };
    });
}

/** One expected or unexpected finding, judged. */
export interface Judgement {
  id: string;
  ok: boolean;
  /** What differed, e.g. "level 2, expected 1" or "missing" or "not expected". */
  why?: string;
}

/** Compares the findings with the expected ones (only the fields an expected item gives). */
export function judge(c: EvalCase, findings: CheckedFinding[]): Judgement[] {
  const out: Judgement[] = [];
  for (const e of c.expected) {
    const f = findings.find((x) => x.subjectRef.id === e.id);
    if (!f) {
      out.push({ id: e.id, ok: false, why: 'missing' });
      continue;
    }
    const diffs: string[] = [];
    for (const key of ['level', 'date', 'from', 'to', 'cancelled'] as const)
      if (e[key] !== undefined && f[key] !== e[key])
        diffs.push(`${key} ${f[key] ?? '(none)'}, expected ${e[key]}`);
    if (e.opening_times !== undefined) {
      const got = [...timesIn(f.opening_hours ?? '')].sort().join(', ');
      const want = [...e.opening_times].sort().join(', ');
      if (got !== want) diffs.push(`opening times [${got}], expected [${want}]`);
    }
    if (e.night_events !== undefined) {
      const key = (x: { from?: string; to?: string; end?: string }) =>
        `${x.from ?? '?'}〜${x.to ?? '?'} ends ${x.end ?? '-'}`;
      const got = (f.night_events ?? [])
        // No dates of its own = the festival's (the field asks for them only when they differ).
        .map((n) => key({ from: n.from ?? f.from, to: n.to ?? f.to, end: endTime(n.hours) }))
        .sort()
        .join('; ');
      const want = e.night_events.map(key).sort().join('; ');
      if (got !== want) diffs.push(`night events [${got}], expected [${want}]`);
    }
    if (e.flagged !== undefined && e.flagged !== f.flags.length > 0)
      diffs.push(e.flagged ? 'not flagged, expected a flag' : `flagged (${f.flags.join('; ')})`);
    out.push({ id: e.id, ok: !diffs.length, why: diffs.join('; ') || undefined });
  }
  for (const f of findings)
    if (!c.expected.some((e) => e.id === f.subjectRef.id))
      out.push({ id: f.subjectRef.id, ok: false, why: 'not expected' });
  return out;
}
