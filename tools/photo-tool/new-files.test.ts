import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { festivalFile } from '../../src/lib/schema.ts';
import {
  cleanValues,
  fileYaml,
  fillIds,
  formFields,
  LEFT_OUT,
  parseLatLng,
  readSample,
  SAMPLE_FILES,
  schemaProblems,
  sourceEntryYaml,
  type FormField,
  type NewKind,
} from './new-files.ts';

const sample = (kind: NewKind) => readFileSync(SAMPLE_FILES[kind], 'utf8');
const fields = (kind: NewKind) => formFields(kind, sample(kind));
const find = (fs: FormField[], path: string): FormField => {
  const [head, ...rest] = path.split('.');
  const f = fs.find((x) => x.key === head)!;
  return rest.length ? find((f as { fields: FormField[] }).fields, rest.join('.')) : f;
};

/** A parsed YAML value without the fields the New tab leaves out. */
function withoutLeftOut(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutLeftOut);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => !LEFT_OUT.includes(k))
        .map(([k, x]) => [k, withoutLeftOut(x)]),
    );
  return v;
}

describe('the New tab: schema fields, sample hints', () => {
  it.each(['place', 'festival'] as const)(
    'the %s sample passes the schema and round-trips',
    (kind) => {
      const doc = parse(sample(kind));
      expect(schemaProblems(kind, sample(kind))).toEqual([]);
      const fs = fields(kind);
      const text = fileYaml(fs, cleanValues(fs, doc));
      expect(parse(text)).toEqual(withoutLeftOut(doc));
    },
  );

  it('the source sample passes the schema and round-trips', () => {
    const doc = parse(sample('source')).sources[0];
    const fs = fields('source');
    const text = sourceEntryYaml(fs, cleanValues(fs, doc));
    expect(schemaProblems('source', text)).toEqual([]);
    expect(parse(text)[0]).toEqual(doc);
    expect(text.startsWith('  - id: sample-park-status\n')).toBe(true);
  });

  it('takes hints from the comments above a field and at the end of its line', () => {
    const place = fields('place');
    expect(find(place, 'name_en').hint).toBe('[optional] English name. [public]');
    expect(find(place, 'closures.weekly').hint).toContain('weekly day off');
    const edition = find(fields('festival'), 'editions.dates_announced').hint;
    expect(edition).toContain('[required] true = dates');
    expect(edition).toContain('false = a placeholder');
  });

  it('gives a commented-out field its hint', () => {
    expect(find(fields('festival'), 'editions.cancelled').hint).toContain('only ever `true`');
  });

  it('lists every schema field in the schema’s order, whatever the sample has', () => {
    const keys = formFields('festival', 'name_ja: y\nid: x\n').map((f) => f.key);
    expect(keys).toEqual(Object.keys(festivalFile.shape));
    expect(formFields('festival', '').every((f) => f.hint === '')).toBe(true);
  });

  it('reads commented fields and continuation lines', () => {
    const { order, hints } = readSample(
      ['a: 1   # one', '       # more', '# b: 2', '# about c', 'c:', '  d: x  # dee'].join('\n'),
    );
    expect(order).toEqual(['a', 'b', 'c', 'c.d']);
    expect(hints.get('a')).toBe('one more');
    expect(hints.get('c')).toBe('about c');
    expect(hints.get('c.d')).toBe('dee');
  });
});

describe('new files from form values', () => {
  const place = fields('place');
  const values = {
    id: 'test-park',
    name_ja: 'テスト公園',
    name_en: '  ',
    prefecture: 'ibaraki',
    municipality: '水戸市',
    municipality_slug: 'mito',
    lat: '36.37',
    lng: '140.45',
    geocode_precision: 'manual',
    accessible_parking: '',
    hours_ja: '3〜10月 9:00〜17:00\n11〜2月 9:00〜16:30',
    social_urls: 'https://www.instagram.com/example/\n',
    plantings: [{ kind: 'bloom', species: 'ume', windows: [{ start: '02-3', end: '03-1' }] }, {}],
    illuminations: [
      { name_ja: 'テスト', editions: [{ season: '2026-27', dates_announced: false }] },
    ],
    closures: { weekly: [] },
  };

  it('writes a place that passes the schema, filling IDs and leaving out empty fields', () => {
    const v = fillIds('place', cleanValues(place, values));
    const text = fileYaml(place, v);
    expect(schemaProblems('place', text)).toEqual([]);
    expect(text).toContain('enabled: false\n');
    expect(text).toContain('lat: 36.37\n');
    expect(text).toContain('hours_ja: "3〜10月 9:00〜17:00\\n11〜2月 9:00〜16:30"\n');
    expect(text).toContain('plantings:\n  - id: test-park-ume\n    kind: bloom\n');
    expect(text).toContain('    windows:\n      - start: "02-3"\n        end: "03-1"\n');
    expect(text).toContain('  - id: test-park-illumination\n    kind: illumination\n');
    expect(text).not.toMatch(/name_en|accessible_parking|closures/);
  });

  it('reports schema problems', () => {
    const bad = fileYaml(place, cleanValues(place, { ...values, lat: '99' }));
    expect(schemaProblems('place', bad).join()).toContain('lat');
    const maps = fileYaml(
      place,
      cleanValues(place, { ...values, maps_url: 'https://maps.apple.com/' }),
    );
    expect(schemaProblems('place', maps).join()).toContain('must be a Google Maps link');
  });

  it('fills a festival edition ID from its year', () => {
    const fs = fields('festival');
    const v = fillIds(
      'festival',
      cleanValues(fs, {
        id: 'test-matsuri',
        name_ja: 'テストまつり',
        place_ids: ['test-park'],
        planting_ids: ['test-park-ume'],
        editions: [{ from: '2027-02-11', to: '2027-03-22', dates_announced: true }],
      }),
    );
    const text = fileYaml(fs, v);
    expect(schemaProblems('festival', text)).toEqual([]);
    expect(text).toContain('editions:\n  - id: test-matsuri-2027\n    from: "2027-02-11"\n');
  });

  it('reads a pasted lat, lng', () => {
    expect(parseLatLng(' 36.374914, 140.453811 ')).toEqual([36.374914, 140.453811]);
    expect(parseLatLng('nope')).toBeNull();
  });
});
