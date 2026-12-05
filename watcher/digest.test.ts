import { describe, expect, it } from 'vitest';
import { buildData } from '../scripts/build-data.ts';
import { comparePages } from './compare-pages.ts';
import {
  addToRecord,
  EMPTY_RECORD,
  FAULT_RUNS,
  MAX_DIGEST_CHARS,
  ongoingFlags,
  pruneRecord,
  renderDigest,
  updateFaults,
  wasForEdition,
  wasForRow,
  type DigestRecord,
  type LastRun,
} from './digest.ts';
import type { FetchedPage } from './fetch-pages.ts';
import type { Flag } from './flags.ts';
import type { EditionDraft, RowDraft, RowValues } from './make-drafts.ts';
import { EMPTY_STATE, type WatcherState } from './state.ts';

const docs = buildData().docs!;

const row = (over: Partial<RowValues> = {}): RowDraft => ({
  type: 'row',
  sourceId: 'kodokan-status',
  url: 'https://kodokan-ibaraki.jp/news/detail?id=2300',
  evidence: [{ where: 'text', quote: '107本が開花しています' }],
  row: {
    planting_id: 'kodokan-ume',
    date: '2027-01-30',
    date_basis: 'as_of',
    level: '1',
    kind: 'official',
    source_id: 'kodokan-status',
    raw_text: '107本が開花しています',
    detail: '107本開花（約20%）',
    note: '',
    ...over,
  },
});

const edition = (over: Partial<EditionDraft> = {}): EditionDraft => ({
  type: 'edition',
  feature: 'festival',
  featureId: 'tsukubasan-ume-matsuri',
  key: 'tsukubasan-ume-matsuri-2027',
  from: '2027-02-06',
  to: '2027-03-07',
  dates_announced: true,
  sourceId: 'tsukubasan-bairin-status',
  url: 'https://umematsuri.jp/?p=3600',
  evidence: [
    { where: 'text', quote: '令和9年2月6日(土)〜3月7日(日)' },
    { where: 'image', quote: '2.6 SAT - 3.7 SUN' },
  ],
  textQuotes: ['令和9年2月6日(土)〜3月7日(日)'],
  ...over,
});

const LAST: LastRun = {
  at: '2027-01-30T20:04',
  checked: 12,
  changed: 3,
  failed: 1,
  proposed: 2,
};

const asRows = (...rs: RowValues[]) => rs.map((r) => ({ ...r }) as Record<string, string>);

describe('what a proposal replaces', () => {
  it('a row: no report yet this season', () => {
    expect(wasForRow(row(), [], docs)).toBe('no report yet this season');
  });

  it("a row: the planting's last confirmed row this season, not an estimate or last season's", () => {
    const rows = asRows(
      row({ date: '2026-02-25', level: '2', detail: '' }).row, // last season
      row({ date: '2027-01-20', level: '0', detail: '55本開花（約10%）' }).row,
      row({ date: '2027-01-25', level: '1', kind: 'forecast', date_basis: '' }).row,
    );
    expect(wasForRow(row(), rows, docs)).toBe('開花前 「55本開花（約10%）」 1/20 (official)');
  });

  it("an edition: as data/ holds it, or the last one's dates when there's none yet", () => {
    expect(wasForEdition(edition({ from: '2027-02-07' }), docs)).toBe('2/6〜3/7, announced');
    expect(wasForEdition(edition({ key: 'tsukubasan-ume-matsuri-2028' }), docs)).toBe(
      'no edition yet (last: tsukubasan-ume-matsuri-2027 2/6〜3/7, announced)',
    );
  });

  it('an hours change shows the hours it replaces (ダイゴライト 2026-12-05: same dates)', () => {
    const d = edition({
      feature: 'illumination',
      featureId: 'fukuroda-illumination',
      key: '2026-27',
      from: '2026-11-07',
      to: '2027-01-31',
      hours: [{ from: '2026-11-07', to: '2026-11-30', hours_ja: '午後4時30分〜午後8時' }],
    });
    expect(wasForEdition(d, docs)).toBe(
      '11/7〜1/31, announced<br>11/7〜11/30 16:30〜20:00<br>12/1〜1/31 16:30〜19:00',
    );
  });
});

describe('the record since the last merge', () => {
  const pageFlag: Flag = {
    kind: 'page-broken',
    source_id: 'kodokan-status',
    text: '13 new links in one run: read 10, skipped 3 (a site redesign?)',
  };
  const fault: Flag = {
    kind: 'watcher-fault',
    source_id: 'kodokan-status',
    text: 'LLM call failed: 503',
  };

  it('keeps one-time flags once, leaves watcher faults to the state, and starts its date', () => {
    const r1 = addToRecord(EMPTY_RECORD, '2027-01-29', [{ draft: row(), was: 'x' }], [pageFlag]);
    const r2 = addToRecord(r1, '2027-01-30', [], [pageFlag, fault]);
    expect(r2.since).toBe('2027-01-29');
    expect(r2.proposals).toHaveLength(1);
    expect(r2.flags).toEqual([{ ...pageFlag, run: '2027-01-29' }]);
  });

  it('drops a proposal R edited or deleted on the branch', () => {
    const r: DigestRecord = {
      since: '2027-01-30',
      proposals: [
        { run: '2027-01-30', draft: row(), was: '' },
        { run: '2027-01-30', draft: row({ date: '2027-02-06', level: '2' }), was: '' },
        { run: '2027-01-30', draft: edition(), was: '' },
        { run: '2027-01-30', draft: edition({ to: '2027-03-08' }), was: '' },
      ],
      flags: [],
    };
    // Statuses.csv now: R changed the 2/6 row's level by hand. data/ holds 2/6〜3/7, not 3/8.
    const now = asRows(row().row, row({ date: '2027-02-06', level: '3' }).row);
    const kept = pruneRecord(r, now, docs).proposals.map((p) => p.draft);
    expect(kept).toEqual([row(), edition()]);
  });
});

describe('ongoing flags', () => {
  it('a watcher fault shows from its second run in a row, and goes once the page is read', () => {
    const f: Flag = {
      kind: 'watcher-fault',
      source_id: 'kodokan-status',
      text: 'LLM call failed: 503 (https://kodokan-ibaraki.jp/news/detail?id=2300)',
      page: 'https://kodokan-ibaraki.jp/news/detail?id=2300',
    };
    const read = (ok: boolean) => ({
      check: { id: 'kodokan-status' } as never,
      page: { url: f.page! } as never,
      reading: { read: ok, findings: [], flags: [] },
    });
    const s1 = updateFaults(undefined, [f], [read(false)], '2027-01-29');
    expect(ongoingFlags({ ...EMPTY_STATE, faults: s1 }, docs)).toEqual([]);
    const s2 = updateFaults(s1, [f], [read(false)], '2027-01-30');
    expect(FAULT_RUNS).toBe(2);
    expect(ongoingFlags({ ...EMPTY_STATE, faults: s2 }, docs)).toEqual([
      {
        kind: 'watcher-fault',
        source_id: 'kodokan-status',
        text: `${f.text} [2 runs in a row]`,
        since: '2027-01-29',
      },
    ]);
    expect(updateFaults(s2, [], [], '2027-01-31')).toEqual(s2); // not due: kept
    expect(updateFaults(s2, [], [read(true)], '2027-01-31')).toEqual({});
  });

  it("a page with trouble is flagged from the state, since the streak's first day", () => {
    const page = (over: Partial<FetchedPage>): FetchedPage => ({
      id: 'kodokan-status',
      url: 'https://kodokan-ibaraki.jp/news/',
      status: 'ok',
      text: 'news',
      ...over,
    });
    let state: WatcherState = EMPTY_STATE;
    const run = (p: FetchedPage, day: string) =>
      (state = comparePages([p], state, day, new Set()).state);
    run(page({ status: 'not-found', detail: 'HTTP 404' }), '2027-01-29');
    run(page({ status: 'not-found', detail: 'HTTP 404' }), '2027-01-30');
    expect(ongoingFlags(state, docs)).toEqual([
      {
        kind: 'page-broken',
        source_id: 'kodokan-status',
        text: 'not-found (HTTP 404): https://kodokan-ibaraki.jp/news/',
        since: '2027-01-29',
      },
    ]);
    run(page({ certificateError: true, detail: 'HTTP 200, certificate error' }), '2027-01-31');
    expect(ongoingFlags(state, docs)[0]).toMatchObject({
      text: 'ok (HTTP 200, certificate error): https://kodokan-ibaraki.jp/news/',
      since: '2027-01-29',
    });
    run(page({}), '2027-02-01');
    expect(ongoingFlags(state, docs)).toEqual([]);
  });
});

describe('the digest', () => {
  it('with nothing since the last merge', () => {
    expect(renderDigest(EMPTY_RECORD, [], docs, { ...LAST, proposed: 0 })).toMatchInlineSnapshot(`
      "# Watcher digest

      Nothing proposed or flagged since the last merge.

      ## Proposals (0)

      None.

      ## Flags (0)

      None.

      ---

      Last run: 2027-01-30 20:04 JST: 12 checked, 3 changed, 1 failed, 0 proposed.
      "
    `);
  });

  it('proposals in two tables, flags by kind then place, then the last run', () => {
    const record: DigestRecord = {
      since: '2027-01-29',
      proposals: [
        { run: '2027-01-30', draft: edition(), was: 'no dates yet' },
        {
          run: '2027-01-30',
          draft: row(),
          was: '開花前 「55本開花（約10%）」 1/20 (official)',
        },
      ],
      flags: [
        {
          run: '2027-01-29',
          kind: 'page-broken',
          source_id: 'kodokan-status',
          text: '13 new links in one run: read 10, skipped 3 (a site redesign?)',
        },
        {
          run: '2027-01-30',
          kind: 'check-reading',
          source_id: 'tsukubasan-bairin-status',
          subject: 'tsukubasan-ume-matsuri',
          text: 'tsukubasan-ume-matsuri: from the image only. Not proposed; drafted: tsukubasan-ume-matsuri-2027 2027-02-06〜2027-03-07, announced (https://umematsuri.jp/?p=3600)',
        },
      ],
    };
    const ongoing: Flag[] = [
      {
        kind: 'watcher-fault',
        source_id: 'kodokan-status',
        text: 'LLM call failed: 503 (https://kodokan-ibaraki.jp/news/detail?id=2301) [2 runs in a row]',
        since: '2027-01-29',
      },
    ];
    expect(renderDigest(record, ongoing, docs, LAST)).toMatchInlineSnapshot(`
      "# Watcher digest

      Everything since the last merge (runs from 2027-01-29). Merging publishes the proposals; edit or delete a row on this branch first if it's wrong.

      ## Proposals (2)

      ### Status rows

      | Place | Flora | New | Was | Quote | Page |
      |---|---|---|---|---|---|
      | 弘道館 | 梅 | **咲き始め** 「107本開花（約20%）」 1/30 (as_of) | 開花前 「55本開花（約10%）」 1/20 (official) | text 「107本が開花しています」 | [page](https://kodokan-ibaraki.jp/news/detail?id=2300) |

      ### Festival and illumination dates

      | Event | New | Was | Quote | Page |
      |---|---|---|---|---|
      | 筑波山梅まつり (tsukubasan-ume-matsuri-2027) | **2/6〜3/7**, announced | no dates yet | text 「令和9年2月6日(土)〜3月7日(日)」<br>image 「2.6 SAT - 3.7 SUN」 | [page](https://umematsuri.jp/?p=3600) |

      ## Flags (3)

      ### Check the reading: compare the page with the proposal (1)

      **筑波山梅まつり**

      - tsukubasan-ume-matsuri: from the image only. Not proposed; drafted: tsukubasan-ume-matsuri-2027 2027-02-06〜2027-03-07, announced (https://umematsuri.jp/?p=3600) (flagged 1/30)

      ### Page broken: find the new URL (1)

      **弘道館**

      - 13 new links in one run: read 10, skipped 3 (a site redesign?) (flagged 1/29)

      ### Watcher fault (1)

      **弘道館**

      - LLM call failed: 503 (https://kodokan-ibaraki.jp/news/detail?id=2301) [2 runs in a row] (since 1/29)

      ---

      Last run: 2027-01-30 20:04 JST: 12 checked, 3 changed, 1 failed, 2 proposed.
      "
    `);
  });

  it('stays within a PR description, keeping the last-run line', () => {
    const many: DigestRecord = {
      since: '2027-01-29',
      proposals: [],
      flags: Array.from({ length: 2000 }, (_, i) => ({
        run: '2027-01-30',
        kind: 'check-reading' as const,
        source_id: 'kodokan-status',
        text: `flag ${i} ${'x'.repeat(40)}`,
      })),
    };
    const text = renderDigest(many, [], docs, LAST);
    expect(text.length).toBeLessThanOrEqual(MAX_DIGEST_CHARS);
    expect(text).toContain('**Cut here');
    expect(text.trimEnd().endsWith('2 proposed.')).toBe(true);
  });
});
