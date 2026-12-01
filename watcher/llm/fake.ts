// A provider for tests: returns a fixed answer (or one made from the request), records the requests.

import type { LlmProvider, LlmRequest } from '../read-pages-llm.ts';

export function fakeProvider(
  answer: unknown | ((req: LlmRequest) => unknown),
): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    name: 'fake',
    requests,
    async read(req) {
      requests.push(req);
      const a = typeof answer === 'function' ? (answer as (r: LlmRequest) => unknown)(req) : answer;
      if (a instanceof Error) throw a;
      return a;
    },
  };
}
