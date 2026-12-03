import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PRIVATE_KEYS } from '../src/lib/schema.ts';
import { buildData, parseCsv } from './build-data.ts';

// ---------- a tiny valid dataset, written to a temp folder per test

const PLACE = `schema_version: 1
id: test-park
enabled: true
name_ja: "テスト公園"
prefecture: ibaraki
municipality: "水戸市"
municipality_slug: mito
lat: 36.37
lng: 140.45
geocode_precision: lot
editor_notes: "private note"
closures:
  weekly: [tue]
  dates_closed: ["2027-02-24"]
plantings:
  - id: test-park-ume
    kind: bloom
    species: ume
    windows:
      - start: "02-3"
        end: "03-1"
illuminations:
  - id: test-park-illumination
    kind: illumination
    name_ja: "テストイルミ"
    editions:
      - season: "2026-27"
        from: "2026-11-01"
        to: "2027-01-31"
        dates_announced: true
        hours:
          - from: "2026-11-01"
            to: "2027-01-31"
            hours_ja: "17:00〜21:00"
`;

const FESTIVAL = `schema_version: 1
id: test-ume-matsuri
name_ja: "テスト梅まつり"
place_ids: [test-park]
planting_ids: [test-park-ume]
editions:
  - id: test-ume-matsuri-2027
    from: "2027-02-11"
    to: "2027-03-22"
    dates_announced: true
`;

const SPECIES = `schema_version: 1
species:
  - id: ume
    kind: bloom
    starting_days: 7
    name_ja: "梅"
    name_en: "Plum"
`;

const SOURCES = `schema_version: 1
sources:
  - id: test-park-status
    name_ja: "テスト開花情報"
    url: "https://example.com/status"
    format: "HTML"
    vetted: "yes"
    index: true
    fetch: browser
    planting_ids: [test-park-ume]
`;

const STATUSES = `planting_id,date,date_basis,level,kind,source_id,raw_text,detail,note
test-park-ume,2027-02-20,as_of,1,official,test-park-status,"全体の3分咲き, 紅梅は5分",3分,
`;

const CLOSURES = `place_id,date,reason,source\ntest-park,2027-02-25,台風,https://example.com/news\n`;

let dir = '';
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

function dataset(overrides: Record<string, string | null> = {}): string {
  dir = mkdtempSync(join(tmpdir(), 'flora-data-'));
  const files: Record<string, string | null> = {
    'places/ibaraki/mito/test-park.yaml': PLACE,
    'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL,
    'species.yaml': SPECIES,
    'sources.yaml': SOURCES,
    'statuses.csv': STATUSES,
    'closures.csv': CLOSURES,
    ...overrides,
  };
  for (const [name, content] of Object.entries(files)) {
    if (content === null) continue;
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

function errorsFor(overrides: Record<string, string | null>): string[] {
  return buildData(dataset(overrides)).errors;
}

// ---------- the real data

describe('data/ in this repo', () => {
  it('builds with no errors', () => {
    const { errors } = buildData();
    expect(errors).toEqual([]);
  });

  it('puts no private field in the public JSON', () => {
    const json = JSON.stringify(buildData().data);
    for (const key of PRIVATE_KEYS.filter((k) => k !== 'schema_version')) {
      expect(json, key).not.toContain(`"${key}"`);
    }
    expect(json).not.toContain('"municipality_slug"');
  });
});

// ---------- the fixture

describe('a valid dataset', () => {
  it('builds, attaches statuses, closures and festivals, and strips private fields', () => {
    const { data, errors } = buildData(dataset());
    expect(errors).toEqual([]);
    const place = data!.places[0]!;
    expect(place.id).toBe('test-park');
    expect(place.festival_ids).toEqual(['test-ume-matsuri']);
    // reason and source are private
    expect(place.one_off_closures).toEqual([{ date: '2027-02-25' }]);
    const status = place.plantings[0]!.statuses[0]!;
    expect(status).toEqual({
      planting_id: 'test-park-ume',
      date: '2027-02-20',
      level: 1,
      kind: 'official',
      source_id: 'test-park-status',
      detail: '3分',
    });
    const json = JSON.stringify(data);
    for (const s of [
      'private note',
      '紅梅は5分',
      '"vetted"',
      '"index"',
      '"fetch"',
      '"format"',
      'as_of',
    ]) {
      expect(json, s).not.toContain(s);
    }
  });
});

// test-park-ume: window 2/21〜3/10, ume starting_days 7 -> season 2027-01-31〜2027-04-09.
// The fixture's own row is 2027-02-20, level 1, official.
describe('status rows against seasons (A4)', () => {
  const withRows = (...rows: string[]) =>
    buildData(dataset({ 'statuses.csv': STATUSES + rows.join('\n') + '\n' }));

  it('the fixture has no warnings', () => {
    expect(buildData(dataset()).warnings).toEqual([]);
  });

  it('fails on a report lower than an earlier report in the same season', () => {
    const { errors } = withRows('test-park-ume,2027-02-25,as_of,0,official,test-park-status,,,');
    expect(errors.join('\n')).toContain('level 0 is lower than level 1 reported on 2027-02-20');
  });

  it('goes by date, not CSV order', () => {
    const { errors } = withRows('test-park-ume,2027-02-10,as_of,0,admin,,,,');
    expect(errors).toEqual([]);
  });

  it('accepts a lower report in the next season, and a lower forecast', () => {
    const { errors } = withRows(
      'test-park-ume,2028-02-10,as_of,0,official,test-park-status,,,',
      'test-park-ume,2027-02-25,,0,forecast,,,,',
    );
    expect(errors).toEqual([]);
  });

  it('warns, without failing, on a row outside every season', () => {
    const { errors, warnings } = withRows(
      'test-park-ume,2027-01-10,as_of,0,official,test-park-status,,,',
    );
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('outside every season of this planting, saved but not used');
    expect(warnings[0]).toContain('next season opens 2027-01-31');
  });

  it('counts a report the day the season opens as in season', () => {
    const { warnings } = withRows('test-park-ume,2027-01-31,as_of,0,official,test-park-status,,,');
    expect(warnings).toEqual([]);
  });
});

describe('a disabled place (enabled: false)', () => {
  const OTHER = PLACE.replace(/test-park/g, 'other-park').replace(/illuminations:[\s\S]*$/, '');
  const off = PLACE.replace('enabled: true', 'enabled: false');

  it('is left out with everything that points only at it, without errors', () => {
    const { data, docs, errors } = buildData(
      dataset({ 'places/ibaraki/mito/test-park.yaml': off }),
    );
    expect(errors).toEqual([]);
    expect(data!.places).toEqual([]);
    expect(data!.festivals).toEqual([]); // its only place is gone
    expect(data!.sources).toEqual([]); // covered only its planting
    expect(docs!.places).toEqual([]);
  });

  it('is pruned from a festival or source that also covers an enabled place', () => {
    const festival = FESTIVAL.replace('[test-park]', '[test-park, other-park]').replace(
      '[test-park-ume]',
      '[test-park-ume, other-park-ume]',
    );
    const sources = SOURCES.replace('[test-park-ume]', '[test-park-ume, other-park-ume]');
    const { data, errors } = buildData(
      dataset({
        'places/ibaraki/mito/test-park.yaml': off,
        'places/ibaraki/mito/other-park.yaml': OTHER,
        'festivals/ibaraki/test-ume-matsuri.yaml': festival,
        'sources.yaml': sources,
      }),
    );
    expect(errors).toEqual([]);
    expect(data!.places.map((p) => p.id)).toEqual(['other-park']);
    expect(data!.festivals[0]!.place_ids).toEqual(['other-park']);
    expect(data!.festivals[0]!.planting_ids).toEqual(['other-park-ume']);
    expect(data!.sources[0]!.planting_ids).toEqual(['other-park-ume']);
    expect(JSON.stringify(data)).not.toContain('"enabled"');
  });

  it('keeps its ID reserved', () => {
    const dup = OTHER.replace(/other-park/g, 'test-park');
    expect(
      errorsFor({
        'places/ibaraki/mito/test-park.yaml': off,
        'places/ibaraki/hitachi/test-park.yaml': dup.replace(/mito/g, 'hitachi'),
      }).join('\n'),
    ).toContain('duplicate place id "test-park"');
  });
});

describe('the build fails on', () => {
  const fails = (overrides: Record<string, string | null>, ...fragments: string[]) => {
    const errors = errorsFor(overrides);
    expect(errors.length, 'expected at least one error').toBeGreaterThan(0);
    for (const f of fragments) expect(errors.join('\n')).toContain(f);
  };

  it('an unknown species', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('species: ume', 'species: plum') },
      'unknown species "plum"',
    );
  });

  it('an impossible date', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('2027-02-24', '2027-02-30') },
      'not a real calendar date',
    );
  });

  it('a badly written window', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('"02-3"', '"2-3"') },
      'month-third',
    );
  });

  it('a misspelt field', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('name_ja:', 'nmae_ja:') },
      'nmae_ja',
    );
  });

  it('a missing prefecture', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('prefecture: ibaraki\n', '') },
      'prefecture',
    );
  });

  it('a folder that disagrees with the file', () => {
    fails(
      {
        'places/ibaraki/mito/test-park.yaml': null,
        'places/ibaraki/kasama/test-park.yaml': PLACE,
      },
      'folder "kasama" but municipality_slug is "mito"',
    );
  });

  it('a duplicate place id, even in another prefecture', () => {
    fails(
      {
        'places/tochigi/nikko/test-park.yaml': PLACE.replace(
          'prefecture: ibaraki',
          'prefecture: tochigi',
        )
          .replace('municipality_slug: mito', 'municipality_slug: nikko')
          .replace('"水戸市"', '"日光市"')
          .replace(/test-park-/g, 'other-'),
      },
      'duplicate place id "test-park"',
    );
  });

  it('a festival pointing at a place that does not exist', () => {
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'place_ids: [test-park]',
          'place_ids: [test-park, nowhere]',
        ),
      },
      'unknown place "nowhere"',
    );
  });

  it('a festival with no planting_ids (開催中のイベント goes by them)', () => {
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'planting_ids: [test-park-ume]\n',
          '',
        ),
      },
      'planting_ids',
    );
  });

  it('a festival edition ID that does not end in its year', () => {
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'test-ume-matsuri-2027',
          'test-ume-matsuri-next',
        ),
      },
      'the ID must end in its year',
    );
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'test-ume-matsuri-2027',
          'test-ume-matsuri-2026',
        ),
      },
      'the ID says 2026 but from is 2027-02-11',
    );
  });

  it('a list for official_url (one link everywhere, places included), but not a single URL', () => {
    const withUrl = (field: string) =>
      PLACE.replace(
        '        dates_announced: true\n        hours:',
        `        dates_announced: true\n        ${field}\n        hours:`,
      );
    const onPlace = (field: string) => ({
      'places/ibaraki/mito/test-park.yaml': PLACE.replace(
        'geocode_precision: lot\n',
        `$&${field}\n`,
      ),
    });
    fails(
      {
        'places/ibaraki/mito/test-park.yaml': withUrl(
          'official_url: ["https://example.com/a", "https://example.com/b"]',
        ),
      },
      'official_url: must be one URL, not a list',
    );
    fails(
      onPlace('official_url: ["https://example.com/a", "https://example.com/b"]'),
      'official_url: must be one URL, not a list',
    );
    fails(onPlace('official_urls: ["https://example.com/a"]'), 'official_urls');
    expect(errorsFor(onPlace('official_url: "https://example.com/"'))).toEqual([]);
    fails(
      {
        'places/ibaraki/mito/test-park.yaml': withUrl('official_urls: ["https://example.com/a"]'),
      },
      'official_urls',
    );
    expect(
      errorsFor({
        'places/ibaraki/mito/test-park.yaml': withUrl('official_url: "https://example.com/2026"'),
      }),
    ).toEqual([]);
  });

  it('a year in festival-level hours, fee, parking or evening-event text, but not on an edition', () => {
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'editions:',
          'hours_ja: "2026年は9:00〜16:00"\neditions:',
        ),
      },
      'hours_ja: names a year',
    );
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'editions:',
          'parking_ja: "メイン日（2026年4/4・5）のみ臨時無料"\neditions:',
        ),
      },
      'parking_ja: names a year',
    );
    expect(
      errorsFor({
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          'editions:',
          'fee_ja: "大人2000円"\neditions:',
        ).replace(
          '    dates_announced: true',
          '    dates_announced: true\n    parking_ja: "2027年は臨時駐車場あり"',
        ),
      }),
    ).toEqual([]);
  });

  it('but accepts a cancelled edition with no dates', () => {
    expect(
      errorsFor({
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          '    from: "2027-02-11"\n    to: "2027-03-22"\n    dates_announced: true',
          '    dates_announced: false\n    cancelled: true',
        ),
      }),
    ).toEqual([]);
  });

  it('announced dates with no dates', () => {
    fails(
      {
        'festivals/ibaraki/test-ume-matsuri.yaml': FESTIVAL.replace(
          / {4}from: .*\n {4}to: .*\n/,
          '',
        ),
      },
      'dates_announced is true but from/to are missing',
    );
  });

  it('a range in Japanese text written with – instead of 〜 (private fields exempt)', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': PLACE.replace('17:00〜21:00', '17:00–21:00') },
      'illuminations.0.editions.0.hours.0.hours_ja: write ranges with 〜',
    );
    expect(
      errorsFor({
        'places/ibaraki/mito/test-park.yaml': PLACE.replace(
          'editor_notes: "private note"',
          'editor_notes: "2月下旬–3月上旬"',
        ),
      }),
    ).toEqual([]);
  });

  it('species_variety_en without species_variety; a translation or false is fine', () => {
    const at = (s: string) => ({
      'places/ibaraki/mito/test-park.yaml': PLACE.replace('    species: ume\n', `$&${s}`),
    });
    fails(at('    species_variety_en: "Double"\n'), 'species_variety_en needs species_variety');
    fails(at('    species_variety_en: false\n'), 'species_variety_en needs species_variety');
    for (const ok of ['"Shirokaga"', 'false'])
      expect(
        errorsFor(at(`    species_variety: "白加賀"\n    species_variety_en: ${ok}\n`)),
        ok,
      ).toEqual([]);
    fails(
      at('    species_variety: "白加賀"\n    species_variety_en: true\n'),
      'species_variety_en',
    );
  });

  it('a maps_url that is not a Google Maps link', () => {
    const at = (u: string) => ({
      'places/ibaraki/mito/test-park.yaml': PLACE.replace(
        'geocode_precision: lot\n',
        `$&maps_url: "${u}"\n`,
      ),
    });
    for (const ok of [
      'https://maps.app.goo.gl/AbCdEf123',
      'https://www.google.com/maps/place/偕楽園/@36.37,140.45,17z',
      'https://www.google.co.jp/maps/search/?api=1&query=偕楽園',
    ])
      expect(errorsFor(at(ok)), ok).toEqual([]);
    fails(at('https://www.google.com/search?q=偕楽園'), 'must be a Google Maps link');
    fails(at('https://maps.apple.com/?q=偕楽園'), 'must be a Google Maps link');
  });

  it('a pets value other than allowed / not_allowed, or a pets note with no pets', () => {
    const at = (s: string) => ({
      'places/ibaraki/mito/test-park.yaml': PLACE.replace('geocode_precision: lot\n', `$&${s}`),
    });
    fails(at('pets: yes\n'), 'pets');
    fails(at('pets_note_ja: "リード着用"\n'), 'need pets');
    fails(at('pets: allowed\npets_note_en: "on a leash"\n'), 'pets_note_en needs pets_note_ja');
    fails(at('pets_url: "https://example.jp/pets"\n'), 'pets_url needs pets');
    expect(
      errorsFor(
        at(
          'pets: allowed\npets_url: "https://example.jp/pets"\n' +
            'hours_url: "https://example.jp/hours"\nfee_url: "https://example.jp/fee"\n' +
            'parking_url: "https://example.jp/parking"\n',
        ),
      ),
    ).toEqual([]);
    expect(
      errorsFor(at('pets: allowed\npets_note_ja: "リード着用"\naccessible_parking: false\n')),
    ).toEqual([]);
  });

  it('illumination hours outside their edition', () => {
    fails(
      {
        'places/ibaraki/mito/test-park.yaml': PLACE.replace(
          '          - from: "2026-11-01"',
          '          - from: "2026-10-01"',
        ),
      },
      'fall outside the edition',
    );
  });

  const withRow = (from: string, to: string) =>
    PLACE.replace(
      'hours_ja: "17:00〜21:00"',
      `hours_ja: "17:00〜21:00"\n          - from: "${from}"\n            to: "${to}"\n            hours_ja: "17:00〜翌6:30"`,
    );

  it('illumination hours rows that partly overlap or repeat', () => {
    fails(
      { 'places/ibaraki/mito/test-park.yaml': withRow('2026-11-01', '2027-01-31') },
      'repeat the same dates',
    );
    // The run now ends 1/10, and the second row runs 12/31–1/31: they overlap, neither inside the other.
    const partial = withRow('2026-12-31', '2027-01-31').replace(
      '            to: "2027-01-31"',
      '            to: "2027-01-10"',
    );
    fails({ 'places/ibaraki/mito/test-park.yaml': partial }, 'partly overlap');
  });

  it('but not hours rows that nest', () => {
    expect(
      errorsFor({ 'places/ibaraki/mito/test-park.yaml': withRow('2026-12-31', '2026-12-31') }),
    ).toEqual([]);
  });

  it('a status row for an unknown planting or with a bad level', () => {
    fails(
      {
        'statuses.csv': STATUSES.replace(
          'test-park-ume,2027-02-20,as_of,1',
          'test-park-sakura,2027-02-20,as_of,7',
        ),
      },
      'statuses.csv line 2',
    );
  });

  it('an official status with no source', () => {
    fails(
      { 'statuses.csv': STATUSES.replace(',test-park-status,', ',,') },
      'official rows need a source_id',
    );
  });

  it('a report with no date_basis', () => {
    fails({ 'statuses.csv': STATUSES.replace(',as_of,', ',,') }, 'official rows need a date_basis');
  });

  it('a date_basis that is not one of the three', () => {
    fails({ 'statuses.csv': STATUSES.replace(',as_of,', ',asof,') }, 'statuses.csv line 2');
  });

  it('a forecast row with a date_basis', () => {
    fails(
      { 'statuses.csv': STATUSES.replace(',1,official,', ',2,forecast,') },
      'forecast rows take no date_basis',
    );
  });

  it('but accepts a forecast row without one', () => {
    expect(
      errorsFor({ 'statuses.csv': STATUSES.replace(',as_of,1,official,', ',,2,forecast,') }),
    ).toEqual([]);
  });

  it('a status row missing the date_basis column', () => {
    fails(
      {
        'statuses.csv': STATUSES.replace('date,date_basis,', 'date,').replace(',as_of,', ','),
      },
      'header must be exactly',
    );
  });

  /** SOURCES with its index, fetch and coverage lines replaced by `lines`. */
  const sourceWith = (lines: string) =>
    SOURCES.replace(
      '    index: true\n    fetch: browser\n    planting_ids: [test-park-ume]\n',
      lines,
    );

  it('a source with an unknown planting, festival or illumination', () => {
    fails(
      {
        'sources.yaml': sourceWith(
          '    planting_ids: [test-park-sakura]\n    festival_ids: [no-matsuri]\n    illumination_ids: [no-lights]\n',
        ),
      },
      'test-park-status: unknown planting "test-park-sakura"',
      'test-park-status: unknown festival "no-matsuri"',
      'test-park-status: unknown illumination "no-lights"',
    );
  });

  it('a source listing a feature under the wrong kind', () => {
    fails(
      {
        'sources.yaml': sourceWith(
          '    planting_ids: [test-park-illumination]\n    illumination_ids: [test-park-ume]\n',
        ),
      },
      'unknown planting "test-park-illumination"',
      'unknown illumination "test-park-ume"',
    );
  });

  it('a source that covers nothing', () => {
    fails({ 'sources.yaml': sourceWith('') }, 'test-park-status: covers nothing');
    fails({ 'sources.yaml': sourceWith('    planting_ids: []\n') }, 'covers nothing');
  });

  it('a source listing the same ID twice', () => {
    fails(
      { 'sources.yaml': sourceWith('    planting_ids: [test-park-ume, test-park-ume]\n') },
      'planting "test-park-ume" listed twice',
    );
  });

  it('a source with the old `checked` field or a bad fetch value', () => {
    fails({ 'sources.yaml': SOURCES.replace('vetted:', 'checked:') }, 'checked');
    fails(
      { 'sources.yaml': sourceWith('    planting_ids: [test-park-ume]\n    fetch: curl\n') },
      'fetch',
    );
  });

  it('but accepts a festival- or illumination-only source with index and fetch', () => {
    expect(
      errorsFor({
        'sources.yaml': sourceWith(
          '    index: true\n    fetch: browser\n    festival_ids: [test-ume-matsuri]\n    illumination_ids: [test-park-illumination]\n',
        ),
      }),
    ).toEqual([]);
  });

  it('a renamed CSV column', () => {
    fails({ 'closures.csv': CLOSURES.replace('place_id', 'place') }, 'header must be exactly');
  });

  it('a pin photo file that does not exist', () => {
    fails(
      {
        'species.yaml': SPECIES.replace(
          '    name_en: "Plum"\n',
          '    name_en: "Plum"\n    pin_photo:\n      file: "missing.jpg"\n      license: "own"\n',
        ),
      },
      'pin_photo "missing.jpg" not found in photos/species/',
    );
  });

  it('a crop field with a bad value', () => {
    fails(
      { 'species.yaml': speciesWithPhoto('      crop: { x: 50, y: 120, size: 40 }\n') },
      'crop.y',
    );
  });

  it('a species pin photo not named after the species', () => {
    fails(
      { 'species.yaml': speciesWithPhoto().replace('"ume.jpg"', '"tulip.jpg"') },
      'ume: pin_photo file must be named after the species ("ume.jpg"',
    );
  });

  it('a credit on an own photo', () => {
    fails(
      { 'species.yaml': speciesWithPhoto('      credit: "R"\n') },
      'must be left out when license is "own"',
    );
  });

  it('no credit on a photo that is not own', () => {
    fails(
      { 'species.yaml': speciesWithPhoto().replace('license: "own"', 'license: "permission"') },
      'is required unless license is "own"',
    );
  });

  it('broken YAML', () => {
    fails({ 'species.yaml': 'species:\n  - id: [unclosed\n' }, 'YAML error');
  });
});

// ---------- pin photos

/** SPECIES with a pin_photo "ume.jpg" on ume, plus any extra lines inside it. */
function speciesWithPhoto(extra = ''): string {
  return SPECIES.replace(
    '    name_en: "Plum"\n',
    '    name_en: "Plum"\n    pin_photo:\n      file: "ume.jpg"\n      license: "own"\n' + extra,
  );
}

describe('pin photos', () => {
  it('a planting override beats the species close-up; no photo → no pin_src', () => {
    const d = dataset({ 'species.yaml': speciesWithPhoto() });
    const photos = join(d, 'photos');
    mkdirSync(photos);
    writeFileSync(join(photos, 'ume.jpg'), 'species');
    writeFileSync(join(photos, 'ume-yae.jpg'), 'override');

    const plain = buildData(d, photos);
    expect(plain.errors).toEqual([]);
    expect(plain.data!.places[0]!.plantings[0]!.pin_src).toMatch(
      /^\/photos\/pins\/ume-[0-9a-f]{10}\.webp$/,
    );
    expect(plain.pinJobs).toHaveLength(1);

    const placeFile = join(d, 'places/ibaraki/mito/test-park.yaml');
    writeFileSync(
      placeFile,
      PLACE.replace(
        '    species: ume\n',
        '    species: ume\n    pin_photo:\n      file: "ume-yae.jpg"\n      license: "own"\n',
      ),
    );
    const override = buildData(d, photos);
    expect(override.errors).toEqual([]);
    expect(override.data!.places[0]!.plantings[0]!.pin_src).toMatch(
      /\/ume-yae-[0-9a-f]{10}\.webp$/,
    );

    const none = buildData(dataset(), photos);
    expect(none.data!.places[0]!.plantings[0]!.pin_src).toBeUndefined();
  });

  it('every illumination uses the illumination entry’s close-up; none → no pin_src', () => {
    const d = dataset({ 'species.yaml': SPECIES + ILLUMINATION_ENTRY });
    const photos = join(d, 'photos');
    mkdirSync(photos);
    writeFileSync(join(photos, 'illumination.jpg'), 'lights');
    const built = buildData(d, photos);
    expect(built.errors).toEqual([]);
    expect(built.data!.places[0]!.illuminations[0]!.pin_src).toMatch(
      /^\/photos\/pins\/illumination-[0-9a-f]{10}\.webp$/,
    );
    expect(buildData(dataset(), photos).data!.places[0]!.illuminations[0]!.pin_src).toBeUndefined();
  });

  it('the illumination entry: only id illumination, no starting_days, no plantings', () => {
    const species = (entry: string) => ({ 'species.yaml': SPECIES + entry });
    const fails = (overrides: Record<string, string>, fragment: string) =>
      expect(errorsFor(overrides).join('\n')).toContain(fragment);
    fails(
      species(ILLUMINATION_ENTRY.replace('id: illumination', 'id: lights')),
      'only "illumination" may have, and it must have, kind illumination',
    );
    fails(
      species(
        ILLUMINATION_ENTRY.replace('kind: illumination', 'kind: bloom\n    starting_days: 7'),
      ),
      'only "illumination" may have, and it must have, kind illumination',
    );
    fails(
      species(
        ILLUMINATION_ENTRY.replace(
          'kind: illumination',
          'kind: illumination\n    starting_days: 7',
        ),
      ),
      'illumination: an illumination has no starting_days',
    );
    fails(
      { 'species.yaml': SPECIES.replace('    starting_days: 7\n', '') },
      'ume: starting_days is required',
    );
    fails(
      {
        'species.yaml': SPECIES + ILLUMINATION_ENTRY,
        'places/ibaraki/mito/test-park.yaml': PLACE.replace(
          'species: ume',
          'species: illumination',
        ),
      },
      'planting test-park-ume: "illumination" is not a species for plantings',
    );
  });
});

/** The illumination entry (its pin_photo is every illumination's pin), to append to SPECIES. */
const ILLUMINATION_ENTRY = `  - id: illumination
    kind: illumination
    name_ja: "イルミネーション"
    name_en: "Illumination"
    pin_photo:
      file: "illumination.jpg"
      license: "own"
`;

// ---------- place photos

/** PLACE with two photos; the first is the header. */
const PLACE_WITH_PHOTOS = PLACE.replace(
  'closures:\n',
  'photos:\n  - file: "gate.jpg"\n    license: "own"\n    focus_y: 70\n' +
    '  - file: "pond.jpg"\n    credit: "X"\n    license: "permission"\n' +
    'closures:\n',
);

describe('place photos', () => {
  it('cuts every photo in order to a strip with its own focus_y; no photos → none', () => {
    const d = dataset({ 'places/ibaraki/mito/test-park.yaml': PLACE_WITH_PHOTOS });
    const placePhotos = join(d, 'place-photos');
    const folder = join(placePhotos, 'ibaraki', 'mito', 'test-park');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'gate.jpg'), 'gate');
    writeFileSync(join(folder, 'pond.jpg'), 'pond');

    const r = buildData(d, join(d, 'photos'), placePhotos);
    expect(r.errors).toEqual([]);
    expect(r.headerJobs.map((j) => j.focusY)).toEqual([70, undefined]);
    // The public list replaces the raw one (file names and licenses aren't published).
    expect(r.data!.places[0]!.photos).toEqual([
      // R's own photo: no credit.
      { src: expect.stringMatching(/^\/photos\/places\/gate-[0-9a-f]{10}\.webp$/) },
      {
        src: expect.stringMatching(/^\/photos\/places\/pond-[0-9a-f]{10}\.webp$/),
        credit: 'X',
      },
    ]);

    const none = buildData(dataset(), join(d, 'photos'), placePhotos);
    expect(none.data!.places[0]!.photos).toBeUndefined();
  });

  it("fails when any photo's file is missing, not just the first", () => {
    const d = dataset({ 'places/ibaraki/mito/test-park.yaml': PLACE_WITH_PHOTOS });
    const placePhotos = join(d, 'place-photos');
    const folder = join(placePhotos, 'ibaraki', 'mito', 'test-park');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'gate.jpg'), 'gate');
    const r = buildData(d, join(d, 'photos'), placePhotos);
    expect(r.errors.join('\n')).toContain(
      'photo "pond.jpg" not found in photos/places/ibaraki/mito/test-park/',
    );
  });

  it('fails on a photo folder that matches no place path (e.g. left behind after a move)', () => {
    const d = dataset();
    const placePhotos = join(d, 'place-photos');
    mkdirSync(join(placePhotos, 'ibaraki', 'mito', 'test-park'), { recursive: true });
    expect(buildData(d, join(d, 'photos'), placePhotos).errors).toEqual([]);

    mkdirSync(join(placePhotos, 'ibaraki', 'hitachi', 'test-park'), { recursive: true });
    mkdirSync(join(placePhotos, 'test-park'), { recursive: true });
    const errors = buildData(d, join(d, 'photos'), placePhotos).errors.join('\n');
    expect(errors).toContain('photos/places/ibaraki/hitachi/test-park/: no place at this path');
    expect(errors).toContain('photos/places/test-park/: no place at this path');
  });
});

// ---------- CSV parsing

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas in fields and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
    ]);
  });

  it('keeps empty fields', () => {
    expect(parseCsv('a,,c\n')).toEqual([['a', '', 'c']]);
  });

  it('rejects an unclosed quote', () => {
    expect(() => parseCsv('"oops\n')).toThrow('unclosed quote');
  });
});

describe('ID naming rules (CLAUDE.md, "IDs")', () => {
  const errorsWith = (place: string) => errorsFor({ 'places/ibaraki/mito/test-park.yaml': place });

  it('fail on a planting ID that does not start with its place ID', () => {
    expect(errorsWith(PLACE.replace('- id: test-park-ume', '- id: ume-test')).join('\n')).toContain(
      'planting ume-test: the ID must be "test-park-<species or variety>"',
    );
  });

  it('fail on an illumination ID other than <place-id>-…-illumination', () => {
    expect(
      errorsWith(PLACE.replace(/test-park-illumination/g, 'test-park-lights')).join('\n'),
    ).toContain('illumination test-park-lights: the ID must be "test-park-illumination"');
  });

  it('check a disabled place too (its IDs stay reserved)', () => {
    const place = PLACE.replace('enabled: true', 'enabled: false').replace(
      '- id: test-park-ume',
      '- id: ume-test',
    );
    expect(errorsWith(place).join('\n')).toContain('planting ume-test');
  });
});
