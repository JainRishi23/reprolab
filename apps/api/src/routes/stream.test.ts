import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RunViewSchema, type RunView } from '@reprolab/shared';
import { createApp } from '../app.js';
import { silentLogger } from '../logger.js';
import { RunStream } from '../services/stream.js';
import {
  FakeDispatcher,
  clearDb,
  connectTestDb,
  createTestApp,
  disconnectTestDb,
  postEvent,
  startRun,
  testConfig,
  type TestContext,
} from '../test/helpers.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearDb);

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.closeAllConnections();
    server.close(() => {
      resolve();
    });
  });
  server = undefined;
});

async function listen(ctx: Pick<TestContext, 'app'>): Promise<string> {
  const started = ctx.app.listen(0, '127.0.0.1');
  server = started;
  await new Promise<void>((resolve) => started.once('listening', resolve));
  const { port } = started.address() as AddressInfo;
  return `http://127.0.0.1:${String(port)}`;
}

/** Reads a Server-Sent Events response and hands out each "run" message. */
function openStream(response: Response): { next: () => Promise<RunView>; done: () => Promise<boolean> } {
  if (!response.body) throw new Error('no response body');
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;

  const readMessage = async (): Promise<RunView | null> => {
    for (;;) {
      const boundary = buffer.indexOf('\n\n');
      if (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = block
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice('data: '.length))
          .join('\n');
        if (data) return RunViewSchema.parse(JSON.parse(data));
        continue; // a heartbeat comment, skip it
      }
      if (ended) return null;
      const chunk = await reader.read();
      if (chunk.done) ended = true;
      else buffer += decoder.decode(chunk.value, { stream: true });
    }
  };

  return {
    next: async () => {
      const message = await readMessage();
      if (!message) throw new Error('stream ended before the next message');
      return message;
    },
    done: async () => (await readMessage()) === null,
  };
}

describe('GET /api/runs/:id/events (live stream)', () => {
  it('sends the current run first, then each change, and closes when the run ends', async () => {
    const ctx = createTestApp();
    const base = await listen(ctx);
    const runId = await startRun(ctx);

    const response = await fetch(`${base}/api/runs/${runId}/events`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const stream = openStream(response);

    expect(await stream.next()).toMatchObject({ id: runId, status: 'QUEUED' });

    await postEvent(ctx, { type: 'stage', runId, stage: 'exploring' }).expect(200);
    expect(await stream.next()).toMatchObject({ status: 'RUNNING', stage: 'exploring' });

    await postEvent(ctx, {
      type: 'step',
      runId,
      number: 1,
      summary: 'open /',
      action: { type: 'goto', path: '/' },
      ok: true,
      reason: 'Open the page',
      observation: 'Loaded',
      url: 'http://127.0.0.1:4173/',
    }).expect(200);
    expect((await stream.next()).steps).toHaveLength(1);

    await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);
    expect(await stream.next()).toMatchObject({ status: 'SMOKE_OK', stage: 'done' });

    // The server ends the stream once the run is final.
    expect(await stream.done()).toBe(true);
  });

  it('sends one message and closes at once for a run that is already finished', async () => {
    const ctx = createTestApp();
    const base = await listen(ctx);
    const runId = await startRun(ctx);
    await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);

    const stream = openStream(await fetch(`${base}/api/runs/${runId}/events`));
    expect(await stream.next()).toMatchObject({ status: 'SMOKE_OK' });
    expect(await stream.done()).toBe(true);
  });

  it('still notices a change when the in-memory signal is lost', async () => {
    // Two apps share one database but not one RunStream. This is what a
    // server restart or a second server would look like.
    const viewer = createTestApp();
    const writer = createTestApp();
    const base = await listen(viewer);
    const runId = await startRun(viewer);

    const stream = openStream(await fetch(`${base}/api/runs/${runId}/events`));
    expect(await stream.next()).toMatchObject({ status: 'QUEUED' });

    await postEvent(writer, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);

    // No publish reached the viewer. The timed re-read finds the change.
    expect(await stream.next()).toMatchObject({ status: 'SMOKE_OK' });
  });

  it('answers 404 for an unknown run', async () => {
    const ctx = createTestApp();
    const base = await listen(ctx);
    const response = await fetch(`${base}/api/runs/${'a'.repeat(24)}/events`);
    expect(response.status).toBe(404);
  });

  it('refuses new streams when too many are open, so the page falls back to polling', async () => {
    const stream = new RunStream(1);
    const dispatcher = new FakeDispatcher();
    const app = createApp({
      config: testConfig(),
      dispatcher,
      stream,
      logger: silentLogger,
      streamTickMs: 50,
    });
    const base = await listen({ app });
    const runId = await startRun({ app } as TestContext);

    const first = await fetch(`${base}/api/runs/${runId}/events`);
    expect(first.status).toBe(200);
    const second = await fetch(`${base}/api/runs/${runId}/events`);
    expect(second.status).toBe(503);
    await second.body?.cancel();

    // Closing the first stream frees the slot.
    await first.body?.cancel();
    await expect.poll(() => stream.openStreamCount).toBe(0);
  });
});
