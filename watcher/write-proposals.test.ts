import { describe, expect, it } from 'vitest';
import type { EditionDraft, RowValues } from './make-drafts.ts';
import { csvLine, setEdition } from './write-proposals.ts';

const festival = `schema_version: 1
id: mito-ume-matsuri
name_ja: "水戸の梅まつり"
place_ids: [kairakuen, kodokan]
# a comment that must survive
editions:
  - id: mito-ume-matsuri-2026
    from: "2026-02-11"
    to: "2026-03-22"
    dates_announced: true
  - id: mito-ume-matsuri-2027
    dates_announced: false
`;

const draft = (over: Partial<EditionDraft>): EditionDraft => ({
  type: 'edition',
  feature: 'festival',
  featureId: 'mito-ume-matsuri',
  key: 'mito-ume-matsuri-2027',
  dates_announced: true,
  sourceId: 's',
  url: 'u',
  evidence: [],
  textQuotes: [],
  ...over,
});

describe('setEdition', () => {
  it('fills an existing edition, new keys in schema order, and leaves every other line alone', () => {
    const out = setEdition(festival, draft({ from: '2027-02-11', to: '2027-03-22' }));
    expect(out).toBe(
      festival.replace(
        '  - id: mito-ume-matsuri-2027\n    dates_announced: false\n',
        '  - id: mito-ume-matsuri-2027\n    from: "2027-02-11"\n    to: "2027-03-22"\n    dates_announced: true\n',
      ),
    );
  });

  it('adds a missing edition at the end, in schema order with quoted dates', () => {
    const out = setEdition(festival, draft({ key: 'mito-ume-matsuri-2028', from: '2028-02-11' }));
    expect(
      out.endsWith(
        '  - id: mito-ume-matsuri-2028\n    from: "2028-02-11"\n    dates_announced: true\n',
      ),
    ).toBe(true);
  });

  it("keeps a date the page didn't give", () => {
    const out = setEdition(festival, draft({ key: 'mito-ume-matsuri-2026', to: '2026-03-20' }));
    expect(out).toContain('    from: "2026-02-11"\n    to: "2026-03-20"\n');
  });

  it("sets an illumination edition's dates and hours by season", () => {
    const place = `id: kawachi-fureai
illuminations:
  - id: kawachi-light
    kind: illumination
    editions:
      - season: "2026-27"
        dates_announced: false
        editor_notes: "約50万球"
`;
    const out = setEdition(
      place,
      draft({
        feature: 'illumination',
        featureId: 'kawachi-light',
        key: '2026-27',
        from: '2026-11-03',
        to: '2027-02-14',
        hours: [{ from: '2026-11-03', to: '2027-02-14', hours_ja: '17:00〜21:00' }],
      }),
    );
    expect(out).toContain('        editor_notes: "約50万球"\n');
    expect(out).toContain(
      '        hours:\n          - from: "2026-11-03"\n            to: "2027-02-14"\n            hours_ja: "17:00〜21:00"\n',
    );
  });

  it("refuses a file the YAML library can't write back unchanged", () => {
    expect(() =>
      setEdition(festival.replace('[kairakuen, kodokan]', '[ kairakuen ]'), draft({})),
    ).toThrow("can't write this file back unchanged");
  });
});

describe('csvLine', () => {
  it('writes the columns in order and quotes commas and quotes', () => {
    const row: RowValues = {
      planting_id: 'kodokan-ume',
      date: '2027-02-06',
      date_basis: 'as_of',
      level: '1',
      kind: 'official',
      source_id: 's',
      raw_text: '梅は、"3分"です',
      detail: '3分',
      note: '',
    };
    expect(csvLine(row)).toBe('kodokan-ume,2027-02-06,as_of,1,official,s,"梅は、""3分""です",3分,');
  });
});
