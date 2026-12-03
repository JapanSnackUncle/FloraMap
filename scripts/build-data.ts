// data/ (YAML + CSV) -> public/data/places.json, photos/species/ -> public/photos/pins/,
// photos/places/ -> public/photos/places/
//
//   node scripts/build-data.ts           validate and write the JSON and pin photos
//   node scripts/build-data.ts --check   validate only
//
// Every problem is listed with its file and field; any problem fails the build,
// so bad data never reaches the site. Warnings are listed too but don't fail it.
// Private fields (schema.PRIVATE_KEYS) are stripped from the output. Stages are
// decided in the browser; the only date logic here is which season a status row
// belongs to, taken from status.ts (windowForDate) so there is one definition.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import {
  closureRow,
  festivalFile,
  placeFile,
  PRIVATE_KEYS,
  SCHEMA_VERSION,
  sourcesFile,
  speciesFile,
  statusRow,
  type ClosureRow,
  type FestivalFile,
  type PlaceFile,
  type PublicData,
  type PublicPlace,
  type Source,
  type Species,
  type StatusRow,
} from '../src/lib/schema.ts';
import { ILLUMINATION_SPECIES, isSpeciesPhotoName } from '../src/lib/photos.ts';
import {
  DEFAULT_STARTING_DAYS,
  editionYear,
  seasonOf,
  windowForDate,
  windowInstances,
} from '../src/lib/status.ts';
import {
  HEADER_URL_DIR,
  PIN_URL_DIR,
  photoFileName,
  writePhotos,
  type PhotoJob,
} from './pin-photos.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = join(ROOT, 'data');
export const OUT_FILE = join(ROOT, 'public', 'data', 'places.json');
export const PIN_OUT_DIR = join(ROOT, 'public', 'photos', 'pins');
export const HEADER_OUT_DIR = join(ROOT, 'public', 'photos', 'places');

export const STATUS_COLUMNS = [
  'planting_id',
  'date',
  'date_basis',
  'level',
  'kind',
  'source_id',
  'raw_text',
  'detail',
  'note',
];
const CLOSURE_COLUMNS = ['place_id', 'date', 'reason', 'source'];

export interface DataDocs {
  species: Species[];
  sources: Source[];
  places: PlaceFile[];
  festivals: FestivalFile[];
}

export interface BuildResult {
  data: PublicData | null;
  errors: string[];
  /** Problems that don't fail the build (a status row outside every season). */
  warnings: string[];
  /**
   * The validated files, private fields included (sources' `index` and `fetch`): what the
   * watcher schedules from. Null when there are errors.
   */
  docs: DataDocs | null;
  /** Pin squares to make from photos/species/ (see pin-photos.ts). */
  pinJobs: PhotoJob[];
  /** Place photo strips to make from photos/places/ (every photo of every place). */
  headerJobs: PhotoJob[];
}

export function buildData(
  dataDir: string = DATA_DIR,
  pinPhotoDir: string = join(dataDir, '..', 'photos', 'species'),
  placePhotoDir: string = join(dataDir, '..', 'photos', 'places'),
): BuildResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const rel = (p: string) => relative(dataDir, p).split(sep).join('/');
  const err = (file: string, msg: string) => errors.push(`${file}: ${msg}`);

  function validate<T extends z.ZodType>(
    file: string,
    schema: T,
    value: unknown,
  ): z.infer<T> | null {
    const r = schema.safeParse(value);
    if (r.success) return r.data;
    for (const issue of r.error.issues) {
      const at = issue.path.length ? issue.path.join('.') : '(file)';
      err(file, `${at}: ${issue.message}`);
    }
    return null;
  }

  function readYaml(path: string): unknown {
    try {
      return parseYaml(readFileSync(path, 'utf8'));
    } catch (e) {
      err(rel(path), `YAML error: ${(e as Error).message.split('\n')[0]}`);
      return undefined;
    }
  }

  function readCsv<T extends z.ZodType>(name: string, columns: string[], schema: T): z.infer<T>[] {
    const path = join(dataDir, name);
    let rows: string[][];
    try {
      rows = parseCsv(readFileSync(path, 'utf8'));
    } catch (e) {
      err(name, (e as Error).message);
      return [];
    }
    const header = rows.shift() ?? [];
    if (header.join(',') !== columns.join(',')) {
      err(name, `header must be exactly: ${columns.join(',')}`);
      return [];
    }
    const out: z.infer<T>[] = [];
    rows.forEach((cells, i) => {
      if (cells.length === 1 && cells[0] === '') return; // blank line
      const line = i + 2;
      if (cells.length !== columns.length) {
        err(name, `line ${line}: expected ${columns.length} columns, got ${cells.length}`);
        return;
      }
      const row = Object.fromEntries(columns.map((c, j) => [c, cells[j]]));
      const parsed = validate(`${name} line ${line}`, schema, row);
      if (parsed) out.push(parsed);
    });
    return out;
  }

  // ---------- read and validate each file on its own

  const speciesDoc = validate('species.yaml', speciesFile, readYaml(join(dataDir, 'species.yaml')));
  const sourcesDoc = validate('sources.yaml', sourcesFile, readYaml(join(dataDir, 'sources.yaml')));

  const places: { file: string; doc: PlaceFile }[] = [];
  for (const path of yamlFiles(join(dataDir, 'places'))) {
    const doc = validate(rel(path), placeFile, readYaml(path));
    if (doc) places.push({ file: rel(path), doc });
  }
  const festivals: { file: string; doc: FestivalFile }[] = [];
  for (const path of yamlFiles(join(dataDir, 'festivals'))) {
    const doc = validate(rel(path), festivalFile, readYaml(path));
    if (doc) festivals.push({ file: rel(path), doc });
  }
  const statuses: StatusRow[] = readCsv('statuses.csv', STATUS_COLUMNS, statusRow);
  const oneOffClosures: ClosureRow[] = readCsv('closures.csv', CLOSURE_COLUMNS, closureRow);

  /**
   * An illumination edition's lighting hours rows: inside the edition, and nesting
   * (the shorter one applies) but never partly overlapping or repeating the same dates.
   */
  const checkHours = (
    file: string,
    where: string,
    ed: { from?: string; to?: string; hours?: { from: string; to: string }[] },
  ) => {
    const hrs = ed.hours ?? [];
    for (const h of hrs) {
      if (h.from > h.to) err(file, `${where}: hours ${h.from}–${h.to} run backwards`);
      if (ed.from && ed.to && (h.from < ed.from || h.to > ed.to))
        err(file, `${where}: hours ${h.from}–${h.to} fall outside the edition ${ed.from}–${ed.to}`);
    }
    hrs.forEach((a, i) =>
      hrs.slice(i + 1).forEach((b) => {
        const overlap = a.from <= b.to && b.from <= a.to;
        const aInB = b.from <= a.from && a.to <= b.to;
        const bInA = a.from <= b.from && b.to <= a.to;
        if (overlap && aInB === bInA)
          err(
            file,
            `${where}: hours ${a.from}–${a.to} and ${b.from}–${b.to} ${aInB ? 'repeat the same dates' : 'partly overlap'} (rows may only nest one inside another)`,
          );
      }),
    );
  };

  // ---------- ranges: public Japanese text uses 〜 (CLAUDE.md, Bilingual fields)

  for (const [file, doc] of [
    ['species.yaml', speciesDoc],
    ['sources.yaml', sourcesDoc],
    ...places.map((p) => [p.file, p.doc] as const),
    ...festivals.map((f) => [f.file, f.doc] as const),
  ] as const) {
    for (const [at, text] of jaTexts(doc)) {
      if (RANGE_DASH.test(text))
        err(file, `${at}: write ranges with 〜, not –, —, ~ or ～ ("${text}")`);
    }
  }

  // ---------- IDs: unique, and every reference resolves

  const unique = (kind: string, items: { id: string; file: string }[]) => {
    const seen = new Map<string, string>();
    for (const { id, file } of items) {
      const first = seen.get(id);
      if (first) err(file, `duplicate ${kind} id "${id}" (also in ${first})`);
      else seen.set(id, file);
    }
    return new Set(seen.keys());
  };

  const speciesIds = unique(
    'species',
    (speciesDoc?.species ?? []).map((s) => ({ id: s.id, file: 'species.yaml' })),
  );
  const placeIds = unique(
    'place',
    places.map(({ file, doc }) => ({ id: doc.id, file })),
  );
  const plantingPlace = new Map<string, string>();
  const featureIds = unique(
    'planting/illumination',
    places.flatMap(({ file, doc }) => [
      ...(doc.plantings ?? []).map((p) => {
        plantingPlace.set(p.id, doc.id);
        return { id: p.id, file };
      }),
      ...(doc.illuminations ?? []).map((il) => ({ id: il.id, file })),
    ]),
  );
  const festivalIds = unique(
    'festival',
    festivals.map(({ file, doc }) => ({ id: doc.id, file })),
  );
  unique(
    'festival edition',
    festivals.flatMap(({ file, doc }) => doc.editions.map((e) => ({ id: e.id, file }))),
  );
  const sourceIds = unique(
    'source',
    (sourcesDoc?.sources ?? []).map((s) => ({ id: s.id, file: 'sources.yaml' })),
  );
  const plantingIds = new Set([...plantingPlace.keys()].filter((id) => featureIds.has(id)));

  // ---------- ID naming rules (CLAUDE.md, "IDs"), the parts code can check: forms that stay
  // true whatever is added later. Run before disabled places drop out: their IDs are reserved too.

  for (const { file, doc } of places) {
    for (const p of doc.plantings ?? [])
      if (!p.id.startsWith(`${doc.id}-`))
        err(file, `planting ${p.id}: the ID must be "${doc.id}-<species or variety>"`);
    for (const il of doc.illuminations ?? [])
      if (!il.id.startsWith(`${doc.id}-`) || !il.id.endsWith('-illumination'))
        err(file, `illumination ${il.id}: the ID must be "${doc.id}-illumination"`);
  }

  // ---------- disabled places (`enabled: false`): from here on, as if they didn't exist.
  // Their file is schema-checked above and their IDs stay reserved (the uniqueness checks
  // ran over every file); everything else drops out quietly: their status and closure rows,
  // their IDs in festivals and sources, and any festival or source left covering nothing.

  const disabledPlaces = places.filter(({ doc }) => !doc.enabled).map(({ doc }) => doc);
  const gonePlaces = new Set(disabledPlaces.map((d) => d.id));
  const goneFeatures = new Set(
    disabledPlaces.flatMap((d) => [
      ...(d.plantings ?? []).map((p) => p.id),
      ...(d.illuminations ?? []).map((il) => il.id),
    ]),
  );
  const drop = <T>(list: T[], gone: (x: T) => boolean) => {
    for (let i = list.length - 1; i >= 0; i--) if (gone(list[i]!)) list.splice(i, 1);
  };
  drop(places, ({ doc }) => !doc.enabled);
  for (const id of gonePlaces) placeIds.delete(id);
  for (const id of goneFeatures) {
    featureIds.delete(id);
    plantingIds.delete(id);
    plantingPlace.delete(id);
  }
  const goneFestivals = new Set<string>();
  for (const f of festivals) {
    f.doc.place_ids = f.doc.place_ids.filter((id) => !gonePlaces.has(id));
    f.doc.planting_ids = f.doc.planting_ids.filter((id) => !goneFeatures.has(id));
    if (!f.doc.place_ids.length || !f.doc.planting_ids.length) goneFestivals.add(f.doc.id);
  }
  drop(festivals, ({ doc }) => goneFestivals.has(doc.id));
  for (const id of goneFestivals) festivalIds.delete(id);
  const goneSources = new Set<string>();
  if (sourcesDoc) {
    for (const s of sourcesDoc.sources) {
      const keep = (ids: string[] | undefined, gone: Set<string>) => {
        const left = ids?.filter((id) => !gone.has(id));
        return left?.length ? left : undefined;
      };
      const before = [s.planting_ids, s.festival_ids, s.illumination_ids].some((l) => l?.length);
      s.planting_ids = keep(s.planting_ids, goneFeatures);
      s.illumination_ids = keep(s.illumination_ids, goneFeatures);
      s.festival_ids = keep(s.festival_ids, goneFestivals);
      const after = [s.planting_ids, s.festival_ids, s.illumination_ids].some((l) => l?.length);
      if (before && !after) goneSources.add(s.id);
    }
    sourcesDoc.sources = sourcesDoc.sources.filter((s) => !goneSources.has(s.id));
    for (const id of goneSources) sourceIds.delete(id);
  }
  drop(statuses, (s) => goneFeatures.has(s.planting_id) || goneSources.has(s.source_id ?? ''));
  drop(oneOffClosures, (c) => gonePlaces.has(c.place_id));

  // ---------- pin photos: every pin_photo file must exist in photos/species/

  const pinJobs = new Map<string, PhotoJob>();
  /** URL of a pin_photo's square, or undefined (and an error) if its file is missing. */
  function pinSrc(
    p: { file: string; crop?: PhotoJob['crop'] } | undefined,
    file: string,
    id: string,
  ): string | undefined {
    if (!p) return undefined;
    const source = join(pinPhotoDir, p.file);
    if (!existsSync(source)) {
      err(file, `${id}: pin_photo "${p.file}" not found in photos/species/`);
      return undefined;
    }
    const out = photoFileName(source, 'pin', { crop: p.crop });
    if (!pinJobs.has(out))
      pinJobs.set(out, { source, shape: 'pin', crop: p.crop, out, where: `${file}: ${id}` });
    return `${PIN_URL_DIR}/${out}`;
  }
  const speciesPinSrc = new Map<string, string | undefined>();
  for (const s of speciesDoc?.species ?? []) {
    if (s.pin_photo && !isSpeciesPhotoName(s.id, s.pin_photo.file))
      err(
        'species.yaml',
        `${s.id}: pin_photo file must be named after the species ("${s.id}.jpg", .jpeg, .png or .webp), not "${s.pin_photo.file}"`,
      );
    speciesPinSrc.set(s.id, pinSrc(s.pin_photo, 'species.yaml', s.id));
    // The illumination entry only carries the illuminations' pin photo (schema.ts).
    if ((s.kind === 'illumination') !== (s.id === ILLUMINATION_SPECIES))
      err(
        'species.yaml',
        `${s.id}: only "${ILLUMINATION_SPECIES}" may have, and it must have, kind illumination`,
      );
    if (s.kind === 'illumination' && s.starting_days !== undefined)
      err('species.yaml', `${s.id}: an illumination has no starting_days`);
    if (s.kind !== 'illumination' && s.starting_days === undefined)
      err('species.yaml', `${s.id}: starting_days is required`);
  }
  const illuminationPinSrc = speciesPinSrc.get(ILLUMINATION_SPECIES);

  // ---------- places

  const muniSlugs = new Map<string, { slug: string; file: string }>();
  for (const { file, doc } of places) {
    const parts = file.split('/');
    if (parts.length !== 4 || parts[0] !== 'places') {
      err(file, 'must be at places/<prefecture>/<municipality>/<place-id>.yaml');
    } else {
      if (parts[1] !== doc.prefecture)
        err(file, `folder "${parts[1]}" but prefecture is "${doc.prefecture}"`);
      if (parts[2] !== doc.municipality_slug)
        err(file, `folder "${parts[2]}" but municipality_slug is "${doc.municipality_slug}"`);
      if (parts[3] !== `${doc.id}.yaml`)
        err(file, `file name must be "${doc.id}.yaml" to match the id`);
    }
    const known = muniSlugs.get(doc.municipality);
    if (known && known.slug !== doc.municipality_slug)
      err(
        file,
        `municipality ${doc.municipality} is "${known.slug}" in ${known.file} but "${doc.municipality_slug}" here`,
      );
    else muniSlugs.set(doc.municipality, { slug: doc.municipality_slug, file });

    // A pets note qualifies the pets value; on its own it would show under no answer.
    if ((doc.pets_note_ja || doc.pets_note_en) && !doc.pets)
      err(file, 'pets_note_ja/pets_note_en need pets (allowed or not_allowed)');
    if (doc.pets_note_en && !doc.pets_note_ja)
      err(file, 'pets_note_en needs pets_note_ja (English is R’s translation of it)');
    if (doc.pets_url && !doc.pets) err(file, 'pets_url needs pets (allowed or not_allowed)');

    for (const p of doc.plantings ?? []) {
      if (p.species_variety_en !== undefined && !p.species_variety)
        err(file, `planting ${p.id}: species_variety_en needs species_variety`);
      if (speciesDoc && !speciesIds.has(p.species))
        err(file, `planting ${p.id}: unknown species "${p.species}"`);
      if (p.species === ILLUMINATION_SPECIES)
        err(file, `planting ${p.id}: "${ILLUMINATION_SPECIES}" is not a species for plantings`);
    }
    for (const il of doc.illuminations ?? []) {
      for (const ed of il.editions) {
        const where = `illumination ${il.id} ${ed.season}`;
        if (ed.dates_announced && !(ed.from && ed.to))
          err(file, `${where}: dates_announced is true but from/to are missing`);
        if (Boolean(ed.from) !== Boolean(ed.to))
          err(file, `${where}: give both from and to, or neither`);
        if (ed.from && ed.to && ed.from > ed.to)
          err(file, `${where}: from ${ed.from} is after to ${ed.to}`);
        checkHours(file, where, ed);
      }
    }
    for (const r of doc.closures?.periods_open ?? []) {
      if (r.from > r.to) err(file, `closures.periods_open ${r.from}–${r.to} runs backwards`);
    }
  }

  // ---------- festivals

  for (const { file, doc } of festivals) {
    const parts = file.split('/');
    const prefs = new Set(
      doc.place_ids
        .map((id) => places.find((p) => p.doc.id === id)?.doc.prefecture)
        .filter(Boolean),
    );
    if (parts.length !== 3 || parts[0] !== 'festivals')
      err(file, 'must be at festivals/<prefecture>/<festival-id>.yaml');
    else {
      if (parts[2] !== `${doc.id}.yaml`)
        err(file, `file name must be "${doc.id}.yaml" to match the id`);
      for (const pref of prefs)
        if (pref !== parts[1]) err(file, `folder "${parts[1]}" but its places are in "${pref}"`);
    }
    // Year-specific details go on the edition, so they can't outlive their year (CLAUDE.md,
    // "イベント / Events section").
    for (const key of FESTIVAL_YEARLESS) {
      const text = doc[key];
      if (text && YEAR.test(text))
        err(file, `${key}: names a year ("${text}"): put this year's details on its edition`);
    }
    for (const id of doc.place_ids)
      if (!placeIds.has(id)) err(file, `place_ids: unknown place "${id}"`);
    for (const id of doc.planting_ids) {
      if (!plantingIds.has(id)) err(file, `planting_ids: unknown planting "${id}"`);
      else if (!doc.place_ids.includes(plantingPlace.get(id)!))
        err(file, `planting_ids: "${id}" is at ${plantingPlace.get(id)}, which isn't in place_ids`);
    }
    for (const ed of doc.editions) {
      if (ed.dates_announced && !(ed.from && ed.to))
        err(file, `edition ${ed.id}: dates_announced is true but from/to are missing`);
      if (Boolean(ed.from) !== Boolean(ed.to))
        err(file, `edition ${ed.id}: give both from and to, or neither`);
      if (ed.from && ed.to && ed.from > ed.to)
        err(file, `edition ${ed.id}: from ${ed.from} is after to ${ed.to}`);
      // The year in 「2027年は中止」 comes from the ID (CLAUDE.md, "Festival edition IDs").
      const year = editionYear(ed.id);
      if (year === undefined) err(file, `edition ${ed.id}: the ID must end in its year (-2027)`);
      else if (ed.from && +ed.from.slice(0, 4) !== year)
        err(file, `edition ${ed.id}: the ID says ${year} but from is ${ed.from}`);
    }
  }

  // ---------- sources, statuses, one-off closures

  const illuminationIds = new Set([...featureIds].filter((id) => !plantingIds.has(id)));
  for (const s of sourcesDoc?.sources ?? []) {
    const lists = [
      ['planting', s.planting_ids, plantingIds],
      ['festival', s.festival_ids, festivalIds],
      ['illumination', s.illumination_ids, illuminationIds],
    ] as const;
    if (lists.every(([, ids]) => !ids?.length))
      err(
        'sources.yaml',
        `${s.id}: covers nothing (needs planting_ids, festival_ids or illumination_ids)`,
      );
    for (const [what, ids, known] of lists) {
      const seen = new Set<string>();
      for (const id of ids ?? []) {
        if (seen.has(id)) err('sources.yaml', `${s.id}: ${what} "${id}" listed twice`);
        seen.add(id);
        if (!known.has(id)) err('sources.yaml', `${s.id}: unknown ${what} "${id}"`);
      }
    }
  }
  statuses.forEach((s, i) => {
    const where = `statuses.csv row ${i + 1} (${s.planting_id} ${s.date})`;
    if (!plantingIds.has(s.planting_id)) err(where, `unknown planting "${s.planting_id}"`);
    if (s.source_id && !sourceIds.has(s.source_id)) err(where, `unknown source "${s.source_id}"`);
    if (s.kind === 'official' && !s.source_id) err(where, 'official rows need a source_id');
    const isReport = s.kind === 'official' || s.kind === 'admin' || s.kind === 'user';
    if (isReport && !s.date_basis)
      err(where, `${s.kind} rows need a date_basis (as_of, published or fetched)`);
    if (!isReport && s.date_basis) err(where, `${s.kind} rows take no date_basis`);
  });

  // ---------- statuses against seasons (A4). Which season a row belongs to is status.ts's
  // windowForDate, the same function the app uses. A row outside every season is kept but
  // never used (warning); a report lower than an earlier report in the same season would be
  // hidden by "never backwards", so it's almost always a misread (failure).

  const plantingById = new Map(
    places.flatMap(({ doc }) => (doc.plantings ?? []).map((p) => [p.id, p] as const)),
  );
  const startingDays = new Map(
    (speciesDoc?.species ?? []).map((s) => [s.id, s.starting_days ?? DEFAULT_STARTING_DAYS]),
  );
  const highest = new Map<string, { level: number; date: string }>(); // planting + window start
  statuses
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.date.localeCompare(b.s.date) || a.i - b.i) // same date: CSV order
    .forEach(({ s, i }) => {
      const p = plantingById.get(s.planting_id);
      if (!p) return; // already an error above
      const where = `statuses.csv row ${i + 1} (${s.planting_id} ${s.date})`;
      const days = startingDays.get(p.species) ?? DEFAULT_STARTING_DAYS;
      const w = windowForDate(p, s.date, days);
      if (!w) {
        const next = windowInstances(p, s.date)
          .map((x) => seasonOf(x, days))
          .find((x) => x.from > s.date);
        warnings.push(
          `${where}: outside every season of this planting, saved but not used` +
            (next ? ` (next season opens ${next.from})` : ''),
        );
        return;
      }
      if (!['official', 'admin', 'user'].includes(s.kind)) return;
      const key = `${p.id} ${w.start}`;
      const top = highest.get(key);
      if (top && s.level < top.level)
        err(
          where,
          `level ${s.level} is lower than level ${top.level} reported on ${top.date} in the same season (never backwards: fix or delete the wrong row)`,
        );
      else if (!top || s.level > top.level) highest.set(key, { level: s.level, date: s.date });
    });
  oneOffClosures.forEach((c, i) => {
    if (!placeIds.has(c.place_id))
      err(`closures.csv row ${i + 1}`, `unknown place "${c.place_id}"`);
  });

  const plantingPinSrc = new Map<string, string | undefined>();
  for (const { file, doc } of places)
    for (const p of doc.plantings ?? [])
      plantingPinSrc.set(p.id, pinSrc(p.pin_photo, file, p.id) ?? speciesPinSrc.get(p.species));

  // ---------- place photo folders: photos/places/<prefecture>/<municipality>/<place-id>/,
  // the same path as the place's YAML. A folder that matches no place (left behind when a
  // place moved municipality, or a typo) fails the build.

  const photoFolder = (doc: PlaceFile) => `${doc.prefecture}/${doc.municipality_slug}/${doc.id}`;
  // A disabled place keeps its photo folder (ready for when it's enabled again).
  const expectedFolders = new Set(
    [...places.map(({ doc }) => doc), ...disabledPlaces].map(photoFolder),
  );
  for (const folder of subfolders(placePhotoDir, 3))
    if (!expectedFolders.has(folder))
      err(
        `photos/places/${folder}/`,
        'no place at this path (must be photos/places/<prefecture>/<municipality>/<place-id>/, matching data/places/)',
      );

  // ---------- place photos: every photo in a place's `photos`, cut to a HEADER_ASPECT strip
  // around its own focus_y (the place page's swipeable strip; the first shows first)

  const headerJobs: PhotoJob[] = [];
  const stripPhotos = new Map<string, PublicPlace['photos']>();
  for (const { file, doc } of places) {
    const list: NonNullable<PublicPlace['photos']> = [];
    for (const photo of doc.photos ?? []) {
      const source = join(placePhotoDir, photoFolder(doc), photo.file);
      if (!existsSync(source)) {
        err(file, `photo "${photo.file}" not found in photos/places/${photoFolder(doc)}/`);
        continue;
      }
      const out = photoFileName(source, 'header', { focusY: photo.focus_y });
      headerJobs.push({ source, shape: 'header', focusY: photo.focus_y, out, where: file });
      list.push({
        src: `${HEADER_URL_DIR}/${out}`,
        ...(photo.credit === undefined ? {} : { credit: photo.credit }),
      });
    }
    if (list.length) stripPhotos.set(doc.id, list);
  }

  if (errors.length || !speciesDoc || !sourcesDoc)
    return { data: null, errors, warnings, docs: null, pinJobs: [], headerJobs: [] };

  // ---------- assemble the public JSON

  const festivalIdsByPlace = new Map<string, string[]>();
  for (const { doc } of festivals)
    for (const id of doc.place_ids)
      festivalIdsByPlace.set(id, [...(festivalIdsByPlace.get(id) ?? []), doc.id]);

  const byDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date);
  const speciesById = new Map(speciesDoc.species.map((s) => [s.id, s]));

  const publicPlaces = places
    .map(({ doc }) => {
      const {
        municipality_slug: _slug,
        photos: _photos,
        plantings = [],
        illuminations = [],
        ...rest
      } = doc;
      void _slug;
      void _photos;
      return stripPrivate({
        ...rest,
        photos: stripPhotos.get(doc.id),
        plantings: plantings.map((p) => ({
          ...p,
          starting_days: speciesById.get(p.species)!.starting_days!,
          pin_src: plantingPinSrc.get(p.id),
          statuses: statuses.filter((s) => s.planting_id === p.id).sort(byDate),
        })),
        illuminations: illuminations.map((il) => ({ ...il, pin_src: illuminationPinSrc })),
        one_off_closures: oneOffClosures
          .filter((c) => c.place_id === doc.id)
          .sort(byDate)
          .map(({ place_id: _p, ...c }) => (void _p, c)),
        festival_ids: (festivalIdsByPlace.get(doc.id) ?? []).sort(),
      }) as PublicPlace;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const data = stripPrivate({
    schema_version: SCHEMA_VERSION,
    species: speciesDoc.species,
    places: publicPlaces,
    festivals: festivals.map((f) => f.doc).sort((a, b) => a.id.localeCompare(b.id)),
    sources: sourcesDoc.sources,
  }) as PublicData;
  // stripPrivate removes schema_version everywhere; put the top-level one back.
  data.schema_version = SCHEMA_VERSION;

  const docs: DataDocs = {
    species: speciesDoc.species,
    sources: sourcesDoc.sources,
    places: places.map((p) => p.doc),
    festivals: festivals.map((f) => f.doc),
  };
  return { data, errors, warnings, docs, pinJobs: [...pinJobs.values()], headerJobs };
}

// ---------- helpers

/**
 * Folders exactly `depth` levels below `dir`, as "a/b/c" paths, plus any shallower folder
 * that has no subfolders (a dead end that can't be a valid path). Files are ignored.
 */
function subfolders(dir: string, depth: number, prefix = ''): string[] {
  let names: string[];
  try {
    names = readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());
  } catch {
    return [];
  }
  if (depth === 0) return [prefix];
  if (names.length === 0) return prefix ? [prefix] : [];
  return names.flatMap((n) => subfolders(join(dir, n), depth - 1, prefix ? `${prefix}/${n}` : n));
}

function yamlFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return yamlFiles(p);
      return name.endsWith('.yaml') || name.endsWith('.yml') ? [p] : [];
    })
    .sort();
}

const PRIVATE = new Set<string>(PRIVATE_KEYS);

/** Characters that mustn't stand for a range in public `*_ja` text. */
const RANGE_DASH = /[–—~～]/;
/** A year as dates are written (2026年, 2026: , 2026-04-14, 2026/4), not an amount like 2000円. */
const YEAR = /(?<!\d)20\d\d(?=年|[-/:.])/;
/** Festival-level text that must hold every year. */
const FESTIVAL_YEARLESS = [
  'hours_ja',
  'hours_en',
  'fee_ja',
  'fee_en',
  'parking_ja',
  'parking_en',
  'night_events_ja',
  'night_events_en',
] as const;

/** Every public `*_ja` string in a parsed file, with its path (e.g. "illuminations.0.name_ja"). */
function jaTexts(value: unknown, at = ''): [string, string][] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]): [string, string][] => {
    const path = at ? `${at}.${k}` : k;
    if (PRIVATE.has(k)) return [];
    if (typeof v === 'string') return k.endsWith('_ja') ? [[path, v]] : [];
    return jaTexts(v, path);
  });
}

/** Deep copy without private keys or undefined values. */
export function stripPrivate(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPrivate);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => !PRIVATE.has(k) && v !== undefined)
        .map(([k, v]) => [k, stripPrivate(v)]),
    );
  }
  return value;
}

/** Minimal RFC 4180 CSV: commas, double-quoted fields, "" escapes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, ''); // drop a byte-order mark (Excel adds one)
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      if (field !== '') throw new Error(`stray quote in an unquoted field near character ${i}`);
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('unclosed quote');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ---------- command line

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checkOnly = process.argv.includes('--check');
  const { data, errors: dataErrors, warnings, pinJobs, headerJobs } = buildData();
  if (warnings.length) {
    console.warn(`${warnings.length} warning${warnings.length === 1 ? '' : 's'} (not failing)\n`);
    for (const w of warnings) console.warn(`  ${w}`);
    console.warn('');
  }
  const errors = dataErrors.length
    ? dataErrors
    : [
        ...(await writePhotos(pinJobs, PIN_OUT_DIR, checkOnly)),
        ...(await writePhotos(headerJobs, HEADER_OUT_DIR, checkOnly)),
      ];
  if (errors.length) {
    console.error(`Data check failed: ${errors.length} problem${errors.length === 1 ? '' : 's'}\n`);
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }
  const n = data!.places.reduce((sum, p) => sum + p.plantings.length, 0);
  const summary = `${data!.places.length} places, ${n} plantings, ${data!.festivals.length} festivals, ${data!.sources.length} sources`;
  if (checkOnly) {
    console.log(`Data OK: ${summary}`);
  } else {
    mkdirSync(dirname(OUT_FILE), { recursive: true });
    writeFileSync(OUT_FILE, JSON.stringify(data));
    console.log(
      `Wrote ${relative(ROOT, OUT_FILE)}: ${summary}, ${pinJobs.length} pin photos, ${headerJobs.length} place photos`,
    );
  }
}
