import { describe, expect, it } from 'vitest';
import { checkSources } from './source-check.ts';

describe('checkSources', () => {
  const items = checkSources({
    places: [
      {
        path: 'ibaraki/mito/kairakuen',
        doc: {
          id: 'kairakuen',
          enabled: true,
          name_ja: '偕楽園',
          plantings: [
            { id: 'kairakuen-ume', species: 'ume' },
            { id: 'kairakuen-tsutsuji', species: 'tsutsuji', species_variety: 'キリシマ' },
          ],
          illuminations: [{ id: 'kairakuen-illumination', name_ja: 'ひかり' }],
        },
      },
    ],
    festivals: [
      {
        id: 'mito-ume-matsuri',
        name_ja: '水戸の梅まつり',
        place_ids: ['kairakuen'],
        planting_ids: ['kairakuen-ume'],
      },
    ],
    sources: [
      { id: 's', name_ja: '開花', url: 'https://example.com/', planting_ids: ['kairakuen-ume'] },
    ],
    species: [{ id: 'ume', name_ja: '梅' }],
  });
  const byId = new Map(items.map((i) => [i.id, i]));

  it('lists every planting, illumination and event', () => {
    expect(items.map((i) => [i.type, i.id])).toEqual([
      ['planting', 'kairakuen-ume'],
      ['planting', 'kairakuen-tsutsuji'],
      ['illumination', 'kairakuen-illumination'],
      ['event', 'mito-ume-matsuri'],
    ]);
    expect(byId.get('kairakuen-tsutsuji')!.name).toBe('tsutsuji（キリシマ）');
  });

  it('counts only a source that names the ID itself', () => {
    expect(byId.get('kairakuen-ume')!.sources.map((s) => s.id)).toEqual(['s']);
    expect(byId.get('mito-ume-matsuri')!.sources).toEqual([]);
  });
});
