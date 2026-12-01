import { describe, expect, it } from 'vitest';
import { festivalYaml, parseLatLng, placeYaml, schemaProblems, sourceYaml } from './new-files.ts';

const place = {
  id: 'test-park',
  enabled: false,
  name_ja: 'テスト公園',
  name_en: '',
  name_kana: 'てすとこうえん',
  prefecture: 'ibaraki',
  municipality: '水戸市',
  municipality_slug: 'mito',
  address_ja: '',
  lat: 36.37,
  lng: 140.45,
  geocode_precision: 'manual' as const,
  point_note: '',
  hours_ja: '9:00〜17:00',
  closed_ja: '',
  fee_ja: '',
  parking_ja: '',
  official_urls: ['https://example.com/'],
};

describe('new files', () => {
  it('writes a place that passes the schema, leaving out empty fields', () => {
    const text = placeYaml(place);
    expect(schemaProblems('place', text)).toEqual([]);
    expect(text).toContain('enabled: false\n');
    expect(text).not.toContain('name_en');
  });

  it('writes a festival with its first edition', () => {
    const text = festivalYaml({
      id: 'test-matsuri',
      name_ja: 'テストまつり',
      name_en: '',
      place_ids: ['test-park'],
      planting_ids: ['test-park-ume'],
      official_urls: [],
      year: 2027,
      from: '2027-02-11',
      to: '2027-03-22',
      dates_announced: true,
    });
    expect(schemaProblems('festival', text)).toEqual([]);
    expect(text).toContain('  - id: test-matsuri-2027\n');
  });

  it('reports schema problems', () => {
    expect(schemaProblems('place', placeYaml({ ...place, lat: 99 })).join()).toContain('lat');
  });

  it('reads a pasted lat, lng', () => {
    expect(parseLatLng(' 36.374914, 140.453811 ')).toEqual([36.374914, 140.453811]);
    expect(parseLatLng('nope')).toBeNull();
  });
});

describe('new source entry', () => {
  it('passes the schema and goes under sources:', () => {
    const text = sourceYaml({
      id: 'test-source',
      name_ja: 'テスト',
      publisher: '',
      url: 'https://example.com/',
      format: '',
      vetted: 'no',
      index: true,
      browser: false,
      planting_ids: ['test-park-ume'],
      festival_ids: [],
      illumination_ids: [],
      editor_notes: '',
    });
    expect(schemaProblems('source', text)).toEqual([]);
    expect(text.startsWith('  - id: test-source\n    name_ja: "テスト"\n')).toBe(true);
    expect(text).not.toContain('festival_ids');
  });
});
