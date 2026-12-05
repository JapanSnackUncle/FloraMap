import { describe, expect, it } from 'vitest';
import { buildData } from '../scripts/build-data.ts';
import type { PublicData, PublicStatus } from '../src/lib/schema.ts';
import { assessPlantings, editionFlags, plantingFlags } from './assess-plantings.ts';

const built = buildData();
const docs = built.docs!;
const data = built.data!;

/** The public data with extra status rows on one planting (a copy). */
function withRows(plantingId: string, rows: Partial<PublicStatus>[]): PublicData {
  return {
    ...data,
    places: data.places.map((p) => ({
      ...p,
      plantings: p.plantings?.map((pl) =>
        pl.id === plantingId
          ? {
              ...pl,
              statuses: [
                ...pl.statuses,
                ...rows.map(
                  (r) =>
                    ({
                      planting_id: plantingId,
                      kind: 'official',
                      source_id: 'kodokan-status',
                      raw_text: '',
                      detail: '',
                      ...r,
                    }) as PublicStatus,
                ),
              ],
            }
          : pl,
      ),
    })),
  };
}

const flagFor = (id: string, today: string, d: PublicData = data) =>
  plantingFlags(docs, d, today).find((f) => f.subject === id);

// ---------- plantings, on real dates (弘道館 梅: window 2/21〜3/10, starting_days 21 → span 1/31〜3/10)

describe('the planting flag', () => {
  it('not before the usual 咲き始め start (1/30), flagged from 1/31 with no report', () => {
    expect(flagFor('kodokan-ume', '2027-01-30')).toBeUndefined();
    expect(flagFor('kodokan-ume', '2027-01-31')).toMatchObject({
      kind: 'no-status',
      source_id: 'kodokan-status',
      since: '2027-01-31',
      text: '梅: shows 咲き始め (estimate: usual window); no report yet this season; https://kodokan-ibaraki.jp/news/',
    });
  });

  it('a fresh or aging report clears it', () => {
    const d = withRows('kodokan-ume', [{ date: '2027-02-06', level: 1 }]);
    expect(flagFor('kodokan-ume', '2027-02-10', d)).toBeUndefined(); // 4 days: aging (fresh 3)
  });

  it('comes back once that report is stale, dated from then', () => {
    // 咲き始め on 2/6: aging to 6 days, stale from 2/13.
    const d = withRows('kodokan-ume', [
      { date: '2027-02-06', level: 1, detail: '173本開花（約35%）' },
    ]);
    expect(flagFor('kodokan-ume', '2027-02-12', d)).toBeUndefined();
    expect(flagFor('kodokan-ume', '2027-02-13', d)).toMatchObject({
      since: '2027-02-13',
      text: '梅: shows 咲き始め (estimate: last report); last report 咲き始め 2/6 (official), stale since 2/13; https://kodokan-ibaraki.jp/news/',
    });
  });

  it('an admin row clears it the same way', () => {
    const d = withRows('kodokan-ume', [
      { date: '2027-02-10', level: 0, kind: 'admin', source_id: '' },
    ]);
    expect(flagFor('kodokan-ume', '2027-02-12', d)).toBeUndefined();
  });

  it('ends with the usual window (3/10)', () => {
    expect(flagFor('kodokan-ume', '2027-03-10')).toBeDefined();
    expect(flagFor('kodokan-ume', '2027-03-11')).toBeUndefined();
  });

  it('a planting with no source is marked ソースなし (諏訪梅林)', () => {
    expect(flagFor('suwa-bairin-ume', '2027-02-10')).toMatchObject({
      source_id: '',
      text: '梅: shows 咲き始め (estimate: usual window); no report yet this season; ソースなし：例年の見頃で表示中',
    });
  });

  it('no source: back as soon as an admin row starts aging, not when it goes stale', () => {
    // 見頃 on 2/18: fresh to 2/22 (4 days), aging 2/23〜2/26, stale from 2/27 (its span ends 2/28).
    const d = withRows('suwa-bairin-ume', [
      { date: '2027-02-18', level: 2, kind: 'admin', source_id: '' },
    ]);
    expect(flagFor('suwa-bairin-ume', '2027-02-22', d)).toBeUndefined();
    expect(flagFor('suwa-bairin-ume', '2027-02-23', d)).toMatchObject({
      kind: 'no-status',
      source_id: '',
      since: '2027-02-23',
      text: '梅: admin row 見頃 2/18, aging since 2/23, stale from 2/27; ソースなし',
    });
    // Stale: the usual estimate line again.
    expect(flagFor('suwa-bairin-ume', '2027-02-27', d)!.text).toContain(
      'shows 見頃 (estimate: last report); last report 見頃 2/18 (admin), stale since 2/27; ソースなし',
    );
  });

  it('with a source, an aging report still gives no flag (弘道館)', () => {
    const d = withRows('kodokan-ume', [{ date: '2027-02-22', level: 2 }]);
    expect(flagFor('kodokan-ume', '2027-02-27', d)).toBeUndefined();
  });
});

describe('the gone-quiet flag (R, 2026-12-05)', () => {
  // 見頃 every 2 days, then nothing: the last one (2/26) stays confirmed (aging) until 3/6.
  const every2 = withRows('kodokan-ume', [
    { date: '2027-02-22', level: 2 },
    { date: '2027-02-24', level: 2 },
    { date: '2027-02-26', level: 2 },
  ]);

  it('flags once silent for more than twice the usual gap (4 days), while still aging', () => {
    expect(flagFor('kodokan-ume', '2027-03-02', every2)).toBeUndefined(); // 4 days: not yet
    expect(flagFor('kodokan-ume', '2027-03-03', every2)).toMatchObject({
      kind: 'no-status',
      source_id: 'kodokan-status',
      since: '2027-03-03',
      text: '梅: 見頃 2/26 (official), usually every 2 days, nothing since: quiet 5 days; https://kodokan-ibaraki.jp/news/',
    });
  });

  it('a new report ends it', () => {
    const d = withRows('kodokan-ume', [
      { date: '2027-02-22', level: 2 },
      { date: '2027-02-24', level: 2 },
      { date: '2027-02-26', level: 2 },
      { date: '2027-03-02', level: 3 },
    ]);
    expect(flagFor('kodokan-ume', '2027-03-03', d)).toBeUndefined();
  });

  it('needs a rhythm: fewer than 3 reports this season give none', () => {
    const d = withRows('kodokan-ume', [
      { date: '2027-02-22', level: 2 },
      { date: '2027-02-26', level: 2 },
    ]);
    expect(flagFor('kodokan-ume', '2027-03-03', d)).toBeUndefined();
  });

  it('a weekly poster goes stale first: the usual stale flag, not gone quiet', () => {
    const d = withRows('kodokan-ume', [
      { date: '2027-01-30', level: 1 },
      { date: '2027-02-06', level: 1 },
      { date: '2027-02-13', level: 1 },
    ]);
    expect(flagFor('kodokan-ume', '2027-02-19', d)).toBeUndefined(); // 6 days: aging
    expect(flagFor('kodokan-ume', '2027-02-20', d)!.text).toContain('stale since 2/20');
  });

  it("admin rows don't make a rhythm", () => {
    const d = withRows('kodokan-ume', [
      { date: '2027-02-22', level: 2, kind: 'admin', source_id: '' },
      { date: '2027-02-24', level: 2, kind: 'admin', source_id: '' },
      { date: '2027-02-26', level: 2, kind: 'admin', source_id: '' },
    ]);
    expect(flagFor('kodokan-ume', '2027-03-03', d)).toBeUndefined();
  });
});

// ---------- festivals and illuminations

describe('the unannounced-edition flag', () => {
  const editionFlag = (id: string, today: string) =>
    editionFlags(docs, today).find((f) => f.subject === id);

  it("a festival from its plantings' season start (水戸の桜まつり: expected 3/28, sakura season 2/28)", () => {
    expect(editionFlag('mito-sakura-matsuri', '2027-02-27')).toBeUndefined();
    expect(editionFlag('mito-sakura-matsuri', '2027-02-28')).toMatchObject({
      kind: 'no-status',
      since: '2027-02-28',
      text: '水戸の桜まつり mito-sakura-matsuri-2027: dates not announced; expected 3/28 (last season one year on); the map shows nothing; https://mitokoumon.com/festival/sakura.html',
    });
  });

  it('…until its expected run is over (2026: 3/28〜4/12, so 4/12 one year on)', () => {
    expect(editionFlag('mito-sakura-matsuri', '2027-04-12')).toBeDefined();
    expect(editionFlag('mito-sakura-matsuri', '2027-04-13')).toBeUndefined();
  });

  it('an announced edition gives none (水戸の梅まつり 2027, announced in data)', () => {
    const announced = docs.festivals
      .find((f) => f.id === 'mito-ume-matsuri')!
      .editions.find((e) => e.id === 'mito-ume-matsuri-2027')!;
    expect(announced.dates_announced).toBe(true);
    expect(editionFlag('mito-ume-matsuri', '2027-02-10')).toBeUndefined();
  });

  it('an illumination from LEAD (14) days before its expected start, labelled by season', () => {
    // かわち 2026-27: 11/3〜2/14, so 2027-28 is expected 11/3 (assumed: not in the data yet).
    expect(editionFlag('kawachi-fureai-illumination', '2027-10-19')).toBeUndefined();
    expect(editionFlag('kawachi-fureai-illumination', '2027-10-20')).toMatchObject({
      since: '2027-10-20',
      text: 'かわちイルミネーション 2027-28: dates not announced; expected 11/3 (last season one year on); the map shows nothing; https://kawachi-illumination.lanitech.jp/',
    });
  });

  it('assessPlantings gives both kinds', () => {
    const subjects = assessPlantings(docs, data, '2027-03-20').map((f) => f.subject);
    expect(subjects).toContain('mito-sakura-matsuri');
    expect(subjects.some((s) => s?.endsWith('-sakura'))).toBe(true);
  });
});
