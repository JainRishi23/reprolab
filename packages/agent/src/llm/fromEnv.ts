import { createGroqProvider } from './groq.js';
import { createOllamaProvider } from './ollama.js';
import type { LlmProvider } from './provider.js';

/**
 * Picks the LLM from settings:
 *   LLM_PROVIDER  "groq" (default) or "ollama"
 *   LLM_MODEL     the model name. Never hard-coded in the agent.
 *   GROQ_API_KEY  only for Groq. A secret: it is read here and nowhere else.
 *   OLLAMA_URL    only for Ollama, default http://localhost:11434
 */
export function providerFromEnv(env: Record<string, string | undefined>): LlmProvider {
  const provider = env.LLM_PROVIDER ?? 'groq';
  const model = env.LLM_MODEL;
  if (model === undefined || model === '') {
    throw new Error('LLM_MODEL is not set.');
  }
  if (provider === 'groq') {
    const apiKey = env.GROQ_API_KEY;
    if (apiKey === undefined || apiKey === '') {
      throw new Error('GROQ_API_KEY is not set.');
    }
    const minIntervalMs = env.LLM_MIN_INTERVAL_MS === undefined ? undefined : Number(env.LLM_MIN_INTERVAL_MS);
    return createGroqProvider({
      apiKey,
      model,
      ...(minIntervalMs !== undefined && Number.isFinite(minIntervalMs) ? { minIntervalMs } : {}),
    });
  }
  if (provider === 'ollama') {
    return createOllamaProvider({
      model,
      ...(env.OLLAMA_URL === undefined ? {} : { baseUrl: env.OLLAMA_URL }),
    });
  }
  throw new Error('LLM_PROVIDER must be "groq" or "ollama".');
}
