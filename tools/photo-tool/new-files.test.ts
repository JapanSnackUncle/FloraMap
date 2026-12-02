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
  maps_url: '',
  lat: 36.37,
  lng: 140.45,
  geocode_precision: 'manual' as const,
  point_note: '',
  hours_ja: '9:00〜17:00',
  closed_ja: '',
  fee_ja: '',
  parking_ja: '',
  official_urls: ['https://example.com/'],
  social_urls: [],
};

describe('new files', () => {
  it('writes a place that passes the schema, leaving out empty fields', () => {
    const text = placeYaml(place);
    expect(schemaProblems('place', text)).toEqual([]);
    expect(text).toContain('enabled: false\n');
    expect(text).not.toContain('name_en');
    expect(text).not.toContain('maps_url');
  });

  it('writes a maps link after the address, and the schema refuses one that isn’t Google Maps', () => {
    const text = placeYaml({
      ...place,
      address_ja: '常磐町1-3-3',
      maps_url: 'https://maps.app.goo.gl/AbCdEf123',
    });
    expect(schemaProblems('place', text)).toEqual([]);
    expect(text).toContain(
      'address_ja: "常磐町1-3-3"\nmaps_url: "https://maps.app.goo.gl/AbCdEf123"\n',
    );
    const wrong = placeYaml({ ...place, maps_url: 'https://maps.apple.com/?q=x' });
    expect(schemaProblems('place', wrong).join(' ')).toContain('must be a Google Maps link');
  });

  it('writes a festival with its first edition', () => {
    const festival = {
      id: 'test-matsuri',
      name_ja: 'テストまつり',
      name_en: '',
      place_ids: ['test-park'],
      planting_ids: ['test-park-ume'],
      official_url: 'https://example.com/matsuri/',
      social_urls: ['https://www.instagram.com/example/'],
      year: 2027,
      from: '2027-02-11',
      to: '2027-03-22',
      dates_announced: true,
    };
    const text = festivalYaml(festival);
    expect(schemaProblems('festival', text)).toEqual([]);
    expect(text).toContain('  - id: test-matsuri-2027\n');
    expect(text).toContain('social_urls: ["https://www.instagram.com/example/"]\n');
    expect(text).toContain('official_url: "https://example.com/matsuri/"\n');
  });

  it('reports schema problems', () => {
    expect(schemaProblems('place', placeYaml({ ...place, lat: 99 })).join()).toContain('lat');
    const notSocial = placeYaml({ ...place, social_urls: ['https://example.com/'] });
    expect(schemaProblems('place', notSocial).join()).toContain('social');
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
