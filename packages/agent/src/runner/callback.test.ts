import { describe, expect, it } from 'vitest';
import type { RunnerEvent } from '@reprolab/shared';
import {
  HEADER_EVENT_ID,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  verifyCallback,
} from '@reprolab/shared/hmac';
import { CallbackError, createCallbackClient } from './callback.js';

const SECRET = 'runner-secret-0123456789abcdef-0123456789';
const runId = 'a'.repeat(24);
const event: RunnerEvent = { type: 'stage', runId, stage: 'setup' };

interface Call {
  url: string;
  headers: Headers;
  body: string;
}

function harness(responses: (() => Response)[]): {
  calls: Call[];
  sleeps: number[];
  clock: { ms: number };
  send: (event: RunnerEvent) => Promise<void>;
} {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const clock = { ms: 1_766_534_400_000 };
  const fetchFn: typeof fetch = (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : '',
    });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (!next) throw new Error('no response configured');
    return Promise.resolve(next());
  };
  const client = createCallbackClient({
    apiBaseUrl: 'https://api.example',
    secret: SECRET,
    fetchFn,
    now: () => clock.ms,
    sleep: (ms) => {
      sleeps.push(ms);
      clock.ms += ms;
      return Promise.resolve();
    },
  });
  return { calls, sleeps, clock, send: client.send };
}

const ok = (): Response => Response.json({ ok: true });
const fail = (status: number, error: string) => (): Response =>
  Response.json({ error, message: 'x' }, { status });

describe('callback client', () => {
  it('posts to the run and signs the exact body so the API accepts it', async () => {
    const h = harness([ok]);
    await h.send(event);

    expect(h.calls).toHaveLength(1);
    const call = h.calls[0];
    expect(call?.url).toBe(`https://api.example/api/internal/runs/${runId}/events`);
    expect(JSON.parse(call?.body ?? '')).toEqual(event);

    // Check it with the same function the API uses.
    const verdict = verifyCallback({
      secret: SECRET,
      timestamp: call?.headers.get(HEADER_TIMESTAMP) ?? undefined,
      eventId: call?.headers.get(HEADER_EVENT_ID) ?? undefined,
      signature: call?.headers.get(HEADER_SIGNATURE) ?? undefined,
      body: call?.body ?? '',
      nowSeconds: Math.floor(h.clock.ms / 1000),
    });
    expect(verdict.ok).toBe(true);
  });

  it('never sends the secret itself', async () => {
    const h = harness([ok]);
    await h.send(event);
    const call = h.calls[0];
    expect(call?.body).not.toContain(SECRET);
    expect([...(call?.headers.values() ?? [])].join(' ')).not.toContain(SECRET);
  });

  it('retries a server error with the same event id and a fresh timestamp', async () => {
    const h = harness([fail(503, 'internal'), fail(500, 'internal'), ok]);
    await h.send(event);

    expect(h.calls).toHaveLength(3);
    const ids = h.calls.map((c) => c.headers.get(HEADER_EVENT_ID));
    expect(new Set(ids).size).toBe(1);
    const stamps = h.calls.map((c) => c.headers.get(HEADER_TIMESTAMP));
    expect(new Set(stamps).size).toBe(3);
    // Waits get longer: 1 second, then 2 seconds.
    expect(h.sleeps).toEqual([1000, 2000]);
  });

  it('uses a new event id for each event', async () => {
    const h = harness([ok]);
    await h.send(event);
    await h.send({ type: 'stage', runId, stage: 'exploring' });
    expect(h.calls[0]?.headers.get(HEADER_EVENT_ID)).not.toBe(
      h.calls[1]?.headers.get(HEADER_EVENT_ID),
    );
  });

  it('treats "duplicate event" as success: an earlier attempt already arrived', async () => {
    const h = harness([fail(502, 'internal'), fail(409, 'duplicate_event')]);
    await expect(h.send(event)).resolves.toBeUndefined();
    expect(h.calls).toHaveLength(2);
  });

  it('retries when the network fails', async () => {
    const h = harness([
      () => {
        throw new TypeError('fetch failed');
      },
      ok,
    ]);
    await h.send(event);
    expect(h.calls).toHaveLength(2);
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'not_found'],
    [409, 'run_finished'],
    [422, 'invalid_request'],
  ])('does not retry a %s answer', async (status, code) => {
    const h = harness([fail(status, code)]);
    const error = await h.send(event).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CallbackError);
    expect((error as CallbackError).status).toBe(status);
    expect(h.calls).toHaveLength(1);
  });

  it('gives up after 5 attempts and says why, without the secret', async () => {
    const h = harness([fail(500, 'internal')]);
    const error = await h.send(event).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CallbackError);
    expect((error as Error).message).toContain('5 attempts');
    expect((error as Error).message).not.toContain(SECRET);
    expect(h.calls).toHaveLength(5);
    expect(h.sleeps).toEqual([1000, 2000, 4000, 8000]);
  });

  it('refuses to send an event that breaks the schema', async () => {
    const h = harness([ok]);
    const bad = { type: 'stage', runId, stage: 'done' } as unknown as RunnerEvent;
    await expect(h.send(bad)).rejects.toThrow();
    expect(h.calls).toHaveLength(0);
  });
});
