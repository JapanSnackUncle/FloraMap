import { describe, expect, it } from 'vitest';
import { breakName, featureName, parkingText, petsText } from './labels';
import type { Species } from './lib/schema';
import type { FeatureState, PlaceStatus } from './lib/status';

type Place = PlaceStatus['place'];
const place = (fields: Partial<Place>) => fields as Place;

// CLAUDE.md, "Pets and disabled parking".
describe('petsText', () => {
  it('is empty when pets is', () => {
    expect(petsText(place({}), 'ja')).toBe('');
  });

  it('says 可 / Allowed, with the note in brackets', () => {
    expect(petsText(place({ pets: 'allowed' }), 'ja')).toBe('可');
    expect(petsText(place({ pets: 'allowed' }), 'en')).toBe('Allowed');
    const leash = place({
      pets: 'allowed',
      pets_note_ja: 'リード着用',
      pets_note_en: 'on a leash',
    });
    expect(petsText(leash, 'ja')).toBe('可（リード着用）');
    expect(petsText(leash, 'en')).toBe('Allowed (on a leash)');
  });

  it('adds 補助犬は可 to every 不可, sharing the brackets with a note', () => {
    expect(petsText(place({ pets: 'not_allowed' }), 'ja')).toBe('不可（補助犬は可）');
    expect(petsText(place({ pets: 'not_allowed' }), 'en')).toBe(
      'Not allowed (assistance dogs welcome)',
    );
    const note = place({ pets: 'not_allowed', pets_note_ja: '駐車場まで可' });
    expect(petsText(note, 'ja')).toBe('不可（補助犬は可、駐車場まで可）');
  });

  it('falls back to the Japanese note in English mode', () => {
    expect(petsText(place({ pets: 'allowed', pets_note_ja: 'リード着用' }), 'en')).toBe(
      'Allowed (リード着用)',
    );
  });
});

// CLAUDE.md, "bloom/foliage": the variety in brackets; English uses species_variety_en, hides it
// when that is false, and falls back to the Japanese when it's left out.
describe('featureName with a variety', () => {
  const species = [{ id: 'ume', name_ja: '梅', name_en: 'Plum' }] as Species[];
  const s = { type: 'planting', id: 'p-ume' } as FeatureState;
  const withVariety = (extra: object) =>
    ({
      place: { plantings: [{ id: 'p-ume', species: 'ume', species_variety: '白加賀', ...extra }] },
    }) as unknown as PlaceStatus;

  it('shows the Japanese variety in Japanese mode', () => {
    expect(featureName(s, withVariety({}), species, 'ja')).toBe('梅（白加賀）');
    expect(featureName(s, withVariety({ species_variety_en: false }), species, 'ja')).toBe(
      '梅（白加賀）',
    );
  });

  it('uses the translation, hides the variety for false, else falls back to the Japanese', () => {
    expect(featureName(s, withVariety({ species_variety_en: 'Shirokaga' }), species, 'en')).toBe(
      'Plum (Shirokaga)',
    );
    expect(featureName(s, withVariety({ species_variety_en: false }), species, 'en')).toBe('Plum');
    expect(featureName(s, withVariety({}), species, 'en')).toBe('Plum (白加賀)');
  });
});

describe('parkingText', () => {
  it('adds disabled parking after the parking text', () => {
    const p = place({ parking_ja: 'あり（600円）', parking_en: 'Available (¥600)' });
    expect(parkingText({ ...p, accessible_parking: true }, 'ja')).toBe(
      'あり（600円）、障害者用あり',
    );
    expect(parkingText({ ...p, accessible_parking: false }, 'en')).toBe(
      'Available (¥600); no spaces for disabled visitors',
    );
    expect(parkingText(p, 'ja')).toBe('あり（600円）');
  });

  it('shows either part alone, and nothing when both are empty', () => {
    expect(parkingText(place({ accessible_parking: true }), 'en')).toBe(
      'spaces for disabled visitors',
    );
    // English falls back to the Japanese parking text.
    expect(parkingText(place({ parking_ja: 'なし' }), 'en')).toBe('なし');
    expect(parkingText(place({}), 'ja')).toBe('');
  });
});

// CLAUDE.md, "Place names": English names over 16 characters go on two lines.
describe('breakName', () => {
  it('keeps names of 16 characters or fewer on one line', () => {
    expect(breakName('Kairakuen')).toBe('Kairakuen');
    expect(breakName('Kodomo no Kuni 16')).toBe('Kodomo no\nKuni 16'); // 17: breaks
    expect(breakName('Kasama Inari Jin')).toBe('Kasama Inari Jin'); // exactly 16
  });

  it('breaks at the space that makes the longer line shortest', () => {
    expect(breakName('Kitaibaraki Hydrangea Forest')).toBe('Kitaibaraki\nHydrangea Forest');
    expect(breakName('Water and Green Fureai Park')).toBe('Water and Green\nFureai Park');
    expect(breakName('Hitachi Seaside Park')).toBe('Hitachi\nSeaside Park');
  });

  it('puts the shorter line on top in a tie', () => {
    expect(breakName('Ryujin Suspension Bridge')).toBe('Ryujin\nSuspension Bridge');
  });

  it('breaks only at spaces', () => {
    expect(breakName('Kirakuyama Fureai-no-Oka')).toBe('Kirakuyama\nFureai-no-Oka');
    expect(breakName('Averyveryverylongname-with-hyphens')).toBe(
      'Averyveryverylongname-with-hyphens',
    );
  });
});
