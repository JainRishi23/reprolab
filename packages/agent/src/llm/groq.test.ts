import { describe, expect, it } from 'vitest';
import { createGroqProvider, estimateTokens, parseResetHeader } from './groq.js';
import { LlmUnavailableError } from './provider.js';

const KEY = 'gsk_SECRET_KEY_VALUE_do_not_leak';

interface Call {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
  at: number;
}

function harness(
  responses: (() => Response)[],
  options: { minIntervalMs?: number; maxTotalWaitMs?: number; model?: string } = {},
) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const clock = { ms: 1_000_000 };
  const fetchFn: typeof fetch = (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      headers: new Headers(init?.headers),
      body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>,
      at: clock.ms,
    });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (!next) throw new Error('no response configured');
    return Promise.resolve(next());
  };
  const provider = createGroqProvider({
    apiKey: KEY,
    model: options.model ?? 'openai/gpt-oss-120b',
    minIntervalMs: options.minIntervalMs ?? 0,
    ...(options.maxTotalWaitMs === undefined ? {} : { maxTotalWaitMs: options.maxTotalWaitMs }),
    fetchFn,
    now: () => clock.ms,
    sleep: (ms) => {
      sleeps.push(ms);
      clock.ms += ms;
      return Promise.resolve();
    },
  });
  return { provider, calls, sleeps, clock };
}

const ok = (content = '{"a":1}', headers: Record<string, string> = {}) => (): Response =>
  Response.json(
    { choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } },
    { headers },
  );
const status = (code: number, headers: Record<string, string> = {}) => (): Response =>
  Response.json({ error: { message: `key ${KEY} is bad`, type: 'x' } }, { status: code, headers });

const request = { system: 'You are a tester.', user: 'Reply in JSON.' };

describe('Groq provider: the request', () => {
  it('posts to the chat endpoint with the model, both messages and JSON mode', async () => {
    const h = harness([ok()]);
    const response = await h.provider.complete(request);

    expect(response).toEqual({ text: '{"a":1}', promptTokens: 10, completionTokens: 5 });
    const call = h.calls[0];
    expect(call?.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(call?.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(call?.body).toMatchObject({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: 'You are a tester.' },
        { role: 'user', content: 'Reply in JSON.' },
      ],
      temperature: 0,
      response_format: { type: 'json_object' },
      reasoning_effort: 'low',
      include_reasoning: false,
    });
  });

  it('takes the model name from its settings, and sends reasoning options only to gpt-oss', async () => {
    const h = harness([ok()], { model: 'llama-3.3-70b-versatile' });
    await h.provider.complete(request);
    expect(h.calls[0]?.body.model).toBe('llama-3.3-70b-versatile');
    expect(h.calls[0]?.body).not.toHaveProperty('reasoning_effort');
  });

  it('never puts the API key in the request body', async () => {
    const h = harness([ok()]);
    await h.provider.complete(request);
    expect(JSON.stringify(h.calls[0]?.body)).not.toContain(KEY);
  });
});

describe('Groq provider: rate limits', () => {
  it('waits as long as the retry-after header says, then tries again', async () => {
    const h = harness([status(429, { 'retry-after': '7' }), ok()]);
    await h.provider.complete(request);
    expect(h.calls).toHaveLength(2);
    expect(h.sleeps).toEqual([7000]);
  });

  it('backs off 2s, 4s, 8s when a 429 has no retry-after header', async () => {
    const h = harness([status(429), status(429), status(429), ok()]);
    await h.provider.complete(request);
    expect(h.sleeps).toEqual([2000, 4000, 8000]);
  });

  it('retries a server error', async () => {
    const h = harness([status(503), ok()]);
    await h.provider.complete(request);
    expect(h.calls).toHaveLength(2);
  });

  it('keeps a minimum gap between requests', async () => {
    const h = harness([ok()], { minIntervalMs: 6500 });
    await h.provider.complete(request);
    await h.provider.complete(request);
    await h.provider.complete(request);
    expect(h.calls.map((call) => call.at - (h.calls[0]?.at ?? 0))).toEqual([0, 6500, 13000]);
  });

  it('waits for the token reset when the next request would not fit', async () => {
    // The first answer says: 100 tokens left, reset in 12 seconds.
    const h = harness([
      ok('{"a":1}', { 'x-ratelimit-remaining-tokens': '100', 'x-ratelimit-reset-tokens': '12s' }),
      ok(),
    ]);
    await h.provider.complete(request);
    await h.provider.complete({ ...request, maxOutputTokens: 700 });
    expect(h.sleeps).toEqual([12000]);
  });

  it('does not wait when enough tokens are left', async () => {
    const h = harness([
      ok('{"a":1}', { 'x-ratelimit-remaining-tokens': '7000', 'x-ratelimit-reset-tokens': '12s' }),
      ok(),
    ]);
    await h.provider.complete(request);
    await h.provider.complete({ ...request, maxOutputTokens: 700 });
    expect(h.sleeps).toEqual([]);
  });

  it('gives up when the waiting adds up to more than the run can afford', async () => {
    const h = harness([status(429, { 'retry-after': '200' })], { maxTotalWaitMs: 300_000 });
    const error = await h.provider.complete(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect((error as Error).message).toContain('rate limited');
    // One wait of 200s fits. The second would pass the limit, so it stops.
    expect(h.sleeps).toEqual([200_000]);
  });

  it('gives up after six attempts', async () => {
    const h = harness([status(500)]);
    await expect(h.provider.complete(request)).rejects.toThrow(LlmUnavailableError);
    expect(h.calls).toHaveLength(6);
  });
});

describe('Groq provider: errors', () => {
  it.each([400, 401, 403, 404, 413])('does not retry status %s', async (code) => {
    const h = harness([status(code)]);
    const error = await h.provider.complete(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect((error as Error).message).toContain(String(code));
    expect(h.calls).toHaveLength(1);
  });

  it('never repeats the API key in an error, even when the server echoes it', async () => {
    const h = harness([status(401)]);
    const error = await h.provider.complete(request).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain(KEY);
  });

  it('reports a network failure without the key', async () => {
    const h = harness([
      () => {
        throw new TypeError(`fetch failed with ${KEY}`);
      },
    ]);
    const error = await h.provider.complete(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect((error as Error).message).not.toContain(KEY);
    expect(h.calls).toHaveLength(6);
  });

  it('treats an empty answer as empty text, for the JSON check to reject', async () => {
    const h = harness([() => Response.json({ choices: [] })]);
    expect((await h.provider.complete(request)).text).toBe('');
  });
});

describe('helpers', () => {
  it.each([
    ['7.66s', 7660],
    ['2m59.56s', 179_560],
    ['450ms', 450],
    ['1m', 60_000],
    ['0s', 0],
  ])('reads the reset header %s as %s ms', (value, ms) => {
    expect(parseResetHeader(value)).toBe(ms);
  });

  it.each([null, '', 'soon', '12'])('reads the reset header %j as unknown', (value) => {
    expect(parseResetHeader(value)).toBeNull();
  });

  it('estimates about four characters per token', () => {
    expect(estimateTokens('x'.repeat(400))).toBe(100);
  });
});
