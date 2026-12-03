// The Source Check tab's list: every planting, event (festival) and illumination, with the
// sources.yaml entries that cover it. Pure (no file access); server.ts reads the YAML.

import type { CheckedItem, CheckedSource } from './api.ts';

type Doc = Record<string, unknown>;

export interface SourceCheckInput {
  /** `path` = "<prefecture>/<municipality>/<place-id>". */
  places: { path: string; doc: Doc }[];
  festivals: Doc[];
  sources: Doc[];
  species: Doc[];
}

const docs = (v: unknown): Doc[] => (Array.isArray(v) ? (v as Doc[]).filter(Boolean) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** A source covers something only by naming its ID: a festival's planting_ids don't count. */
function covering(sources: Doc[], key: string, id: string): CheckedSource[] {
  return sources
    .filter((s) => strings(s[key]).includes(id))
    .map((s) => ({
      id: str(s.id),
      name_ja: str(s.name_ja),
      url: str(s.url),
      vetted: str(s.vetted) || String(s.vetted ?? ''),
      index: s.index === true,
      browser: s.fetch === 'browser',
    }));
}

/** In place path order; within a place its plantings, then illuminations, then events (an event
 *  is listed at the first of its places). */
export function checkSources(input: SourceCheckInput): CheckedItem[] {
  const speciesName = new Map(input.species.map((s) => [str(s.id), str(s.name_ja)]));
  const places = [...input.places].sort((a, b) => a.path.localeCompare(b.path));
  const byId = new Map(places.map((p) => [str(p.doc.id), p.doc]));
  const items: CheckedItem[] = [];
  const listed = new Set<Doc>();
  const festivals = [...input.festivals].sort((a, b) => str(a.id).localeCompare(str(b.id)));

  const event = (f: Doc): CheckedItem => {
    const at = strings(f.place_ids).map((id) => byId.get(id));
    listed.add(f);
    return {
      type: 'event',
      id: str(f.id),
      place: at.map((p, i) => str(p?.name_ja) || strings(f.place_ids)[i]!).join('、'),
      name: str(f.name_ja),
      enabled: at.some((p) => p?.enabled === true),
      sources: covering(input.sources, 'festival_ids', str(f.id)),
    };
  };

  for (const { doc } of places) {
    const place = str(doc.name_ja);
    const enabled = doc.enabled === true;
    for (const p of docs(doc.plantings)) {
      const species = speciesName.get(str(p.species)) || str(p.species);
      const variety = str(p.species_variety);
      items.push({
        type: 'planting',
        id: str(p.id),
        place,
        name: variety ? `${species}（${variety}）` : species,
        enabled,
        sources: covering(input.sources, 'planting_ids', str(p.id)),
      });
    }
    for (const il of docs(doc.illuminations))
      items.push({
        type: 'illumination',
        id: str(il.id),
        place,
        name: str(il.name_ja),
        enabled,
        sources: covering(input.sources, 'illumination_ids', str(il.id)),
      });
    for (const f of festivals)
      if (!listed.has(f) && strings(f.place_ids)[0] === str(doc.id)) items.push(event(f));
  }
  // An event whose first place doesn't exist (the data check complains) is still listed.
  for (const f of festivals) if (!listed.has(f)) items.push(event(f));
  return items;
}
