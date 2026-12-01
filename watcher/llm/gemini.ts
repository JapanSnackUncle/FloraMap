// Gemini behind the LlmProvider interface (read-pages-llm.ts). Free tier first (plan A8).
// Key: GEMINI_API_KEY (local .env, git-ignored; a GitHub secret in Actions).
// Model: GEMINI_MODEL, else DEFAULT_GEMINI_MODEL. The eval compares models (watcher/eval/).

import { ApiError, GoogleGenAI } from '@google/genai';
import type { LlmProvider, LlmRequest } from '../read-pages-llm.ts';

/** Chosen by the eval (2026-12-01): 500 calls a day free; 3.8 Flash only 20. Names: the key's model list. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
/** A rate-limited or failed call is retried once after this long (free tier: per-minute limits). */
export const RETRY_AFTER_MS = 30_000;

export function geminiProvider(
  model = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
  apiKey = process.env.GEMINI_API_KEY,
): LlmProvider {
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set (put it in .env, see README)');
  const ai = new GoogleGenAI({ apiKey });
  return {
    name: `gemini:${model}`,
    async read(req: LlmRequest) {
      const parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] = [
        { text: req.prompt },
      ];
      if (req.screenshot)
        parts.push({
          inlineData: { mimeType: 'image/png', data: req.screenshot.toString('base64') },
        });
      const call = () =>
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: req.system,
            responseMimeType: 'application/json',
            responseJsonSchema: geminiSchema(req.jsonSchema),
            temperature: 0,
          },
        });
      let res;
      try {
        res = await call();
      } catch (e) {
        if (!(e instanceof ApiError) || (e.status !== 429 && e.status < 500)) throw e;
        await new Promise((ok) => setTimeout(ok, RETRY_AFTER_MS));
        res = await call();
      }
      const text = res.text;
      if (!text)
        throw new Error(`empty answer (${res.candidates?.[0]?.finishReason ?? 'no reason'})`);
      return JSON.parse(text);
    },
  };
}

/** The JSON Schema keywords Gemini accepts (GenerateContentConfig.responseJsonSchema). */
const ALLOWED = new Set([
  '$id',
  '$defs',
  '$ref',
  '$anchor',
  'type',
  'format',
  'title',
  'description',
  'enum',
  'items',
  'prefixItems',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'anyOf',
  'oneOf',
  'properties',
  'additionalProperties',
  'required',
  'propertyOrdering',
]);

/** Drops keywords Gemini doesn't take ($schema, pattern…); property names are kept as they are. */
export function geminiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(geminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!ALLOWED.has(k)) continue;
    out[k] =
      k === 'properties' || k === '$defs'
        ? Object.fromEntries(Object.entries(v as object).map(([n, s]) => [n, geminiSchema(s)]))
        : geminiSchema(v);
  }
  return out;
}
