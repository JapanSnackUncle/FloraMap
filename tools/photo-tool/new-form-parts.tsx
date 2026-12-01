// Components the New tab's forms share (NewTool.tsx, NewSourceForm.tsx).

import type { ReactNode } from 'react';
import type { NewFileResponse } from './api.ts';

export function Field(props: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.children}
      {props.hint && <span className="muted small">{props.hint}</span>}
    </label>
  );
}

export function Result({ res }: { res: NewFileResponse | null }) {
  if (!res) return null;
  return res.ok ? (
    <pre className="ok">
      Created {res.file}. Data check: {res.check}
    </pre>
  ) : (
    <pre className="error">{res.error}</pre>
  );
}
