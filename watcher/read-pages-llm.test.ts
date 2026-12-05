import { describe, expect, it } from 'vitest';
import type { DataDocs } from '../scripts/build-data.ts';
import type { Source } from '../src/lib/schema.ts';
import { fakeProvider } from './llm/fake.ts';
import { geminiSchema } from './llm/gemini.ts';
import {
  answerSchema,
  isDate,
  rawRecord,
  levelForShare,
  readPage,
  shareOf,
  squash,
  subjectsFor,
  type Subject,
} from './read-pages-llm.ts';

const docs = {
  species: [
    { id: 'ume', kind: 'bloom', name_ja: '梅' },
    { id: 'momiji', kind: 'foliage', name_ja: 'もみじ' },
  ],
  places: [
    {
      id: 'kodokan',
      name_ja: '弘道館',
      plantings: [
        { id: 'kodokan-ume', kind: 'bloom', species: 'ume', tree_total: 500 },
        { id: 'kodokan-ume-late', kind: 'bloom', species: 'ume' },
        {
          id: 'kodokan-momiji',
          kind: 'foliage',
          species: 'momiji',
          species_variety: 'イロハモミジ',
        },
      ],
      illuminations: [{ id: 'kodokan-light', name_ja: '弘道館ライトアップ' }],
    },
  ],
  festivals: [{ id: 'mito-ume-matsuri', name_ja: '水戸の梅まつり' }],
  sources: [],
} as unknown as DataDocs;

const source = {
  id: 'src',
  planting_ids: ['kodokan-ume', 'kodokan-momiji'],
  festival_ids: ['mito-ume-matsuri'],
} as unknown as Source;

const subjects = subjectsFor(source, docs);
const UME = '弘道館 梅';
const FEST = '水戸の梅まつり';
const page = {
  id: 'src',
  url: 'https://example.jp/news/1',
  text: '弘道館の梅の開花情報（第3回：1月30日）\n梅は 3分咲き です。\n水戸の梅まつりは2月11日〜3月22日',
};

async function read(answer: unknown, subs: Subject[] = subjects) {
  return readPage(page, subs, fakeProvider(answer), '2027-01-31');
}

const ume = (over: object = {}) => ({
  subject: UME,
  evidence: [{ where: 'text', quote: '梅は3分咲きです' }],
  date: '2027-01-30',
  date_kind: 'as_of',
  stage_words: '3分咲き',
  level: 1,
  ...over,
});

describe('subjectsFor', () => {
  it('labels plantings by place and species, events by name, in that order', () => {
    expect(subjects.map((s) => [s.label, s.type, s.scale])).toEqual([
      [UME, 'planting', 'bloom'],
      ['弘道館 もみじ（イロハモミジ）', 'planting', 'foliage'],
      [FEST, 'festival', 'event'],
    ]);
  });
  it('adds the ID when two subjects share a label', () => {
    const both = subjectsFor(
      { id: 's', planting_ids: ['kodokan-ume', 'kodokan-ume-late'] } as unknown as Source,
      docs,
    );
    expect(both.map((s) => s.label)).toEqual([`${UME} [kodokan-ume]`, `${UME} [kodokan-ume-late]`]);
  });
  it('includes illuminations', () => {
    const s = subjectsFor(
      { id: 's', illumination_ids: ['kodokan-light'] } as unknown as Source,
      docs,
    );
    expect(s).toEqual([
      { label: '弘道館ライトアップ', type: 'illumination', id: 'kodokan-light', scale: 'event' },
    ]);
  });
});

describe('readPage', () => {
  it('passes a finding whose text quote is on the page (whitespace ignored)', async () => {
    const r = await read({ newest_update_date: '2027-01-30', findings: [ume()] });
    expect(r.read).toBe(true);
    expect(r.flags).toEqual([]);
    expect(r.newestUpdateDate).toBe('2027-01-30');
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.subjectRef.id).toBe('kodokan-ume');
    expect(r.findings[0]!.flags).toEqual([]);
  });

  it('sends the labels, the text, the screenshot and the source hint', async () => {
    const p = fakeProvider({ findings: [] });
    const hint = 'about 500 trees counted';
    await readPage({ ...page, screenshot: Buffer.from('png'), hint }, subjects, p, '2027-01-31');
    const req = p.requests[0]!;
    expect(req.prompt).toContain('Today is 2027-01-31');
    expect(req.prompt).toContain(`- ${UME} (flowers: level 0 開花前, 1 咲き始め`);
    expect(req.prompt).toContain('梅は 3分咲き です');
    expect(req.screenshot?.toString()).toBe('png');
    expect(req.prompt).toContain(`Source note (ours, about how this source reports): ${hint}`);
    expect(JSON.stringify(req.jsonSchema)).toContain(FEST);
  });

  it('leaves the source note out when there is none', async () => {
    const p = fakeProvider({ findings: [] });
    await readPage(page, subjects, p, '2027-01-31');
    expect(p.requests[0]!.prompt).not.toContain('Source note');
  });

  it('drops and flags a finding whose text quote is not on the page', async () => {
    const r = await read({ findings: [ume({ evidence: [{ where: 'text', quote: '5分咲き' }] })] });
    expect(r.findings).toEqual([]);
    expect(r.flags[0]!.text).toContain('quote not on the page');
  });

  it('keeps but flags an image-only finding, a conflict and an unsure finding', async () => {
    const r = await read({
      findings: [
        {
          subject: FEST,
          evidence: [{ where: 'image', quote: '4/1〜4/11' }],
          date_kind: 'none',
          year: 2027,
          from: '2027-04-01',
          to: '2027-04-11',
          announced: true,
          conflict: { text_value: '4月3日から', image_value: '4/1〜4/11' },
        },
        ume({ unsure: 'stage only in a photo' }),
      ],
    });
    expect(r.flags).toEqual([]);
    expect(r.findings[0]!.flags).toEqual([
      'from the image only',
      'text says 「4月3日から」, image says 「4/1〜4/11」',
    ]);
    expect(r.findings[1]!.flags).toEqual(['unsure: stage only in a photo']);
  });

  it('treats a date kind with no date as undated, keeping the finding', async () => {
    const r = await read({ findings: [ume({ date: undefined, date_kind: 'published' })] });
    expect(r.flags).toEqual([]);
    expect(r.findings[0]!.date_kind).toBe('none');
  });

  it("ignores a festival's lighting hours, keeping its dates (八重桜まつり, 2026-12-05)", async () => {
    const fest = {
      subject: FEST,
      evidence: [{ where: 'text', quote: '水戸の梅まつりは2月11日〜3月22日' }],
      date_kind: 'none',
      from: '2027-02-11',
      to: '2027-03-22',
      announced: true,
      lighting_hours: [{ from: '2027-02-14', to: '2027-02-21', hours_ja: '9時〜20時' }],
    };
    const r = await read({ findings: [fest] });
    expect(r.flags).toEqual([]);
    expect(r.findings[0]).toMatchObject({ from: '2027-02-11', to: '2027-03-22', flags: [] });
    expect(r.findings[0]!.lighting_hours).toBeUndefined();
  });

  it('keeps a festival finding with only opening hours or night events', async () => {
    const r = await read({
      findings: [
        {
          subject: FEST,
          evidence: [{ where: 'text', quote: '水戸の梅まつりは2月11日〜3月22日' }],
          date_kind: 'none',
          night_events: [{ what: '夜梅祭', hours: '18:00〜20:00' }],
        },
      ],
    });
    expect(r.flags).toEqual([]);
    expect(r.findings[0]!.night_events).toEqual([{ what: '夜梅祭', hours: '18:00〜20:00' }]);
  });

  it('drops findings with bad fields', async () => {
    const cases: [object, string][] = [
      [ume({ date: '2027-02-30' }), "isn't a YYYY-MM-DD date"],
      [ume({ level: undefined }), 'no level'],
      [ume({ from: '2027-02-11' }), 'event fields on a planting'],
      [ume({ opening_hours: '9:00〜17:00' }), 'event fields on a planting'],
      [
        { subject: FEST, evidence: [{ where: 'image', quote: 'x' }], date_kind: 'none', level: 2 },
        'a level on an event',
      ],
      [
        { subject: FEST, evidence: [{ where: 'image', quote: 'x' }], date_kind: 'none' },
        'no dates, hours or cancellation',
      ],
    ];
    for (const [f, why] of cases) {
      const r = await read({ findings: [f] });
      expect(r.findings, why).toEqual([]);
      expect(r.flags[0]?.text, why).toContain(why);
    }
  });

  it('keeps the first finding when a subject comes twice', async () => {
    const r = await read({ findings: [ume(), ume({ level: 2 })] });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]!.level).toBe(1);
    expect(r.flags[0]!.text).toContain('more than one finding, the first kept');
  });

  it('flags an unread page on a schema mismatch, an unknown subject or a failed call', async () => {
    for (const answer of [
      { findings: [ume({ subject: '偕楽園 梅' })] },
      { nothing: true },
      new Error('429 quota'),
    ]) {
      const r = await read(answer);
      expect(r.read).toBe(false);
      expect(r.flags).toHaveLength(1);
    }
    expect((await read(new Error('429 quota'))).flags[0]!.text).toContain('LLM call failed: 429');
  });

  it('accepts no findings (changed, nothing new)', async () => {
    const r = await read({ findings: [] });
    expect(r).toEqual({
      read: true,
      newestUpdateDate: undefined,
      findings: [],
      flags: [],
      raw: { findings: [] },
    });
  });

  it('keeps the raw answer, even one the checks threw away, for rawRecord', async () => {
    const answer = { findings: [ume({ evidence: [{ where: 'text', quote: '5分咲き' }] })] };
    const r = await read(answer);
    expect(r.findings).toEqual([]);
    expect(r.raw).toEqual(answer);
    const rec = JSON.parse(rawRecord('fake', page.url, '2027-01-31', r));
    expect(rec).toMatchObject({
      model: 'fake',
      url: page.url,
      today: '2027-01-31',
      read: true,
      raw: answer,
    });
    expect(rec.flags[0]).toContain('quote not on the page');
    const failed = await read(new Error('429'));
    expect(JSON.parse(rawRecord('fake', page.url, '2027-01-31', failed)).raw).toBeNull();
  });
});

describe('a share of the planting in bloom', () => {
  it('maps under 20% to 開花前, 20–69% to 咲き始め, 70% up to 見頃', () => {
    expect([0, 19, 20, 69, 70, 100].map(levelForShare)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("takes the page's % first, then a count over the page's total, then over tree_total", () => {
    const planting = { treeTotal: 500 };
    expect(shareOf({ share_pct: 30, trees_open: 55 }, planting)).toBe(30);
    expect(shareOf({ trees_open: 55, trees_total: 100 }, planting)).toBe(55);
    expect(shareOf({ trees_open: 107 }, planting)).toBe(20); // 21.4%, rounded to 5
    expect(shareOf({ trees_open: 88 }, planting)).toBe(20); // 17.6%: 咲き始め, like the 約20% shown
    expect(shareOf({ share_pct: 33 }, planting)).toBe(33); // the page's own %, as given
    expect(shareOf({ trees_open: 55 }, {})).toBe('no total');
    expect(shareOf({}, planting)).toBeUndefined();
  });

  it('sets the level from the share; the words win only at 見頃 or later', async () => {
    const counts = (over: object) =>
      ume({ evidence: [{ where: 'text', quote: '3分咲き' }], level: 0, ...over });
    // 弘道館 2026-01-20: 55 of 500 trees (11%, shown as 約10%), words give nothing: 開花前.
    let f = (await read({ findings: [counts({ trees_open: 55 })] })).findings[0]!;
    expect([f.level, f.sharePct, f.wordsLevel]).toEqual([0, 10, 0]);
    // ...even when the model calls a plain 「開花しています」 level 1 (the first Flash-Lite eval).
    f = (await read({ findings: [counts({ trees_open: 55, level: 1 })] })).findings[0]!;
    expect([f.level, f.wordsLevel]).toEqual([0, 1]);
    // 1/30: 107 of 500 (21%, shown as 約20%): 咲き始め.
    f = (await read({ findings: [counts({ trees_open: 107 })] })).findings[0]!;
    expect([f.level, f.sharePct]).toEqual([1, 20]);
    // 「見頃」 at 60% wins over the share; past-peak words beat a high share.
    f = (await read({ findings: [counts({ share_pct: 60, level: 2 })] })).findings[0]!;
    expect(f.level).toBe(2);
    f = (await read({ findings: [counts({ share_pct: 98, level: 3 })] })).findings[0]!;
    expect(f.level).toBe(3);
  });

  it('flags a count with no total, and leaves the level to the words', async () => {
    const subs = subjects.map((s) => ({ ...s, treeTotal: undefined }));
    const r = await read({ findings: [ume({ trees_open: 55, level: 0 })] }, subs);
    expect(r.findings[0]!.level).toBe(0);
    expect(r.findings[0]!.sharePct).toBeUndefined();
    expect(r.findings[0]!.flags).toEqual(['counts 55本 but no tree total (page or tree_total)']);
  });

  it('drops a share on an event', async () => {
    const r = await read({
      findings: [
        {
          subject: FEST,
          evidence: [{ where: 'image', quote: 'x' }],
          date_kind: 'none',
          from: '2027-02-11',
          share_pct: 30,
        },
      ],
    });
    expect(r.flags[0]!.text).toContain('a bloom share or tree count on an event');
  });
});

describe('helpers', () => {
  it('squash ignores whitespace, width and tilde variants', () => {
    expect(squash('２月１１日 ～ ３月\n２２日')).toBe(squash('2月11日〜3月22日'));
    expect(squash('55本です。\\nうち')).toBe(squash('55本です。\nうち'));
  });
  it('isDate rejects impossible dates', () => {
    expect(isDate('2027-02-28')).toBe(true);
    expect(isDate('2027-02-29')).toBe(false);
    expect(isDate('2027-2-28')).toBe(false);
  });
  it('geminiSchema drops keywords Gemini rejects but keeps property names', () => {
    const s = geminiSchema({
      $schema: 'x',
      type: 'object',
      properties: { pattern: { type: 'string', pattern: '^a' } },
      required: ['pattern'],
    });
    expect(s).toEqual({
      type: 'object',
      properties: { pattern: { type: 'string' } },
      required: ['pattern'],
    });
  });
  it('the answer schema converts to JSON Schema Gemini can take', () => {
    const json = JSON.stringify(geminiSchema(answerSchema([UME]).toJSONSchema()));
    expect(json).not.toContain('"pattern"');
    expect(json).toContain(UME);
  });
});
