// The New tab's files: a new place or festival YAML, or a new entry for sources.yaml, as text,
// from the form's values.
// Pure (no file access), so it's tested on its own; server.ts writes the result and runs the
// data check. Strings are written as JSON strings (valid double-quoted YAML), the same style
// as the files import-sheet.py made.

import { parse } from 'yaml';
import { festivalFile, placeFile, SCHEMA_VERSION, source } from '../../src/lib/schema.ts';

export const GEOCODE_PRECISIONS = ['lot', 'block', 'manual', 'approximate'] as const;

export interface NewPlace {
  id: string;
  enabled: boolean;
  name_ja: string;
  name_en: string;
  name_kana: string;
  prefecture: string;
  municipality: string;
  municipality_slug: string;
  address_ja: string;
  /** Google Maps share link (maps.app.goo.gl/…); empty = left out. */
  maps_url: string;
  lat: number;
  lng: number;
  geocode_precision: (typeof GEOCODE_PRECISIONS)[number];
  point_note: string;
  hours_ja: string;
  closed_ja: string;
  fee_ja: string;
  parking_ja: string;
  official_urls: string[];
  social_urls: string[];
}

export interface NewFestival {
  id: string;
  name_ja: string;
  name_en: string;
  place_ids: string[];
  planting_ids: string[];
  official_url: string;
  social_urls: string[];
  /** The first edition: its ID is `<id>-<year>`. */
  year: number;
  from: string;
  to: string;
  dates_announced: boolean;
}

const q = (s: string) => JSON.stringify(s);
const list = (xs: string[], quote: boolean) => `[${xs.map((x) => (quote ? q(x) : x)).join(', ')}]`;

/** `key: "value"` lines for the non-empty optional text fields. */
const optional = (pairs: [string, string][]) =>
  pairs.filter(([, v]) => v.trim()).map(([k, v]) => `${k}: ${q(v.trim())}`);

export function placeYaml(p: NewPlace): string {
  return (
    [
      `schema_version: ${SCHEMA_VERSION}`,
      `id: ${p.id}`,
      `enabled: ${p.enabled}`,
      `name_ja: ${q(p.name_ja.trim())}`,
      ...optional([
        ['name_en', p.name_en],
        ['name_kana', p.name_kana],
      ]),
      `prefecture: ${p.prefecture}`,
      `municipality: ${q(p.municipality.trim())}`,
      `municipality_slug: ${p.municipality_slug}`,
      ...optional([
        ['address_ja', p.address_ja],
        ['maps_url', p.maps_url],
      ]),
      `lat: ${p.lat}`,
      `lng: ${p.lng}`,
      `geocode_precision: ${p.geocode_precision}`,
      ...optional([
        ['point_note', p.point_note],
        ['hours_ja', p.hours_ja],
        ['closed_ja', p.closed_ja],
        ['fee_ja', p.fee_ja],
        ['parking_ja', p.parking_ja],
      ]),
      ...(p.official_urls.length ? [`official_urls: ${list(p.official_urls, true)}`] : []),
      ...(p.social_urls.length ? [`social_urls: ${list(p.social_urls, true)}`] : []),
    ].join('\n') + '\n'
  );
}

export function festivalYaml(f: NewFestival): string {
  const edition = [
    `  - id: ${f.id}-${f.year}`,
    ...(f.from ? [`    from: ${q(f.from)}`] : []),
    ...(f.to ? [`    to: ${q(f.to)}`] : []),
    `    dates_announced: ${f.dates_announced}`,
  ];
  return (
    [
      `schema_version: ${SCHEMA_VERSION}`,
      `id: ${f.id}`,
      `name_ja: ${q(f.name_ja.trim())}`,
      ...optional([['name_en', f.name_en]]),
      `place_ids: ${list(f.place_ids, false)}`,
      `planting_ids: ${list(f.planting_ids, false)}`,
      ...optional([['official_url', f.official_url]]),
      ...(f.social_urls.length ? [`social_urls: ${list(f.social_urls, true)}`] : []),
      'editions:',
      ...edition,
    ].join('\n') + '\n'
  );
}

export const VETTED = ['yes', 'partly', 'no'] as const;

export interface NewSource {
  id: string;
  name_ja: string;
  publisher: string;
  url: string;
  format: string;
  vetted: (typeof VETTED)[number];
  index: boolean;
  /** true: `fetch: browser` (a page built by JavaScript). */
  browser: boolean;
  planting_ids: string[];
  festival_ids: string[];
  illumination_ids: string[];
  editor_notes: string;
}

/** One `sources:` list entry, indented to go at the end of data/sources.yaml. */
export function sourceYaml(s: NewSource): string {
  const ids = (k: string, xs: string[]) => (xs.length ? [`${k}: ${list(xs, false)}`] : []);
  const lines = [
    `id: ${s.id}`,
    `name_ja: ${q(s.name_ja.trim())}`,
    ...optional([['publisher', s.publisher]]),
    `url: ${q(s.url.trim())}`,
    ...(s.index ? ['index: true'] : []),
    ...(s.browser ? ['fetch: browser'] : []),
    ...optional([['format', s.format]]),
    `vetted: ${q(s.vetted)}`,
    ...ids('planting_ids', s.planting_ids),
    ...ids('festival_ids', s.festival_ids),
    ...ids('illumination_ids', s.illumination_ids),
    ...optional([['editor_notes', s.editor_notes]]),
  ];
  return lines.map((l, i) => (i === 0 ? '  - ' : '    ') + l).join('\n') + '\n';
}

/** The schema's complaints about a generated file or source entry ([] = fine); the full data check runs after. */
export function schemaProblems(kind: 'place' | 'festival' | 'source', text: string): string[] {
  const value: unknown = parse(text);
  const r =
    kind === 'source'
      ? source.safeParse(Array.isArray(value) ? value[0] : value)
      : (kind === 'place' ? placeFile : festivalFile).safeParse(value);
  return r.success
    ? []
    : r.error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(file)'}: ${i.message}`);
}

/** "36.37, 140.45" (as copied from a map) → [lat, lng], or null. */
export function parseLatLng(text: string): [number, number] | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
