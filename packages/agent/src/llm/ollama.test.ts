import { describe, expect, it } from 'vitest';
import { providerFromEnv } from './fromEnv.js';
import { createOllamaProvider } from './ollama.js';
import { LlmUnavailableError } from './provider.js';

describe('Ollama provider', () => {
  it('posts one non-streaming chat request with the schema as the format', async () => {
    let seenUrl = '';
    let seenBody: Record<string, unknown> = {};
    const provider = createOllamaProvider({
      model: 'qwen3:8b',
      fetchFn: (input, init) => {
        seenUrl = typeof input === 'string' ? input : '';
        seenBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
        return Promise.resolve(
          Response.json({ message: { content: '{"a":1}' }, prompt_eval_count: 9, eval_count: 4 }),
        );
      },
    });
    const schema = { type: 'object', properties: { a: { type: 'number' } } };
    const response = await provider.complete({ system: 's', user: 'u', jsonSchema: schema });

    expect(seenUrl).toBe('http://localhost:11434/api/chat');
    expect(seenBody).toMatchObject({
      model: 'qwen3:8b',
      stream: false,
      format: schema,
      options: { temperature: 0 },
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' },
      ],
    });
    expect(response).toEqual({ text: '{"a":1}', promptTokens: 9, completionTokens: 4 });
  });

  it('says clearly when Ollama is not running', async () => {
    const provider = createOllamaProvider({
      model: 'm',
      fetchFn: () => Promise.reject(new TypeError('fetch failed')),
    });
    const error = await provider.complete({ system: 's', user: 'u' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect((error as Error).message).toContain('Is it running?');
  });

  it('reports a bad status', async () => {
    const provider = createOllamaProvider({
      model: 'm',
      fetchFn: () => Promise.resolve(new Response('model not found', { status: 404 })),
    });
    await expect(provider.complete({ system: 's', user: 'u' })).rejects.toThrow('status 404');
  });
});

describe('providerFromEnv', () => {
  it('uses Groq by default, with the model from LLM_MODEL', () => {
    const provider = providerFromEnv({ LLM_MODEL: 'openai/gpt-oss-120b', GROQ_API_KEY: 'k' });
    expect(provider.name).toBe('groq');
    expect(provider.model).toBe('openai/gpt-oss-120b');
  });

  it('uses Ollama when asked, with no key needed', () => {
    const provider = providerFromEnv({ LLM_PROVIDER: 'ollama', LLM_MODEL: 'qwen3:8b' });
    expect(provider.name).toBe('ollama');
    expect(provider.model).toBe('qwen3:8b');
  });

  it('has no built-in model name: LLM_MODEL is required', () => {
    expect(() => providerFromEnv({ GROQ_API_KEY: 'k' })).toThrow('LLM_MODEL is not set');
  });

  it('requires a key for Groq, and names the setting without printing a value', () => {
    expect(() => providerFromEnv({ LLM_MODEL: 'm' })).toThrow('GROQ_API_KEY is not set');
  });

  it('refuses an unknown provider', () => {
    expect(() => providerFromEnv({ LLM_PROVIDER: 'openai', LLM_MODEL: 'm' })).toThrow(
      'must be "groq" or "ollama"',
    );
  });
});
