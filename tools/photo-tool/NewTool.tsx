// The New tab: forms that add a new place or festival file, or a new source (NewSourceForm.tsx),
// to data/ (new-files.ts writes the text, server.ts writes the file). Only new entries: existing
// ones are edited by hand. A file is kept only if the data check passes with it. Plantings,
// illuminations, closures and further editions are added to the YAML by hand afterwards.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NewFestival, NewFileResponse, NewOptionsResponse, NewPlace } from './api.ts';
import { GEOCODE_PRECISIONS, parseLatLng } from './new-files.ts';
import { Field, Result } from './new-form-parts.tsx';
import { post, toggle } from './shared.ts';
import { SourceForm } from './NewSourceForm.tsx';

const NEW_MUNI = '__new__';

const lines = (s: string) =>
  s
    .split(/\s+/)
    .map((x) => x.trim())
    .filter(Boolean);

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
          <PlaceForm options={options} onCreated={reload} />
          <FestivalForm options={options} onCreated={reload} />
          <SourceForm options={options} onCreated={reload} />
        </div>
      )}
    </div>
  );
}

function PlaceForm({ options, onCreated }: { options: NewOptionsResponse; onCreated: () => void }) {
  const empty = {
    id: '',
    enabled: false,
    name_ja: '',
    name_en: '',
    name_kana: '',
    muni: '',
    prefecture: 'ibaraki',
    municipality: '',
    municipality_slug: '',
    address_ja: '',
    maps_url: '',
    latlng: '',
    geocode_precision: 'manual' as NewPlace['geocode_precision'],
    point_note: '',
    hours_ja: '',
    closed_ja: '',
    fee_ja: '',
    parking_ja: '',
    urls: '',
    socialUrls: '',
  };
  const [f, setF] = useState(empty);
  const [res, setRes] = useState<NewFileResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof f>) => setF((x) => ({ ...x, ...change }));
  const ll = parseLatLng(f.latlng);
  const known = options.municipalities.find((m) => `${m.prefecture}/${m.slug}` === f.muni);
  const isNewMuni = f.muni === NEW_MUNI;

  async function submit() {
    if (!ll) return setRes({ ok: false, error: 'lat, lng: paste as "36.37, 140.45"' });
    if (!known && !isNewMuni) return setRes({ ok: false, error: 'choose a municipality' });
    const body: NewPlace = {
      id: f.id.trim(),
      enabled: f.enabled,
      name_ja: f.name_ja,
      name_en: f.name_en,
      name_kana: f.name_kana,
      prefecture: known ? known.prefecture : f.prefecture.trim(),
      municipality: known ? known.municipality : f.municipality,
      municipality_slug: known ? known.slug : f.municipality_slug.trim(),
      address_ja: f.address_ja,
      maps_url: f.maps_url,
      lat: ll[0],
      lng: ll[1],
      geocode_precision: f.geocode_precision,
      point_note: f.point_note,
      hours_ja: f.hours_ja,
      closed_ja: f.closed_ja,
      fee_ja: f.fee_ja,
      parking_ja: f.parking_ja,
      official_url: f.urls.trim(),
      social_urls: lines(f.socialUrls),
    };
    setBusy(true);
    const r = await post('/__photo-tool/new-place', body).catch(
      (e: unknown) => ({ ok: false, error: String(e) }) as NewFileResponse,
    );
    setBusy(false);
    setRes(r);
    if (r.ok) {
      setF(empty);
      onCreated();
    }
  }

  const text = (key: keyof typeof f, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <input value={String(f[key])} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );

  return (
    <section className="new-form">
      <h2>New place</h2>
      {text('id', 'id', 'permanent slug, e.g. kairakuen; also the file name')}
      <Field label="enabled" hint="off: kept out of the site and the watcher until you turn it on">
        <input
          type="checkbox"
          checked={f.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
      </Field>
      {text('name_ja', 'name_ja')}
      {text('name_en', 'name_en')}
      {text('name_kana', 'name_kana')}
      <Field label="municipality">
        <select value={f.muni} onChange={(e) => set({ muni: e.target.value })}>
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
      </Field>
      {isNewMuni && (
        <>
          {text('prefecture', 'prefecture', 'folder slug')}
          {text('municipality', 'municipality', 'Japanese, e.g. 水戸市')}
          {text('municipality_slug', 'municipality_slug', 'folder slug, e.g. mito')}
        </>
      )}
      {text('address_ja', 'address_ja', 'after the municipality, e.g. 常磐町1-3-3')}
      {text(
        'maps_url',
        'maps_url',
        'Google Maps share link (Share → Copy link: maps.app.goo.gl/…); shown as 地図',
      )}
      <Field
        label="lat, lng"
        hint={ll ? `lat ${ll[0]}, lng ${ll[1]}` : 'paste as copied from a map: 36.37, 140.45'}
      >
        <input value={f.latlng} onChange={(e) => set({ latlng: e.target.value })} />
      </Field>
      <Field label="geocode_precision">
        <select
          value={f.geocode_precision}
          onChange={(e) =>
            set({ geocode_precision: e.target.value as NewPlace['geocode_precision'] })
          }
        >
          {GEOCODE_PRECISIONS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </Field>
      {text('point_note', 'point_note', 'where the point is: entrance, parking lot')}
      {text('hours_ja', 'hours_ja')}
      {text('closed_ja', 'closed_ja')}
      {text('fee_ja', 'fee_ja')}
      {text('parking_ja', 'parking_ja')}
      <Field label="official_url" hint="one URL: the venue's or organiser's own page">
        <input value={f.urls} onChange={(e) => set({ urls: e.target.value })} />
      </Field>
      <Field
        label="social_urls"
        hint="the place's or organiser's own accounts (X, Instagram, Facebook, YouTube, LINE, TikTok), one per line"
      >
        <textarea
          rows={2}
          value={f.socialUrls}
          onChange={(e) => set({ socialUrls: e.target.value })}
        />
      </Field>
      <button disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking…' : 'Create place file'}
      </button>
      <Result res={res} />
    </section>
  );
}

function FestivalForm({
  options,
  onCreated,
}: {
  options: NewOptionsResponse;
  onCreated: () => void;
}) {
  const empty = {
    id: '',
    name_ja: '',
    name_en: '',
    place_ids: [] as string[],
    planting_ids: [] as string[],
    urls: '',
    socialUrls: '',
    year: String(new Date().getFullYear() + 1),
    from: '',
    to: '',
    dates_announced: false,
  };
  const [f, setF] = useState(empty);
  const [filter, setFilter] = useState('');
  const [res, setRes] = useState<NewFileResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof f>) => setF((x) => ({ ...x, ...change }));

  const shown = options.places.filter(
    (p) => f.place_ids.includes(p.id) || `${p.id} ${p.name_ja}`.includes(filter.trim()),
  );
  const chosen = useMemo(
    () => options.places.filter((p) => f.place_ids.includes(p.id)),
    [options, f.place_ids],
  );
  const hasDates = Boolean(f.from && f.to);

  async function submit() {
    const body: NewFestival = {
      id: f.id.trim(),
      name_ja: f.name_ja,
      name_en: f.name_en,
      place_ids: f.place_ids,
      // Only plantings of places still chosen.
      planting_ids: f.planting_ids.filter((id) =>
        chosen.some((p) => p.plantings.some((pl) => pl.id === id)),
      ),
      official_url: f.urls.trim(),
      social_urls: lines(f.socialUrls),
      year: Number(f.year),
      from: f.from,
      to: f.to,
      dates_announced: hasDates && f.dates_announced,
    };
    setBusy(true);
    const r = await post('/__photo-tool/new-festival', body).catch(
      (e: unknown) => ({ ok: false, error: String(e) }) as NewFileResponse,
    );
    setBusy(false);
    setRes(r);
    if (r.ok) {
      setF(empty);
      onCreated();
    }
  }

  return (
    <section className="new-form">
      <h2>New festival</h2>
      <Field label="id" hint="permanent slug, e.g. mito-ume-matsuri">
        <input value={f.id} onChange={(e) => set({ id: e.target.value })} />
      </Field>
      <Field label="name_ja">
        <input value={f.name_ja} onChange={(e) => set({ name_ja: e.target.value })} />
      </Field>
      <Field label="name_en">
        <input value={f.name_en} onChange={(e) => set({ name_en: e.target.value })} />
      </Field>
      <Field label="place_ids">
        <input placeholder="filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </Field>
      <div className="checklist">
        {shown.map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              checked={f.place_ids.includes(p.id)}
              onChange={() => set({ place_ids: toggle(f.place_ids, p.id) })}
            />
            {p.name_ja} · {p.id}
            {!p.enabled && <span className="muted"> (disabled)</span>}
          </label>
        ))}
      </div>
      <Field label="planting_ids" hint="the plantings it celebrates (at least one)">
        <span />
      </Field>
      <div className="checklist">
        {chosen.length === 0 && <span className="muted small">choose a place first</span>}
        {chosen.flatMap((p) =>
          p.plantings.map((pl) => (
            <label key={pl.id}>
              <input
                type="checkbox"
                checked={f.planting_ids.includes(pl.id)}
                onChange={() => set({ planting_ids: toggle(f.planting_ids, pl.id) })}
              />
              {pl.id} <span className="muted">({pl.species})</span>
            </label>
          )),
        )}
      </div>
      <Field label="official_url" hint="one URL: the organiser's or venue's own page">
        <input value={f.urls} onChange={(e) => set({ urls: e.target.value })} />
      </Field>
      <Field
        label="social_urls"
        hint="the place's or organiser's own accounts (X, Instagram, Facebook, YouTube, LINE, TikTok), one per line"
      >
        <textarea
          rows={2}
          value={f.socialUrls}
          onChange={(e) => set({ socialUrls: e.target.value })}
        />
      </Field>
      <h3>First edition</h3>
      <Field label="from">
        <input
          type="date"
          value={f.from}
          onChange={(e) =>
            set({
              from: e.target.value,
              ...(e.target.value ? { year: e.target.value.slice(0, 4) } : {}),
            })
          }
        />
      </Field>
      <Field label="to">
        <input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
      </Field>
      <Field label="year" hint={`edition id: ${f.id.trim() || '<id>'}-${f.year}`}>
        <input
          type="number"
          value={f.year}
          disabled={Boolean(f.from)}
          onChange={(e) => set({ year: e.target.value })}
        />
      </Field>
      <Field label="dates_announced" hint={hasDates ? undefined : 'needs from and to'}>
        <input
          type="checkbox"
          disabled={!hasDates}
          checked={hasDates && f.dates_announced}
          onChange={(e) => set({ dates_announced: e.target.checked })}
        />
      </Field>
      <button disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking…' : 'Create festival file'}
      </button>
      <Result res={res} />
    </section>
  );
}
