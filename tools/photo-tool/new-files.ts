// The New tab's files: a new place or festival YAML, or a new entry for sources.yaml.
// The forms follow the zod schema (src/lib/schema.ts): its fields, in its order, each with an input
// for its type. So a field added to the schema shows up in the form with no change here. The
// sample files in data/samples/ only add hints: the comments on the same field there.
// Pure (no file access), so it's tested on its own; server.ts reads the samples, writes the result
// and runs the data check. Text is written as JSON strings (valid double-quoted YAML), slugs and
// enum values plain, the same style as the files import-sheet.py made.

import { parse } from 'yaml';
import { festivalFile, isoDate, placeFile, slug, source } from '../../src/lib/schema.ts';

export type NewKind = 'place' | 'festival' | 'source';

/** The sample each form follows, from the project root. */
export const SAMPLE_FILES: Record<NewKind, string> = {
  place: 'data/samples/sample-place.yaml',
  festival: 'data/samples/sample-festival.yaml',
  source: 'data/samples/sample-source.yaml',
};

/** Fields the New tab leaves out: photos are added in the Places tab (or by hand), with their files. */
export const LEFT_OUT = ['photos', 'pin_photo'];

/** Where the form's fields sit in the sample: a source is one entry of the `sources:` list. */
const SAMPLE_PREFIX: Record<NewKind, string> = { place: '', festival: '', source: 'sources' };

const ROOT_SCHEMA = { place: placeFile, festival: festivalFile, source } as const;

type Scalar = 'text' | 'url' | 'date' | 'slug' | 'number';

interface Base {
  key: string;
  /** Dotted path from the file's top, without list indexes: `plantings.windows.start`. */
  path: string;
  /** The sample's comments for this field. */
  hint: string;
  required: boolean;
}

export type FormField = Base &
  (
    | { type: Scalar }
    | { type: 'boolean' }
    /** `literal(true)`: a checkbox that writes `true` or nothing (`cancelled`). */
    | { type: 'flag' }
    /** Any other literal: always written as is (`schema_version`, an illumination's `kind`). */
    | { type: 'fixed'; value: string | number | boolean }
    | { type: 'enum'; options: string[] }
    /** Text, or the word `false` (`species_variety_en`). */
    | { type: 'textOrFalse' }
    | { type: 'list'; item: Scalar | 'enum'; options?: string[] }
    | { type: 'object'; fields: FormField[] }
    | { type: 'objects'; fields: FormField[]; min: number }
  );

// ---------- reading a sample

export interface SampleLayout {
  /** Field paths in the order they first appear (commented-out fields included). */
  order: string[];
  /** Field path → the sample's comments on it. */
  hints: Map<string, string>;
}

/** Where a line's own comment starts (a `#` after a space, outside double quotes), or -1. */
function commentStart(line: string, from: number): number {
  let quoted = false;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && quoted) i++;
    else if (c === '"') quoted = !quoted;
    else if (c === '#' && !quoted && /\s/.test(line[i - 1] ?? ' ')) return i;
  }
  return -1;
}

/**
 * The fields of a sample file in order, each with its hint: the comment lines directly above it
 * plus its end-of-line comment (and the lines lined up under that one). A commented-out field
 * (`# key: value`) counts as a field where it stands.
 */
export function readSample(text: string): SampleLayout {
  const order: string[] = [];
  const hints = new Map<string, string>();
  const stack: { col: number; key: string }[] = [];
  let block: string[] = [];
  /** The field just read and the column of its end-of-line comment, for lines continuing it. */
  let last: { path: string; col: number } | null = null;
  const addHint = (path: string, lines: string[]) => {
    const joined = lines
      .map((l) => (l.startsWith(' ') ? `\n${l.trim()}` : ` ${l.trim()}`))
      .join('')
      .trim();
    if (joined) hints.set(path, hints.get(path) ? `${hints.get(path)} ${joined}` : joined);
  };
  for (const line of text.split(/\r?\n/)) {
    const field = line.match(/^(\s*)(- )?([a-z_]+):(?=\s|$)/);
    const commented = field ? null : line.match(/^(\s*)#\s+([a-z_]+):(?=\s)/);
    const comment = line.match(/^(\s*)#\s?(.*)$/);
    const m = field ?? commented;
    if (m) {
      const col = m[1]!.length + (field && m[2] ? 2 : 0);
      const key = field ? m[3]! : m[2]!;
      while (stack.length && stack.at(-1)!.col >= col) stack.pop();
      const path = [...stack.map((s) => s.key), key].join('.');
      stack.push({ col, key });
      const at = commentStart(line, commented ? line.indexOf('#') + 1 : col);
      const own = at >= 0 ? [line.slice(at + 1)] : [];
      // Only the first time a field appears gives its hint (later list items repeat the fields).
      const first = !order.includes(path);
      if (first) {
        order.push(path);
        addHint(path, [...block, ...own]);
      }
      block = [];
      last = first && at >= 0 ? { path, col: at } : null;
    } else if (comment) {
      if (last && comment[1]!.length === last.col) addHint(last.path, [comment[2]!]);
      else {
        last = null;
        block.push(comment[2]!);
      }
    } else {
      block = [];
      last = null;
    }
  }
  return { order, hints };
}

// ---------- the form's fields

/* eslint-disable @typescript-eslint/no-explicit-any -- reading zod's internal `def` */
function scalarType(s: any): Scalar | null {
  if (s === isoDate) return 'date';
  if (s === slug) return 'slug';
  if (s.def.type === 'number') return 'number';
  if (s.def.type === 'string') return s.def.format === 'url' ? 'url' : 'text';
  return null;
}

function fieldFor(key: string, path: string, schema: any, layout: SampleLayout): FormField {
  let s = schema;
  let required = true;
  while (s.def.type === 'optional') {
    required = false;
    s = s.def.innerType;
  }
  const base = { key, path, hint: layout.hints.get(path) ?? '', required };
  const scalar = scalarType(s);
  if (scalar) return { ...base, type: scalar };
  switch (s.def.type) {
    case 'boolean':
      return { ...base, type: 'boolean' };
    case 'enum':
      return { ...base, type: 'enum', options: s.options };
    case 'literal':
      return s.def.values[0] === true
        ? { ...base, type: 'flag' }
        : { ...base, type: 'fixed', value: s.def.values[0] };
    case 'union':
      if (s.options.some((o: any) => o.def.type === 'literal' && o.def.values[0] === false))
        return { ...base, type: 'textOrFalse' };
      break;
    case 'object':
      return { ...base, type: 'object', fields: fieldsOf(s, path, layout) };
    case 'array': {
      const el = s.def.element;
      if (el.def.type === 'object') {
        const min = (s.def.checks ?? []).reduce(
          (n: number, c: any) => Math.max(n, c._zod?.def?.minimum ?? 0),
          0,
        );
        return { ...base, type: 'objects', fields: fieldsOf(el, path, layout), min };
      }
      if (el.def.type === 'enum')
        return { ...base, type: 'list', item: 'enum', options: el.options };
      const item = scalarType(el);
      if (item) return { ...base, type: 'list', item };
    }
  }
  throw new Error(`The New tab has no input for ${path} (${String(s.def.type)})`);
}

/** An object's fields, in the schema's order. */
function fieldsOf(objectSchema: any, path: string, layout: SampleLayout): FormField[] {
  const shape = objectSchema.shape as Record<string, unknown>;
  const prefix = path ? `${path}.` : '';
  return Object.keys(shape)
    .filter((k) => !LEFT_OUT.includes(k))
    .map((k) => fieldFor(k, prefix + k, shape[k], layout));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The form for one kind of file: the schema's fields, with hints from its sample's text
 *  ('' = no hints). */
export function formFields(kind: NewKind, sampleText: string): FormField[] {
  const layout = readSample(sampleText);
  const prefix = SAMPLE_PREFIX[kind];
  if (prefix) {
    const cut = `${prefix}.`;
    layout.order = layout.order.filter((p) => p.startsWith(cut)).map((p) => p.slice(cut.length));
    layout.hints = new Map(
      [...layout.hints]
        .filter(([p]) => p.startsWith(cut))
        .map(([p, h]) => [p.slice(cut.length), h]),
    );
  }
  return fieldsOf(ROOT_SCHEMA[kind], '', layout);
}

// ---------- from the form to the file

type Values = Record<string, unknown>;

/** Values from the form (strings from text boxes, or values already typed, as in a parsed YAML)
 *  → the file's values, in field order, empty fields left out. Keys that aren't fields are dropped. */
export function cleanValues(fields: FormField[], values: unknown): Values {
  const v = (values && typeof values === 'object' ? values : {}) as Values;
  const out: Values = {};
  for (const f of fields) {
    const x = cleanOne(f, v[f.key]);
    if (x !== undefined) out[f.key] = x;
  }
  return out;
}

const textOf = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function cleanOne(f: FormField, v: unknown): unknown {
  switch (f.type) {
    case 'text':
    case 'url':
    case 'date':
    case 'slug':
      return textOf(v);
    case 'number': {
      if (typeof v === 'number') return v;
      const t = textOf(v);
      return t === undefined ? undefined : Number.isNaN(Number(t)) ? t : Number(t);
    }
    case 'boolean':
      if (typeof v === 'boolean') return v;
      if (v === 'true' || v === 'false') return v === 'true';
      return f.required ? false : undefined;
    case 'flag':
      return v === true || v === 'true' ? true : undefined;
    case 'fixed':
      return f.value;
    case 'enum':
      return textOf(v);
    case 'textOrFalse':
      return v === false || textOf(v) === 'false' ? false : textOf(v);
    case 'list': {
      const items = Array.isArray(v)
        ? v.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '')
        : typeof v === 'string'
          ? v.split(/\s+/).filter(Boolean)
          : [];
      return items.length ? items : undefined;
    }
    case 'object': {
      const o = cleanValues(f.fields, v);
      return Object.keys(o).length ? o : undefined;
    }
    case 'objects': {
      const items = (Array.isArray(v) ? v : [])
        .map((item) => cleanValues(f.fields, item))
        // An item with nothing but fixed values (an illumination's `kind`) is an empty one.
        .filter((o) =>
          f.fields.some((sub) => sub.type !== 'fixed' && sub.type !== 'boolean' && sub.key in o),
        );
      return items.length ? items : undefined;
    }
  }
}

/** IDs the forms may leave empty, filled in from the rules: a planting's `<place-id>-<species>`,
 *  an illumination's `<place-id>-illumination`, an edition's `<festival-id>-<year of from>`. */
export function fillIds(kind: NewKind, v: Values): Values {
  const id = typeof v.id === 'string' ? v.id : '';
  const each = (key: string, fill: (item: Values) => string | undefined) => {
    if (!Array.isArray(v[key])) return;
    v[key] = (v[key] as Values[]).map((item) => {
      if (item.id) return item;
      const filled = fill(item);
      return filled ? { id: filled, ...item } : item;
    });
  };
  if (kind === 'place' && id) {
    each('plantings', (p) => (typeof p.species === 'string' ? `${id}-${p.species}` : undefined));
    each('illuminations', () => `${id}-illumination`);
  }
  if (kind === 'festival' && id)
    each('editions', (e) =>
      typeof e.from === 'string' ? `${id}-${e.from.slice(0, 4)}` : undefined,
    );
  return v;
}

const PLAIN = /^[a-z0-9_-]+$/;
/** Words YAML might read as something other than text. */
const AMBIGUOUS = /^(yes|no|y|n|on|off|true|false|null)$/i;

function atom(type: string, v: unknown): string {
  if (typeof v !== 'string') return String(v);
  return (type === 'slug' || type === 'enum' || type === 'fixed') &&
    PLAIN.test(v) &&
    !AMBIGUOUS.test(v)
    ? v
    : JSON.stringify(v);
}

function yamlLines(fields: FormField[], v: Values, indent: number): string[] {
  const pad = ' '.repeat(indent);
  const out: string[] = [];
  for (const f of fields) {
    if (!(f.key in v)) continue;
    const x = v[f.key];
    if (f.type === 'object')
      out.push(`${pad}${f.key}:`, ...yamlLines(f.fields, x as Values, indent + 2));
    else if (f.type === 'objects') {
      out.push(`${pad}${f.key}:`);
      for (const item of x as Values[]) out.push(...listItem(f.fields, item, indent + 2));
    } else if (f.type === 'list')
      out.push(`${pad}${f.key}: [${(x as unknown[]).map((i) => atom(f.item, i)).join(', ')}]`);
    else out.push(`${pad}${f.key}: ${atom(f.type, x)}`);
  }
  return out;
}

function listItem(fields: FormField[], v: Values, indent: number): string[] {
  const lines = yamlLines(fields, v, indent + 2);
  if (lines.length) lines[0] = `${' '.repeat(indent)}- ${lines[0]!.trimStart()}`;
  return lines;
}

/** A place or festival file's text. */
export function fileYaml(fields: FormField[], v: Values): string {
  return yamlLines(fields, v, 0).join('\n') + '\n';
}

/** One `sources:` list entry, indented to go at the end of data/sources.yaml. */
export function sourceEntryYaml(fields: FormField[], v: Values): string {
  return listItem(fields, v, 2).join('\n') + '\n';
}

/** The schema's complaints about a generated file or source entry ([] = fine); the full data check runs after. */
export function schemaProblems(kind: NewKind, text: string): string[] {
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
