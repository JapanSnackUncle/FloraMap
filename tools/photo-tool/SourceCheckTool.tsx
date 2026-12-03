// The Source Check tab: every planting, event and illumination with the sources.yaml entries
// that cover it, those with none first. Saves nothing.

import { useEffect, useState, type ReactNode } from 'react';
import { DATA_REBUILT_EVENT, type CheckedItem, type SourceCheckResponse } from './api.ts';
import { SOURCES_HASH } from './shared.ts';

export function SourceCheckTool({ tabs, active }: { tabs: ReactNode; active: boolean }) {
  const [items, setItems] = useState<CheckedItem[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [hideDisabled, setHideDisabled] = useState(false);

  useEffect(() => {
    if (!active) return;
    history.replaceState(null, '', `#${SOURCES_HASH}`);
    const load = () =>
      void fetch('/__photo-tool/source-check')
        .then((r) => {
          if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
          return r.json() as Promise<SourceCheckResponse>;
        })
        .then(
          (r) => {
            setItems(r.items);
            setLoadError('');
          },
          (e: unknown) => setLoadError(`Couldn't load the sources: ${String(e)}`),
        );
    load();
    import.meta.hot?.on(DATA_REBUILT_EVENT, load);
    return () => import.meta.hot?.off(DATA_REBUILT_EVENT, load);
  }, [active]);

  const shown = (items ?? []).filter((i) => !hideDisabled || i.enabled);
  const without = shown.filter((i) => i.sources.length === 0);
  const withSources = shown.filter((i) => i.sources.length > 0);

  return (
    <div className="tool">
      <header>
        {tabs}
        <label>
          <input
            type="checkbox"
            checked={hideDisabled}
            onChange={(e) => setHideDisabled(e.target.checked)}
          />{' '}
          Hide disabled places
        </label>
      </header>
      {loadError && <p className="error">{loadError}</p>}
      {!items && !loadError && <p className="muted">Loading…</p>}
      {items && (
        <div className="sources">
          <Group title="No sources" items={without} />
          <Group title="Has sources" items={withSources} />
        </div>
      )}
    </div>
  );
}

function Group({ title, items }: { title: string; items: CheckedItem[] }) {
  const count = (type: CheckedItem['type']) => items.filter((i) => i.type === type).length;
  return (
    <section>
      <h2>
        {title} ({items.length})
      </h2>
      <p className="muted small">
        {count('planting')} plantings · {count('event')} events · {count('illumination')}{' '}
        illuminations
      </p>
      {items.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Type</th>
              <th>Place</th>
              <th>Name</th>
              <th>Sources</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={`${i.type}/${i.id}`}>
                <td>{i.type}</td>
                <td>
                  {i.place}
                  {!i.enabled && <span className="warn small"> disabled</span>}
                </td>
                <td>
                  {i.name}
                  <br />
                  <code className="muted">{i.id}</code>
                </td>
                <td>
                  {i.sources.length === 0 && <span className="error">none</span>}
                  {i.sources.map((s) => (
                    <div key={s.id} className="source">
                      <a href={s.url} target="_blank" rel="noreferrer">
                        {s.name_ja}
                      </a>
                      <span className="muted small">
                        {' '}
                        vetted: {s.vetted}
                        {s.index && ' · index'}
                        {s.browser && ' · browser'}
                      </span>
                      <div className="muted small url">{s.url}</div>
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
