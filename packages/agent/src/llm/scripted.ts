import type { LlmProvider, LlmRequest, LlmResponse } from './provider.js';

/**
 * A stand-in for an LLM, used only by tests. It is NOT an AI.
 *
 * A test supplies a function that looks at the prompt and returns the text a
 * model might have written. That makes the whole agent loop testable with no
 * network, no key and no randomness. A result produced with this must never
 * be shown as an AI result.
 */
export type Script = (request: LlmRequest, callNumber: number) => string | Promise<string>;

export function createScriptedProvider(script: Script): LlmProvider & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: 'scripted',
    model: 'scripted-not-an-ai',
    calls,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      calls.push(request);
      return { text: await script(request, calls.length) };
    },
  };
}
