// The photo tool's dev-server handler (Vite plugin; `npm run dev` only, never in a build).
// The page can't touch files itself, so it asks here:
//   GET  /__photo-tool/places               every place, its `photos` list and its folder's files
//   GET  /__photo-tool/img/<path>/<file>     an original from photos/places/
//   POST /__photo-tool/save                 {path, photos}: rewrite that place's `photos` list,
//                                           then run the data check and return its output
//   GET  /__photo-tool/species              every species, its `pin_photo` and its files
//   GET  /__photo-tool/species-img/<file>   an original from photos/species/
//   POST /__photo-tool/save-species         {id, pin_photo}: rewrite that species' `pin_photo`
//                                           (null removes it), then run the data check
//   GET  /__photo-tool/new-options          municipalities, places, festivals, species and the
//                                           samples' text (hints), for the New tab's forms
//   POST /__photo-tool/new-place            a new place file (new-files.ts); kept only if the
//   POST /__photo-tool/new-festival         data check passes with it, else removed again
//   POST /__photo-tool/new-source           an entry appended to sources.yaml; put back the same way
//   GET  /__photo-tool/source-check         every planting, event and illumination with its sources
// Existing files: only the `photos` block of a place YAML, or one species' `pin_photo` block, is ever written
// (see photo-data.ts).

import { execFile } from 'node:child_process';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import type { Connect, Plugin } from 'vite';
import { parse } from 'yaml';
import { isSpeciesPhotoName } from '../../src/lib/photos.ts';
import type {
  PhotoEntry,
  PlacesResponse,
  SaveRequest,
  SaveResponse,
  SpeciesPhoto,
  SpeciesResponse,
  SpeciesSaveRequest,
  ToolPlace,
  ToolSpecies,
  NewFileResponse,
  NewOptionsResponse,
  SourceCheckResponse,
} from './api.ts';
import {
  collectCreditPairs,
  IMAGE_EXTENSIONS,
  photoListProblems,
  setPlacePhotos,
  setSpeciesPinPhoto,
  speciesPhotoProblems,
} from './photo-data.ts';
import {
  cleanValues,
  fileYaml,
  fillIds,
  formFields,
  SAMPLE_FILES,
  schemaProblems,
  sourceEntryYaml,
  type NewKind,
} from './new-files.ts';
import { checkSources } from './source-check.ts';

const ROOT = process.cwd();
const DATA_DIR = join(ROOT, 'data');
const PLACES_DIR = join(DATA_DIR, 'places');
const PHOTOS_DIR = join(ROOT, 'photos', 'places');
const SPECIES_FILE = join(DATA_DIR, 'species.yaml');
const SPECIES_PHOTOS_DIR = join(ROOT, 'photos', 'species');

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function yamlFilesIn(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? yamlFilesIn(p) : n.endsWith('.yaml') ? [p] : [];
  });
}

/** "<prefecture>/<municipality>/<place-id>" for a place YAML path. */
const placePath = (yamlFile: string) =>
  relative(PLACES_DIR, yamlFile)
    .replace(/\.yaml$/, '')
    .split(sep)
    .join('/');

function imageFiles(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((n) => IMAGE_EXTENSIONS.includes(extname(n).toLowerCase()))
    .filter((n) => statSync(join(folder, n)).isFile())
    .sort((a, b) => a.localeCompare(b));
}

/** A YAML file's values, or null if it can't be read (that shows up in the data check, not here). */
function readYaml(file: string): Record<string, unknown> | null {
  try {
    return parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Every credit/license pair in the place files and species.yaml. */
function allCreditPairs() {
  const files = [...yamlFilesIn(PLACES_DIR), SPECIES_FILE].filter((f) => existsSync(f));
  return collectCreditPairs(files.map(readYaml).filter(Boolean));
}

function listPlaces(): PlacesResponse {
  const places: ToolPlace[] = [];
  for (const file of yamlFilesIn(PLACES_DIR)) {
    const doc = readYaml(file);
    if (!doc) continue;
    const path = placePath(file);
    const folder = join(PHOTOS_DIR, ...path.split('/'));
    places.push({
      path,
      id: String(doc.id ?? path.split('/').pop()),
      name_ja: String(doc.name_ja ?? ''),
      name_en: typeof doc.name_en === 'string' ? doc.name_en : undefined,
      municipality: String(doc.municipality ?? ''),
      // An own photo has no credit in the YAML; the page works with "".
      photos: Array.isArray(doc.photos)
        ? (doc.photos as Partial<PhotoEntry>[]).map(
            (p) => ({ ...p, credit: p.credit ?? '' }) as PhotoEntry,
          )
        : [],
      files: imageFiles(folder),
      folderExists: existsSync(folder),
    });
  }
  places.sort((a, b) => a.path.localeCompare(b.path));
  return { places, credits: allCreditPairs() };
}

function listSpecies(): SpeciesResponse {
  const doc = existsSync(SPECIES_FILE) ? readYaml(SPECIES_FILE) : null;
  const raw = Array.isArray(doc?.species) ? (doc.species as Record<string, unknown>[]) : [];
  const files = imageFiles(SPECIES_PHOTOS_DIR);
  const species: ToolSpecies[] = raw.map((sp) => {
    const id = String(sp.id ?? '');
    const p = sp.pin_photo as Partial<SpeciesPhoto> | undefined;
    return {
      id,
      kind: sp.kind === 'foliage' || sp.kind === 'illumination' ? sp.kind : 'bloom',
      name_ja: String(sp.name_ja ?? ''),
      name_en: String(sp.name_en ?? ''),
      // An own photo has no credit in the YAML; the page works with "".
      ...(p ? { pin_photo: { ...p, credit: p.credit ?? '' } as SpeciesPhoto } : {}),
      files: files.filter((f) => isSpeciesPhotoName(id, f)),
    };
  });
  const unmatched = files.filter((f) => !species.some((sp) => sp.files.includes(f)));
  return { species, unmatched, credits: allCreditPairs() };
}

async function saveSpecies(req: Connect.IncomingMessage): Promise<SaveResponse> {
  let body: SpeciesSaveRequest;
  try {
    body = JSON.parse(await readBody(req)) as SpeciesSaveRequest;
  } catch {
    return { ok: false, error: 'could not read the request' };
  }
  if (typeof body.id !== 'string' || !/^[a-z0-9-]+$/.test(body.id))
    return { ok: false, error: `bad species id "${String(body.id)}"` };
  let photo: SpeciesPhoto | null = null;
  if (body.pin_photo) {
    const p = body.pin_photo;
    photo = {
      file: String(p.file ?? ''),
      credit: String(p.credit ?? '').trim(),
      license: String(p.license ?? '').trim(),
      ...(p.crop
        ? { crop: { x: Number(p.crop.x), y: Number(p.crop.y), size: Number(p.crop.size) } }
        : {}),
    };
    const problems = speciesPhotoProblems(body.id, photo, imageFiles(SPECIES_PHOTOS_DIR));
    if (problems.length) return { ok: false, error: problems.join('\n') };
  }
  // Read the file now, not when the page loaded, so edits made since are kept.
  const before = readFileSync(SPECIES_FILE, 'utf8');
  let after: string;
  try {
    after = setSpeciesPinPhoto(before, body.id, photo);
  } catch (e) {
    return { ok: false, error: `nothing was written: ${String(e)}` };
  }
  if (after !== before) writeFileSync(SPECIES_FILE, after, 'utf8');
  return { ok: true, changed: after !== before, check: await runCheck() };
}

/** The place YAML for a path from the page, or null if it isn't one (no "..", no other folders). */
function placeFileFor(path: unknown): string | null {
  if (typeof path !== 'string' || !/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+$/.test(path)) return null;
  const file = join(PLACES_DIR, ...path.split('/')) + '.yaml';
  return existsSync(file) ? file : null;
}

function runCheck(): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) =>
    execFile(
      process.execPath,
      ['scripts/build-data.ts', '--check'],
      { cwd: ROOT },
      (error, stdout, stderr) =>
        resolve({ ok: !error, output: `${stdout}${stderr}`.trim() || String(error ?? '') }),
    ),
  );
}

function readBody(req: Connect.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 1_000_000) reject(new Error('request too large'));
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

async function save(req: Connect.IncomingMessage): Promise<SaveResponse> {
  let body: SaveRequest;
  try {
    body = JSON.parse(await readBody(req)) as SaveRequest;
  } catch {
    return { ok: false, error: 'could not read the request' };
  }
  const file = placeFileFor(body.path);
  if (!file) return { ok: false, error: `no place file for "${String(body.path)}"` };
  if (!Array.isArray(body.photos)) return { ok: false, error: 'photos must be a list' };
  const photos: PhotoEntry[] = body.photos.map((p) => ({
    file: String(p.file ?? ''),
    credit: String(p.credit ?? '').trim(),
    license: String(p.license ?? '').trim(),
    ...(p.focus_y === undefined || p.focus_y === null ? {} : { focus_y: Number(p.focus_y) }),
  }));
  const folder = join(PHOTOS_DIR, ...body.path.split('/'));
  const problems = photoListProblems(photos, imageFiles(folder));
  if (problems.length) return { ok: false, error: problems.join('\n') };

  // Read the file now, not when the page loaded, so edits made since (by hand or in the data
  // chat) are kept: only the photos block is replaced.
  const before = readFileSync(file, 'utf8');
  let after: string;
  try {
    after = setPlacePhotos(before, photos);
  } catch (e) {
    return {
      ok: false,
      error: `the YAML file can't be read, so nothing was written: ${String(e)}`,
    };
  }
  if (after !== before) writeFileSync(file, after, 'utf8');
  return { ok: true, changed: after !== before, check: await runCheck() };
}

// ---------- the New tab: new place, festival and source files

const FESTIVALS_DIR = join(DATA_DIR, 'festivals');
const SOURCES_FILE = join(DATA_DIR, 'sources.yaml');
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function newOptions(): NewOptionsResponse {
  const munis = new Map<string, NewOptionsResponse['municipalities'][number]>();
  const places: NewOptionsResponse['places'] = [];
  for (const file of yamlFilesIn(PLACES_DIR)) {
    const doc = readYaml(file);
    if (!doc) continue;
    const prefecture = String(doc.prefecture ?? '');
    const municipality = String(doc.municipality ?? '');
    munis.set(`${prefecture}/${municipality}`, {
      prefecture,
      municipality,
      slug: String(doc.municipality_slug ?? ''),
    });
    places.push({
      id: String(doc.id ?? ''),
      name_ja: String(doc.name_ja ?? ''),
      enabled: doc.enabled !== false,
      prefecture,
      plantings: (Array.isArray(doc.plantings)
        ? (doc.plantings as Record<string, unknown>[])
        : []
      ).map((p) => ({ id: String(p.id ?? ''), species: String(p.species ?? '') })),
      illuminations: (Array.isArray(doc.illuminations)
        ? (doc.illuminations as Record<string, unknown>[])
        : []
      ).map((il) => String(il.id ?? '')),
    });
  }
  const festivals = yamlFilesIn(FESTIVALS_DIR)
    .map(readYaml)
    .filter((d): d is Record<string, unknown> => Boolean(d))
    .map((d) => ({ id: String(d.id ?? ''), name_ja: String(d.name_ja ?? '') }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const speciesDoc = readYaml(SPECIES_FILE);
  const species = (
    Array.isArray(speciesDoc?.species) ? (speciesDoc.species as Record<string, unknown>[]) : []
  )
    .filter((s) => s.kind !== 'illumination')
    .map((s) => ({ id: String(s.id ?? ''), name_ja: String(s.name_ja ?? '') }));
  return {
    municipalities: [...munis.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
    places: places.sort((a, b) => a.id.localeCompare(b.id)),
    festivals,
    species,
    samples: {
      place: readSampleText('place'),
      festival: readSampleText('festival'),
      source: readSampleText('source'),
    },
  };
}

/** A sample file's text, for hints; '' if it's missing (the form still works, without hints). */
function readSampleText(kind: NewKind): string {
  const file = join(ROOT, SAMPLE_FILES[kind]);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

/** The form's values → the new file's values (schema fields only, empty ones dropped, IDs filled). */
async function readNew(req: Connect.IncomingMessage, kind: NewKind) {
  const fields = formFields(kind, readSampleText(kind));
  const values = fillIds(kind, cleanValues(fields, JSON.parse(await readBody(req))));
  return { fields, values };
}

const slugProblem = (values: Record<string, unknown>, keys: string[]) => {
  const bad = keys.find((k) => typeof values[k] !== 'string' || !SLUG.test(values[k]));
  return bad ? `${bad} must be lower-case letters, digits and hyphens` : null;
};

/** Append an entry to data/sources.yaml; put the file back as it was if the data check fails. */
async function newSource(req: Connect.IncomingMessage): Promise<NewFileResponse> {
  const { fields, values } = await readNew(req, 'source');
  const bad = slugProblem(values, ['id']);
  if (bad) return { ok: false, error: bad };
  const entry = sourceEntryYaml(fields, values);
  const problems = schemaProblems('source', entry);
  if (problems.length) return { ok: false, error: problems.join('\n') };
  const before = readFileSync(SOURCES_FILE, 'utf8');
  writeFileSync(SOURCES_FILE, (before.endsWith('\n') ? before : before + '\n') + entry, 'utf8');
  const check = await runCheck();
  if (!check.ok) {
    writeFileSync(SOURCES_FILE, before, 'utf8');
    return {
      ok: false,
      error: `The data check failed with the new source, so sources.yaml was put back:\n${check.output}`,
    };
  }
  return { ok: true, file: `data/sources.yaml (${String(values.id)})`, check: check.output };
}

/** Write a new file, run the data check, and remove the file again if the check fails. */
async function createFile(
  file: string,
  kind: 'place' | 'festival',
  text: string,
): Promise<NewFileResponse> {
  const shown = relative(ROOT, file).split(sep).join('/');
  if (existsSync(file)) return { ok: false, error: `${shown} already exists` };
  const problems = schemaProblems(kind, text);
  if (problems.length) return { ok: false, error: problems.join('\n') };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, 'utf8');
  const check = await runCheck();
  if (!check.ok) {
    unlinkSync(file);
    return {
      ok: false,
      error: `The data check failed with the new file, so it was removed again:\n${check.output}`,
    };
  }
  return { ok: true, file: shown, check: check.output };
}

async function newPlace(req: Connect.IncomingMessage): Promise<NewFileResponse> {
  const { fields, values: p } = await readNew(req, 'place');
  const bad = slugProblem(p, ['id', 'prefecture', 'municipality_slug']);
  if (bad) return { ok: false, error: bad };
  const file = join(
    PLACES_DIR,
    String(p.prefecture),
    String(p.municipality_slug),
    `${String(p.id)}.yaml`,
  );
  return createFile(file, 'place', fileYaml(fields, p));
}

async function newFestival(req: Connect.IncomingMessage): Promise<NewFileResponse> {
  const { fields, values: f } = await readNew(req, 'festival');
  const bad = slugProblem(f, ['id']);
  if (bad) return { ok: false, error: bad };
  const placeIds = Array.isArray(f.place_ids) ? (f.place_ids as string[]) : [];
  const place = newOptions().places.find((p) => p.id === placeIds[0]);
  if (!place) return { ok: false, error: 'choose at least one place' };
  const file = join(FESTIVALS_DIR, place.prefecture, `${String(f.id)}.yaml`);
  return createFile(file, 'festival', fileYaml(fields, f));
}

function sourceCheck(): SourceCheckResponse {
  const read = (file: string) => (existsSync(file) ? readYaml(file) : null);
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    items: checkSources({
      places: yamlFilesIn(PLACES_DIR).flatMap((file) => {
        const doc = readYaml(file);
        return doc ? [{ path: placePath(file), doc }] : [];
      }),
      festivals: yamlFilesIn(FESTIVALS_DIR)
        .map(readYaml)
        .filter((d) => d !== null),
      sources: list(read(SOURCES_FILE)?.sources),
      species: list(read(SPECIES_FILE)?.species),
    }),
  };
}

function sendJson(res: Parameters<Connect.NextHandleFunction>[1], value: unknown, status = 200) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

type Res = Parameters<Connect.NextHandleFunction>[1];

/** Send an original from `dir` (never from outside it). */
function sendImage(res: Res, dir: string, relPath: string) {
  const file = normalize(join(dir, decodeURIComponent(relPath)));
  const type = CONTENT_TYPES[extname(file).toLowerCase()];
  if (!file.startsWith(dir + sep) || !type || !existsSync(file)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  createReadStream(file).pipe(res);
}

function sendSave(res: Res, run: Promise<SaveResponse>) {
  run.then(
    (r) => sendJson(res, r),
    (e: unknown) => sendJson(res, { ok: false, error: String(e) } satisfies SaveResponse, 500),
  );
}

const handler: Connect.NextHandleFunction = (req, res, next) => {
  const url = (req.url ?? '/').split('?')[0]!;
  if (req.method === 'GET' && url === '/places') return sendJson(res, listPlaces());
  if (req.method === 'GET' && url === '/species') return sendJson(res, listSpecies());
  if (req.method === 'POST' && url === '/save') return sendSave(res, save(req));
  if (req.method === 'POST' && url === '/save-species') return sendSave(res, saveSpecies(req));
  if (req.method === 'GET' && url === '/new-options') return sendJson(res, newOptions());
  if (req.method === 'GET' && url === '/source-check') return sendJson(res, sourceCheck());
  if (
    req.method === 'POST' &&
    (url === '/new-place' || url === '/new-festival' || url === '/new-source')
  )
    return void (
      url === '/new-place'
        ? newPlace(req)
        : url === '/new-festival'
          ? newFestival(req)
          : newSource(req)
    ).then(
      (r) => sendJson(res, r),
      (e: unknown) => sendJson(res, { ok: false, error: String(e) } satisfies NewFileResponse, 500),
    );
  if (req.method === 'GET' && url.startsWith('/img/'))
    return sendImage(res, PHOTOS_DIR, url.slice('/img/'.length));
  if (req.method === 'GET' && url.startsWith('/species-img/'))
    return sendImage(res, SPECIES_PHOTOS_DIR, url.slice('/species-img/'.length));
  next();
};

export function photoTool(): Plugin {
  return {
    name: 'flora-photo-tool',
    apply: 'serve',
    configureServer: (server) => void server.middlewares.use('/__photo-tool', handler),
  };
}
