// Data schema: one definition used twice.
// 1. scripts/build-data.ts validates every file in data/ against the *File schemas.
// 2. The app imports the exported types (import type only, so zod isn't bundled).
// Objects are strict: an unknown or misspelt field fails the build instead of being ignored.

import { z } from 'zod';
import { SOCIAL_DOMAINS, socialPlatform } from './social.ts';

export const SCHEMA_VERSION = 1;

// ---------- primitives

export const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be a lowercase slug like "kairakuen-ume"');

/** ISO calendar date, e.g. "2027-02-22" (Japan time). Rejects impossible dates like 2027-02-30. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be an ISO date like "2027-02-22"')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'is not a real calendar date');

/** Month + third: "04-2" = mid-April (1 = 上旬, 2 = 中旬, 3 = 下旬). */
const monthThird = z.string().regex(/^(0[1-9]|1[0-2])-[123]$/, 'must be month-third like "04-2"');

/** Yearly fixed date, e.g. "12-31". */
const monthDay = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'must be MM-DD like "12-31"');

/** One link. A list where one URL belongs (`official_url`, the detail links, `maps_url`) fails
 *  with a message that says so, rather than zod's "expected string, received array". */
const url = z.url({
  error: (iss) => (Array.isArray(iss.input) ? 'must be one URL, not a list' : undefined),
});
/** The place's or organiser's own social media accounts (CLAUDE.md, "Social media"): profile URLs
 *  on a known platform only. Visitor links, never fetched. */
const socialUrls = z.array(
  url.refine((u) => socialPlatform(u) !== undefined, {
    message: `must be a social media profile on ${SOCIAL_DOMAINS.join(', ')}`,
  }),
);
/** A place's Google Maps link (CLAUDE.md, "Maps link"): a share link (maps.app.goo.gl) or a
 *  google.com / google.co.jp /maps address. Visitor link, never fetched. */
export function isGoogleMapsUrl(u: string): boolean {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'maps.app.goo.gl') return true;
  if (host === 'goo.gl' || host === 'google.com' || host === 'google.co.jp')
    return url.pathname.startsWith('/maps');
  return false;
}
const mapsUrl = url.refine(isGoogleMapsUrl, {
  message: 'must be a Google Maps link (maps.app.goo.gl/… or google.com/maps/…)',
});
const text = z.string().min(1);
const weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const dateRange = z.strictObject({ from: isoDate, to: isoDate });

// ---------- private fields
// Kept in data/ for R and the build checks; never written to the public JSON.
export const PRIVATE_KEYS = [
  'editor_notes',
  'raw_text',
  'geocode_precision',
  // Places: only enabled places reach the JSON, so the flag is always true there.
  'enabled',
  'point_note',
  'format',
  // Plantings: what a source's tree counts are out of (the watcher only).
  'tree_total',
  // Sources: who runs the page, R's hand check of it, and how the watcher fetches it.
  'publisher',
  'vetted',
  'index',
  'fetch',
  'schema_version',
  // Used only by the build: pin_photo becomes pin_src.
  'pin_photo',
  // CSV rows: statuses.csv `note` and `date_basis`, closures.csv `reason` and `source`.
  // Not shown in the app.
  'note',
  'date_basis',
  'reason',
  'source',
] as const;

const privateFields = {
  editor_notes: text.optional(),
};

// ---------- place files: data/places/<prefecture>/<municipality>/<place-id>.yaml

export const usualWindow = z.strictObject({ start: monthThird, end: monthThird });

/** The license of R's own photos. They carry no `credit`; every other license needs one. */
export const OWN_LICENSE = 'own';

const photoFields = {
  file: text,
  credit: text.optional(),
  license: text,
};

const creditRule = (p: { credit?: string; license: string }, ctx: z.RefinementCtx) => {
  if (p.license === OWN_LICENSE && p.credit !== undefined)
    ctx.addIssue({
      code: 'custom',
      path: ['credit'],
      message: `must be left out when license is "${OWN_LICENSE}"`,
    });
  if (p.license !== OWN_LICENSE && p.credit === undefined)
    ctx.addIssue({
      code: 'custom',
      path: ['credit'],
      message: `is required unless license is "${OWN_LICENSE}"`,
    });
};

export const photo = z.strictObject(photoFields).superRefine(creditRule);

const percent = z.number().min(0).max(100);

/**
 * A species close-up (file in photos/species/). Optional `crop` picks the square used for pins and
 * feature rows: `x`, `y` = its centre in % of the photo's width and height, `size` = its side in %
 * of the photo's shorter side. Without `crop`, the largest centred square is used.
 */
export const pinPhoto = z
  .strictObject({
    ...photoFields,
    crop: z.strictObject({ x: percent, y: percent, size: z.number().gt(0).max(100) }).optional(),
  })
  .superRefine(creditRule);

/**
 * An on-location photo of a place (file in photos/places/<prefecture>/<municipality>/<place-id>/). Optional `focus_y`: how
 * far down the photo the subject is, in %; its 2:1 strip is cut to keep it as near the middle
 * as the photo's edges allow. Without it, the middle (50).
 */
export const placePhoto = z
  .strictObject({ ...photoFields, focus_y: percent.optional() })
  .superRefine(creditRule);

export const planting = z.strictObject({
  id: slug,
  kind: z.enum(['bloom', 'foliage']),
  species: slug,
  species_variety: text.optional(),
  /** English mode (CLAUDE.md, \"bloom/foliage\"): R's translation; `false` = show no variety in
   *  English; left out = the Japanese variety, like every other `*_en`. */
  species_variety_en: z.union([text, z.literal(false)]).optional(),
  featured: z.boolean().optional(),
  windows: z.array(usualWindow).optional(),
  official_url: url.optional(),
  /**
   * How many trees a source's bloom counts are out of (弘道館: "55本" of ~500), for a count with no
   * total on the page. Private: the watcher turns counts into a share of the planting with it.
   */
  tree_total: z.number().int().positive().optional(),
  /** Pin image override when the species close-up doesn't fit (e.g. 河津桜). */
  pin_photo: pinPhoto.optional(),
  /** Place-specific photos, for the place page. */
  photos: z.array(photo).optional(),
  ...privateFields,
});

export const illuminationHours = z.strictObject({
  from: isoDate,
  to: isoDate,
  hours_ja: text,
  hours_en: text.optional(),
  note_ja: text.optional(),
  note_en: text.optional(),
});

export const illuminationEdition = z.strictObject({
  season: z.string().regex(/^\d{4}-\d{2}$/, 'must be a season like "2026-27"'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  dates_announced: z.boolean(),
  /** Never runs this season: シーズン外, 「今シーズンは中止」 (CLAUDE.md, "Cancelled"). */
  cancelled: z.literal(true).optional(),
  hours: z.array(illuminationHours).optional(),
  fee_ja: text.optional(),
  fee_en: text.optional(),
  /** A page with the full fees, linked as 詳細 after them (CLAUDE.md, "Detail links"). */
  fee_url: url.optional(),
  /** A page for this season. The place page's 紹介ページ while this edition is the active one,
   *  instead of the illumination's `official_url` (CLAUDE.md, "Place page"). */
  official_url: url.optional(),
  editor_notes: text.optional(),
});

export const illumination = z.strictObject({
  id: slug,
  kind: z.literal('illumination'),
  name_ja: text,
  name_en: text.optional(),
  /** A general page about the illumination: 紹介ページ when the active edition has none. */
  official_url: url.optional(),
  /** The illumination's own social media accounts, after 紹介ページ on its row
   *  (CLAUDE.md, "Social media"). Visitor links, never fetched. */
  social_urls: socialUrls.optional(),
  /** On-location photos, for the place page. Not the pin image: see
   *  ILLUMINATION_SPECIES (photos.ts). */
  photos: z.array(photo).optional(),
  editions: z.array(illuminationEdition).min(1),
});

export const closures = z.strictObject({
  /** The venue's calendar or closed-days page: shown as 詳細 on the 休業日 row. */
  source_url: url.optional(),
  valid_until: isoDate.optional(),
  weekly: z.array(weekday).optional(),
  fixed_dates: z.array(monthDay).optional(),
  dates_closed: z.array(isoDate).optional(),
  dates_open: z.array(isoDate).optional(),
  periods_open: z.array(dateRange).optional(),
});

export const placeFile = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  id: slug,
  /**
   * false: the place is left out of the site and the watcher, as if it didn't exist
   * (build-data.ts drops it and quietly prunes festivals, sources, statuses and closures
   * that point at it). Its ID stays reserved.
   */
  enabled: z.boolean(),
  name_ja: text,
  name_en: text.optional(),
  name_kana: text.optional(),
  prefecture: slug,
  municipality: text,
  municipality_slug: slug,
  address_ja: text.optional(),
  /** The place on Google Maps, shown as 地図 on the address row (CLAUDE.md, \"Maps link\"). */
  maps_url: mapsUrl.optional(),
  lat: z.number().min(20).max(46),
  lng: z.number().min(122).max(154),
  geocode_precision: z.enum(['lot', 'block', 'manual', 'approximate']),
  point_note: text.optional(),
  // Practical info: Japanese, plus R's English translation when there is one.
  hours_ja: text.optional(),
  hours_en: text.optional(),
  /** Detail link (CLAUDE.md, \"Detail links\"): the venue's hours page, 詳細 on the 営業時間 row. */
  hours_url: url.optional(),
  closed_ja: text.optional(),
  closed_en: text.optional(),
  fee_ja: text.optional(),
  fee_en: text.optional(),
  /** Detail links (CLAUDE.md, "Detail links"): a page with the full terms, shown as 詳細 at the
   *  end of the row. Visitor links, never fetched. */
  fee_url: url.optional(),
  parking_ja: text.optional(),
  parking_en: text.optional(),
  parking_url: url.optional(),
  /** CLAUDE.md, "Pets and disabled parking". Empty = not shown. */
  accessible_parking: z.boolean().optional(),
  pets: z.enum(['allowed', 'not_allowed']).optional(),
  /** Conditions on `pets` (リード着用, まつり期間中は不可), shown in brackets after it. */
  pets_note_ja: text.optional(),
  pets_note_en: text.optional(),
  pets_url: url.optional(),
  /** The venue's or organiser's own page, shown as 公式サイト in the link line at the end of
   *  施設情報 (CLAUDE.md, "Official links"). One URL, like every other official_url. */
  official_url: url.optional(),
  social_urls: socialUrls.optional(),
  /**
   * On-location photos of the place, files in photos/places/<prefecture>/<municipality>/<place-id>/. The place page shows them in
   * this order as a swipeable photo strip. Never a species close-up (CLAUDE.md, "Photos").
   */
  photos: z.array(placePhoto).optional(),
  closures: closures.optional(),
  plantings: z.array(planting).optional(),
  illuminations: z.array(illumination).optional(),
  ...privateFields,
});

// ---------- festival files: data/festivals/<prefecture>/<festival-id>.yaml

export const festivalEdition = z.strictObject({
  /** Ends in the edition's year (`mito-ume-matsuri-2027`); the build checks it. */
  id: slug,
  from: isoDate.optional(),
  to: isoDate.optional(),
  dates_announced: z.boolean(),
  /** Never runs: 中止 in the place page's イベント section (CLAUDE.md, "Cancelled"). */
  cancelled: z.literal(true).optional(),
  /** Pages for this year only. The place page shows these instead of the festival's
   *  `official_url` while this edition is the one shown (CLAUDE.md, "イベント / Events section"). */
  official_url: url.optional(),
  /** This year's hours, fees, parking and evening events. Each set (`_ja`, `_en`, `_url`) replaces
   *  the festival's while this edition is shown; the festival keeps only what holds every year. */
  hours_ja: text.optional(),
  hours_en: text.optional(),
  fee_ja: text.optional(),
  fee_en: text.optional(),
  fee_url: url.optional(),
  parking_ja: text.optional(),
  parking_en: text.optional(),
  parking_url: url.optional(),
  night_events_ja: text.optional(),
  night_events_en: text.optional(),
});

export const festivalFile = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  id: slug,
  name_ja: text,
  name_en: text.optional(),
  place_ids: z.array(slug).min(1),
  planting_ids: z.array(slug).min(1),
  hours_ja: text.optional(),
  hours_en: text.optional(),
  fee_ja: text.optional(),
  fee_en: text.optional(),
  fee_url: url.optional(),
  parking_ja: text.optional(),
  parking_en: text.optional(),
  parking_url: url.optional(),
  night_events_ja: text.optional(),
  night_events_en: text.optional(),
  official_url: url.optional(),
  social_urls: socialUrls.optional(),
  editions: z.array(festivalEdition).min(1),
  ...privateFields,
});

// ---------- data/sources.yaml, data/species.yaml

export const source = z.strictObject({
  id: slug,
  name_ja: text,
  /** Private: who runs the page (organisation or department), for R when it breaks. */
  publisher: text.optional(),
  url,
  /** Private: how the page reports, sent to the model as a hint (watcher/read-pages-llm.ts). */
  format: text.optional(),
  /** Whether R has confirmed by hand that the page carries everything listed below. Record only. */
  vetted: z.enum(['yes', 'partly', 'no']),
  /** The URL lists the pages that carry the status (CLAUDE.md, "Index sources"). */
  index: z.boolean().optional(),
  /** `browser`: the page is built by JavaScript, so the watcher uses a headless browser. */
  fetch: z.enum(['browser']).optional(),
  // What the source covers: each optional, at least one non-empty (checked in build-data).
  planting_ids: z.array(slug).optional(),
  festival_ids: z.array(slug).optional(),
  illumination_ids: z.array(slug).optional(),
  editor_notes: text.optional(),
});

export const sourcesFile = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  sources: z.array(source),
});

export const species = z.strictObject({
  id: slug,
  kind: z.enum(['bloom', 'foliage', 'illumination']),
  /**
   * Days of 咲き始め (色づき始め for leaves) shown before the usual window when there's no report.
   * Required for bloom and foliage, absent for the illumination entry (checked in build-data).
   */
  starting_days: z.number().int().min(0).max(60).optional(),
  /** Close-up used as the pin image for this species' plantings (the illumination entry: for every
   *  illumination). Never in a place's photo strip. */
  pin_photo: pinPhoto.optional(),
  name_ja: text,
  name_en: text,
});

export const speciesFile = z.strictObject({
  schema_version: z.literal(SCHEMA_VERSION),
  species: z.array(species).min(1),
});

// ---------- data/statuses.csv, data/closures.csv (one row each)

const optionalText = z
  .string()
  .transform((s) => (s.trim() === '' ? undefined : s.trim()))
  .pipe(text.optional());

// Where a status row's `date` came from, in order of preference. Required on reports
// (official / admin / user), empty on forecast and usual rows (checked in build-data).
export const DATE_BASES = ['as_of', 'published', 'fetched'] as const;

export const statusRow = z.strictObject({
  planting_id: slug,
  date: isoDate,
  date_basis: z
    .string()
    .transform((s) => (s.trim() === '' ? undefined : s.trim()))
    .pipe(z.enum(DATE_BASES).optional()),
  level: z.coerce.number().int().min(0).max(4),
  kind: z.enum(['official', 'admin', 'user', 'forecast', 'usual']),
  source_id: optionalText,
  raw_text: optionalText,
  detail: optionalText,
  note: optionalText,
});

export const closureRow = z.strictObject({
  place_id: slug,
  date: isoDate,
  reason: optionalText,
  source: optionalText,
});

// ---------- types

export type PlaceFile = z.infer<typeof placeFile>;
export type FestivalFile = z.infer<typeof festivalFile>;
export type Source = z.infer<typeof source>;
export type Species = z.infer<typeof species>;
export type StatusRow = z.infer<typeof statusRow>;
export type ClosureRow = z.infer<typeof closureRow>;
export type Planting = z.infer<typeof planting>;
export type Illumination = z.infer<typeof illumination>;
export type Closures = z.infer<typeof closures>;

// Public output (public/data/places.json): the same shapes minus PRIVATE_KEYS,
// with statuses and one-off closures attached to what they belong to.

type Public<T> = T extends readonly (infer U)[]
  ? Public<U>[]
  : T extends object
    ? { [K in keyof T as K extends (typeof PRIVATE_KEYS)[number] ? never : K]: Public<T[K]> }
    : T;

export type PublicStatus = Public<StatusRow>;
export type PublicPlanting = Public<Planting> & {
  statuses: PublicStatus[];
  /** Copied from the planting's species by build-data. */
  starting_days: number;
  /** URL of the resized pin square (planting override, else species close-up); none → placeholder. */
  pin_src?: string;
};
export type PublicPlace = Omit<
  Public<PlaceFile>,
  'plantings' | 'illuminations' | 'municipality_slug' | 'photos'
> & {
  plantings: PublicPlanting[];
  /**
   * The place's `photos` in order, each cut by build-data to a HEADER_ASPECT strip around its own
   * focus_y (`src`: its URL). The place page shows them as a swipeable strip with each
   * one's credit (none for R's own photos); `license` stays in the YAML (R's record) and isn't
   * published.
   */
  photos?: { src: string; credit?: string }[];
  illuminations: (Public<Illumination> & {
    /** URL of the illumination pin square (ILLUMINATION_SPECIES' close-up); none → placeholder. */
    pin_src?: string;
  })[];
  one_off_closures: Public<Omit<ClosureRow, 'place_id'>>[];
  festival_ids: string[];
};
export type PublicFestival = Public<FestivalFile>;
export type PublicSource = Public<Source>;

export interface PublicData {
  schema_version: number;
  species: Species[];
  places: PublicPlace[];
  festivals: PublicFestival[];
  sources: PublicSource[];
}
