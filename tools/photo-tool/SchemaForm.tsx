// The New tab's generic form: one input per schema field (new-files.ts `formFields`), nested
// objects as boxes and lists of objects as repeatable boxes, each field with its hint from the
// sample file. A field the schema gains shows up here with no change. `custom` swaps in a
// friendlier input for a few fields (a municipality picker, ID checklists).

import type { ReactNode } from 'react';
import type { FormField } from './new-files.ts';

export type Values = Record<string, unknown>;

/** Replaces a field's input: a node, null to hide the field, or undefined for the usual input.
 *  `input` renders the usual one. */
export type Custom = (
  f: FormField,
  value: unknown,
  set: (v: unknown) => void,
  input: () => ReactNode,
) => ReactNode | null | undefined;

interface Props {
  fields: FormField[];
  values: Values;
  onChange: (v: Values) => void;
  custom?: Custom;
  /** Placeholder text for a field, by path. */
  placeholder?: (path: string) => string | undefined;
}

/** Free text that may run to several lines (hours, fees, notes). */
const isLong = (f: FormField) =>
  f.type === 'text' &&
  /_(ja|en)$|notes|format/.test(f.key) &&
  !/^name_|address|variety|season/.test(f.key);

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

export function Hint({ text }: { text: string }) {
  return text ? <span className="muted small hint">{text}</span> : null;
}

export function Row(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.children}
      {props.hint && <Hint text={props.hint} />}
    </label>
  );
}

const labelOf = (f: FormField) => f.key + (f.required ? ' *' : '');

export function SchemaFields({ fields, values, onChange, custom, placeholder }: Props) {
  return (
    <>
      {fields.map((f) => {
        const value = values[f.key];
        const set = (v: unknown) => onChange({ ...values, [f.key]: v });
        const input = () => (
          <FieldInput
            key={f.key}
            f={f}
            value={value}
            set={set}
            custom={custom}
            placeholder={placeholder}
          />
        );
        const swapped = custom?.(f, value, set, input);
        return swapped === undefined ? input() : <div key={f.key}>{swapped}</div>;
      })}
    </>
  );
}

function FieldInput(props: {
  f: FormField;
  value: unknown;
  set: (v: unknown) => void;
  custom?: Custom;
  placeholder?: (path: string) => string | undefined;
}) {
  const { f, value, set } = props;
  const ph = props.placeholder?.(f.path);
  switch (f.type) {
    case 'object':
      return (
        <fieldset className="schema-box">
          <legend>{labelOf(f)}</legend>
          <Hint text={f.hint} />
          <SchemaFields
            fields={f.fields}
            values={(value as Values) ?? {}}
            onChange={set}
            custom={props.custom}
            placeholder={props.placeholder}
          />
        </fieldset>
      );
    case 'objects': {
      const items = Array.isArray(value) ? (value as Values[]) : f.min > 0 ? [{}] : [];
      const setItem = (i: number, v: Values | null) =>
        set(v === null ? items.filter((_, j) => j !== i) : items.map((x, j) => (j === i ? v : x)));
      return (
        <fieldset className="schema-box">
          <legend>{labelOf(f)}</legend>
          <Hint text={f.hint} />
          {items.map((item, i) => (
            <div className="schema-item" key={i}>
              <SchemaFields
                fields={f.fields}
                values={item}
                onChange={(v) => setItem(i, v)}
                custom={props.custom}
                placeholder={props.placeholder}
              />
              {items.length > f.min && (
                <button type="button" onClick={() => setItem(i, null)}>
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => set([...items, {}])}>
            Add to {f.key}
          </button>
        </fieldset>
      );
    }
    case 'fixed':
      return (
        <Row label={f.key} hint={f.hint}>
          <code>{String(f.value)}</code>
        </Row>
      );
    case 'boolean':
      return (
        <Row label={labelOf(f)} hint={f.hint}>
          {f.required ? (
            <input
              type="checkbox"
              checked={value === true}
              onChange={(e) => set(e.target.checked)}
            />
          ) : (
            <select value={str(value)} onChange={(e) => set(e.target.value)}>
              <option value="">(left out)</option>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          )}
        </Row>
      );
    case 'flag':
      return (
        <Row label={labelOf(f)} hint={f.hint}>
          <input type="checkbox" checked={value === true} onChange={(e) => set(e.target.checked)} />
        </Row>
      );
    case 'enum':
      return (
        <Row label={labelOf(f)} hint={f.hint}>
          <select value={str(value)} onChange={(e) => set(e.target.value)}>
            <option value="">{f.required ? 'Choose…' : '(left out)'}</option>
            {f.options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </Row>
      );
    case 'list':
      if (f.item === 'enum') {
        const chosen = Array.isArray(value) ? (value as string[]) : [];
        return (
          <Row label={labelOf(f)} hint={f.hint}>
            <span className="inline-checks">
              {f.options!.map((o) => (
                <label key={o}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(o)}
                    onChange={() =>
                      set(
                        chosen.includes(o)
                          ? chosen.filter((x) => x !== o)
                          : f.options!.filter((x) => x === o || chosen.includes(x)),
                      )
                    }
                  />
                  {o}
                </label>
              ))}
            </span>
          </Row>
        );
      }
      return (
        <Row label={labelOf(f)} hint={f.hint}>
          <textarea
            rows={2}
            placeholder={ph ?? 'one per line'}
            value={Array.isArray(value) ? value.join('\n') : str(value)}
            onChange={(e) => set(e.target.value)}
          />
        </Row>
      );
    default:
      return (
        <Row label={labelOf(f)} hint={f.hint}>
          {isLong(f) ? (
            <textarea
              rows={2}
              placeholder={ph}
              value={str(value)}
              onChange={(e) => set(e.target.value)}
            />
          ) : (
            <input
              type={f.type === 'date' ? 'date' : 'text'}
              inputMode={f.type === 'number' ? 'decimal' : undefined}
              placeholder={ph}
              value={str(value)}
              onChange={(e) => set(e.target.value)}
            />
          )}
        </Row>
      );
  }
}
