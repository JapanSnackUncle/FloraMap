// The New tab's result line (NewTool.tsx).

import type { NewFileResponse } from './api.ts';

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
