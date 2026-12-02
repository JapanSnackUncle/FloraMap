// The New tab's source form: appends one entry to data/sources.yaml (via server.ts), kept only
// if the data check passes with it.

import { useState } from 'react';
import type { NewFileResponse, NewOptionsResponse, NewSource } from './api.ts';
import { Field, Result } from './new-form-parts.tsx';
import { post, toggle } from './shared.ts';
import { VETTED } from './new-files.ts';

export function SourceForm({
  options,
  onCreated,
}: {
  options: NewOptionsResponse;
  onCreated: () => void;
}) {
  const empty = {
    id: '',
    name_ja: '',
    publisher: '',
    url: '',
    format: '',
    vetted: 'no' as NewSource['vetted'],
    index: false,
    browser: false,
    place_ids: [] as string[],
    planting_ids: [] as string[],
    illumination_ids: [] as string[],
    festival_ids: [] as string[],
    editor_notes: '',
  };
  const [f, setF] = useState(empty);
  const [filter, setFilter] = useState('');
  const [res, setRes] = useState<NewFileResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof f>) => setF((x) => ({ ...x, ...change }));

  const shown = options.places.filter(
    (p) => f.place_ids.includes(p.id) || `${p.id} ${p.name_ja}`.includes(filter.trim()),
  );
  const chosen = options.places.filter((p) => f.place_ids.includes(p.id));
  const plantings = chosen.flatMap((p) => p.plantings);
  const illuminations = chosen.flatMap((p) => p.illuminations);

  async function submit() {
    const body: NewSource = {
      id: f.id.trim(),
      name_ja: f.name_ja,
      publisher: f.publisher,
      url: f.url,
      format: f.format,
      vetted: f.vetted,
      index: f.index,
      browser: f.browser,
      // Only features of places still chosen.
      planting_ids: f.planting_ids.filter((id) => plantings.some((p) => p.id === id)),
      illumination_ids: f.illumination_ids.filter((id) => illuminations.includes(id)),
      festival_ids: f.festival_ids,
      editor_notes: f.editor_notes,
    };
    setBusy(true);
    const r = await post('/__photo-tool/new-source', body);
    setBusy(false);
    setRes(r);
    if (r.ok) {
      setF(empty);
      onCreated();
    }
  }

  const text = (key: 'id' | 'name_ja' | 'publisher' | 'url' | 'format', hint?: string) => (
    <Field label={key} hint={hint}>
      <input value={f[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </Field>
  );
  const check = (checked: boolean, onChange: () => void) => (
    <input type="checkbox" checked={checked} onChange={onChange} />
  );

  return (
    <section className="new-form">
      <h2>New source</h2>
      <p className="muted small">
        Added to the end of data/sources.yaml. It must cover at least one planting, festival or
        illumination.
      </p>
      {text('id', 'permanent slug, e.g. kodokan-status')}
      {text('name_ja')}
      {text('publisher')}
      {text('url', 'the page the watcher reads')}
      {text('format', 'how the page reports; sent to the watcher’s model as a hint')}
      <Field label="vetted" hint="have you checked the page carries everything listed below?">
        <select
          value={f.vetted}
          onChange={(e) => set({ vetted: e.target.value as NewSource['vetted'] })}
        >
          {VETTED.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="index" hint="the URL lists the pages that carry the status">
        {check(f.index, () => set({ index: !f.index }))}
      </Field>
      <Field label="fetch: browser" hint="the page is built by JavaScript">
        {check(f.browser, () => set({ browser: !f.browser }))}
      </Field>
      <Field label="places" hint="pick places to list their plantings and illuminations">
        <input placeholder="filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </Field>
      <div className="checklist">
        {shown.map((p) => (
          <label key={p.id}>
            {check(f.place_ids.includes(p.id), () => set({ place_ids: toggle(f.place_ids, p.id) }))}
            {p.name_ja} · {p.id}
            {!p.enabled && <span className="muted"> (disabled)</span>}
          </label>
        ))}
      </div>
      <Field label="planting_ids / illumination_ids">
        <span />
      </Field>
      <div className="checklist">
        {chosen.length === 0 && <span className="muted small">choose a place first</span>}
        {plantings.map((pl) => (
          <label key={pl.id}>
            {check(f.planting_ids.includes(pl.id), () =>
              set({ planting_ids: toggle(f.planting_ids, pl.id) }),
            )}
            {pl.id} <span className="muted">({pl.species})</span>
          </label>
        ))}
        {illuminations.map((id) => (
          <label key={id}>
            {check(f.illumination_ids.includes(id), () =>
              set({ illumination_ids: toggle(f.illumination_ids, id) }),
            )}
            {id} <span className="muted">(illumination)</span>
          </label>
        ))}
      </div>
      <Field label="festival_ids" hint="festivals whose dates it announces">
        <span />
      </Field>
      <div className="checklist">
        {options.festivals.map((fe) => (
          <label key={fe.id}>
            {check(f.festival_ids.includes(fe.id), () =>
              set({ festival_ids: toggle(f.festival_ids, fe.id) }),
            )}
            {fe.name_ja} · {fe.id}
          </label>
        ))}
      </div>
      <Field label="editor_notes" hint="private">
        <textarea
          rows={2}
          value={f.editor_notes}
          onChange={(e) => set({ editor_notes: e.target.value })}
        />
      </Field>
      <button disabled={busy} onClick={() => void submit()}>
        {busy ? 'Checking…' : 'Add source'}
      </button>
      <Result res={res} />
    </section>
  );
}
