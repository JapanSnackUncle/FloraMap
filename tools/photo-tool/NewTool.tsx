// The New tab: forms that add a new place or festival file, or a new entry in data/sources.yaml.
// Each form has every field of the schema (SchemaForm.tsx, from new-files.ts `formFields`), with
// hints from the sample files in data/samples/; photos are left out (Places tab). server.ts writes
// the result, and keeps it only if the data check passes with it. Only new entries: existing ones
// are edited by hand.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NewFileResponse, NewOptionsResponse } from './api.ts';
import { formFields, parseLatLng, type FormField, type NewKind } from './new-files.ts';
import { Result } from './new-form-parts.tsx';
import { Hint, Row, SchemaFields, type Custom, type Values } from './SchemaForm.tsx';
import { post, toggle } from './shared.ts';

const NEW_MUNI = '__new__';

const FORMS: { kind: NewKind; title: string; button: string; note?: string }[] = [
  { kind: 'place', title: 'New place', button: 'Create place file' },
  { kind: 'festival', title: 'New festival', button: 'Create festival file' },
  {
    kind: 'source',
    title: 'New source',
    button: 'Add source',
    note: 'Added to the end of data/sources.yaml. It must cover at least one planting, festival or illumination.',
  },
];

export function NewTool({ tabs, active }: { tabs: ReactNode; active: boolean }) {
  const [options, setOptions] = useState<NewOptionsResponse | null>(null);
  const [loadError, setLoadError] = useState('');
  const reload = () =>
    fetch('/__photo-tool/new-options')
      .then((r) => r.json() as Promise<NewOptionsResponse>)
      .then(setOptions, (e: unknown) => setLoadError(String(e)));
  useEffect(() => {
    if (active) void reload();
  }, [active]);

  return (
    <div className="tool">
      <header>{tabs}</header>
      {loadError && <p className="error">{loadError}</p>}
      {options && (
        <div className="new-forms">
          {FORMS.map((form) => (
            <NewForm key={form.kind} {...form} options={options} onCreated={reload} />
          ))}
        </div>
      )}
    </div>
  );
}

function NewForm(props: {
  kind: NewKind;
  title: string;
  button: string;
  note?: string;
  options: NewOptionsResponse;
  onCreated: () => void;
}) {
  const { kind, options } = props;
  const sample = options.samples[kind];
  const built = useMemo(() => {
    try {
      return { fields: formFields(kind, sample) };
    } catch (e) {
      return { error: String(e) };
    }
  }, [kind, sample]);
  const [values, setValues] = useState<Values>({});
  const [res, setRes] = useState<NewFileResponse | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const r = await post(`/__photo-tool/new-${kind}`, values);
    setBusy(false);
    setRes(r);
    if (r.ok) {
      setValues({});
      props.onCreated();
    }
  }

  if ('error' in built) return <p className="error">{built.error}</p>;
  const id = typeof values.id === 'string' && values.id.trim() ? values.id.trim() : null;
  const placeholder = (path: string) =>
    ({
      'plantings.id': `${id ?? '<place-id>'}-<species>: filled in if left empty`,
      'illuminations.id': `${id ?? '<place-id>'}-illumination: filled in if left empty`,
      'editions.id':
        kind === 'festival'
          ? `${id ?? '<festival-id>'}-<year of from>: filled in if left empty`
          : undefined,
    })[path];

  return (
    <section className="new-form">
      <h2>{props.title}</h2>
      {props.note && <p className="muted small">{props.note}</p>}
      {!sample && <p className="muted small">No sample file found, so no hints.</p>}
      <SchemaFields
        fields={built.fields}
        values={values}
        onChange={setValues}
        custom={customFor(kind, options, values, setValues)}
        placeholder={placeholder}
      />
      <button disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking…' : props.button}
      </button>
      <Result res={res} />
    </section>
  );
}

const label = (f: FormField) => f.key + (f.required ? ' *' : '');
const strings = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** The friendlier inputs: pickers for municipality, coordinates, species and ID lists. */
function customFor(
  kind: NewKind,
  options: NewOptionsResponse,
  root: Values,
  setRoot: (v: Values) => void,
): Custom {
  const patch = (change: Values) => setRoot({ ...root, ...change });
  const placesChosen = (ids: string[]) => options.places.filter((p) => ids.includes(p.id));
  /** The chosen IDs that still belong to one of the chosen places. */
  const keep = (ids: unknown, placeIds: string[], what: 'plantings' | 'illuminations') => {
    const owned = placesChosen(placeIds).flatMap((p) =>
      what === 'plantings' ? p.plantings.map((pl) => pl.id) : p.illuminations,
    );
    return strings(ids).filter((id) => owned.includes(id));
  };

  return (f, value, set, input) => {
    // The species of a planting (nested, so not tied to the root values).
    if (f.path === 'plantings.species')
      return (
        <Row label={label(f)} hint={f.hint}>
          <select
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">Choose…</option>
            {options.species.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name_ja} · {s.id}
              </option>
            ))}
          </select>
        </Row>
      );
    if (f.path.includes('.')) return undefined;

    if (kind === 'place') {
      const muni = typeof root._muni === 'string' ? root._muni : '';
      if (f.key === 'prefecture')
        return (
          <>
            <Row label="municipality *" hint="sets prefecture, municipality and municipality_slug">
              <select
                value={muni}
                onChange={(e) => {
                  const m = options.municipalities.find(
                    (x) => `${x.prefecture}/${x.slug}` === e.target.value,
                  );
                  patch(
                    m
                      ? {
                          _muni: e.target.value,
                          prefecture: m.prefecture,
                          municipality: m.municipality,
                          municipality_slug: m.slug,
                        }
                      : {
                          _muni: e.target.value,
                          prefecture: 'ibaraki',
                          municipality: '',
                          municipality_slug: '',
                        },
                  );
                }}
              >
                <option value="" disabled>
                  Choose…
                </option>
                {options.municipalities.map((m) => (
                  <option key={`${m.prefecture}/${m.slug}`} value={`${m.prefecture}/${m.slug}`}>
                    {m.municipality} · {m.prefecture}/{m.slug}
                  </option>
                ))}
                <option value={NEW_MUNI}>New municipality…</option>
              </select>
            </Row>
            {muni === NEW_MUNI && input()}
          </>
        );
      if (f.key === 'municipality' || f.key === 'municipality_slug')
        return muni === NEW_MUNI ? undefined : null;
      if (f.key === 'lat') {
        const text = typeof root._latlng === 'string' ? root._latlng : '';
        const ll = parseLatLng(text);
        return (
          <Row
            label="lat, lng *"
            hint={`${ll ? `lat ${ll[0]}, lng ${ll[1]}. ` : 'Paste as copied from a map: 36.37, 140.45. '}${f.hint}`}
          >
            <input
              value={text}
              onChange={(e) => {
                const p = parseLatLng(e.target.value);
                patch({ _latlng: e.target.value, lat: p?.[0] ?? '', lng: p?.[1] ?? '' });
              }}
            />
          </Row>
        );
      }
      if (f.key === 'lng') return null;
    }

    if (kind === 'festival') {
      if (f.key === 'place_ids')
        return (
          <PlaceChecklist
            f={f}
            options={options}
            chosen={strings(value)}
            onChange={(v) =>
              patch({ place_ids: v, planting_ids: keep(root.planting_ids, v, 'plantings') })
            }
          />
        );
      if (f.key === 'planting_ids')
        return (
          <Checklist
            f={f}
            empty="choose a place first"
            items={placesChosen(strings(root.place_ids)).flatMap((p) =>
              p.plantings.map((pl) => ({ id: pl.id, label: `${pl.id} (${pl.species})` })),
            )}
            chosen={strings(value)}
            onChange={set}
          />
        );
    }

    if (kind === 'source') {
      const places = strings(root._places);
      if (f.key === 'planting_ids')
        return (
          <>
            <PlaceChecklist
              label="places"
              hint="not saved: pick places to list their plantings and illuminations"
              options={options}
              chosen={places}
              onChange={(v) =>
                patch({
                  _places: v,
                  planting_ids: keep(root.planting_ids, v, 'plantings'),
                  illumination_ids: keep(root.illumination_ids, v, 'illuminations'),
                })
              }
            />
            <Checklist
              f={f}
              empty="choose a place first"
              items={placesChosen(places).flatMap((p) =>
                p.plantings.map((pl) => ({ id: pl.id, label: `${pl.id} (${pl.species})` })),
              )}
              chosen={strings(value)}
              onChange={set}
            />
          </>
        );
      if (f.key === 'illumination_ids')
        return (
          <Checklist
            f={f}
            empty="choose a place with an illumination"
            items={placesChosen(places).flatMap((p) =>
              p.illuminations.map((il) => ({ id: il, label: il })),
            )}
            chosen={strings(value)}
            onChange={set}
          />
        );
      if (f.key === 'festival_ids')
        return (
          <Checklist
            f={f}
            items={options.festivals.map((fe) => ({
              id: fe.id,
              label: `${fe.name_ja} · ${fe.id}`,
            }))}
            chosen={strings(value)}
            onChange={set}
          />
        );
    }
    return undefined;
  };
}

function Checklist(props: {
  f: FormField;
  items: { id: string; label: ReactNode }[];
  chosen: string[];
  onChange: (v: string[]) => void;
  empty?: string;
}) {
  const chosen = props.chosen;
  return (
    <div className="checklist-field">
      <span className="field-label">{label(props.f)}</span>
      <Hint text={props.f.hint} />
      <div className="checklist">
        {props.items.length === 0 && props.empty && (
          <span className="muted small">{props.empty}</span>
        )}
        {props.items.map((i) => (
          <label key={i.id}>
            <input
              type="checkbox"
              checked={chosen.includes(i.id)}
              onChange={() => props.onChange(toggle(chosen, i.id))}
            />
            {i.label}
          </label>
        ))}
      </div>
    </div>
  );
}

function PlaceChecklist(props: {
  f?: FormField;
  label?: string;
  hint?: string;
  options: NewOptionsResponse;
  chosen: string[];
  onChange: (v: string[]) => void;
}) {
  const [filter, setFilter] = useState('');
  const shown = props.options.places.filter(
    (p) => props.chosen.includes(p.id) || `${p.id} ${p.name_ja}`.includes(filter.trim()),
  );
  const f: FormField = props.f ?? {
    key: props.label ?? '',
    path: '',
    hint: props.hint ?? '',
    required: false,
    type: 'text',
  };
  return (
    <>
      <input
        className="checklist-filter"
        placeholder={`filter ${f.key}…`}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <Checklist
        f={f}
        items={shown.map((p) => ({
          id: p.id,
          label: (
            <>
              {p.name_ja} · {p.id}
              {!p.enabled && <span className="muted"> (disabled)</span>}
            </>
          ),
        }))}
        chosen={props.chosen}
        onChange={props.onChange}
      />
    </>
  );
}
