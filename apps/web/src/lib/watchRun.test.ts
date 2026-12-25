import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunView } from '@reprolab/shared';
import { watchRun, type EventSourceLike, type Transport } from './watchRun.js';

const runId = 'a'.repeat(24);

function view(overrides: Partial<RunView> = {}): RunView {
  return {
    id: runId,
    bugId: 'smoke',
    status: 'RUNNING',
    stage: 'exploring',
    createdAt: '2026-12-24T10:00:00.000Z',
    startedAt: '2026-12-24T10:00:05.000Z',
    finishedAt: null,
    githubRunUrl: null,
    failureReason: null,
    plan: null,
    llm: null,
    verification: null,
    artifacts: [],
    steps: [],
    ...overrides,
  };
}

/** A stand-in for the browser's EventSource that the test controls. */
class FakeEventSource implements EventSourceLike {
  closed = false;
  private onRun: ((event: { data: string }) => void) | undefined;
  private onError: (() => void) | undefined;

  addEventListener(type: 'run', listener: (event: { data: string }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
  addEventListener(type: 'run' | 'error', listener: (event: { data: string }) => void): void {
    if (type === 'run') this.onRun = listener;
    else this.onError = listener as () => void;
  }
  close(): void {
    this.closed = true;
  }
  push(v: RunView): void {
    this.onRun?.({ data: JSON.stringify(v) });
  }
  pushRaw(data: string): void {
    this.onRun?.({ data });
  }
  fail(): void {
    this.onError?.();
  }
}

function setup(fetchRun = vi.fn<(id: string) => Promise<RunView>>()) {
  const source = new FakeEventSource();
  const updates: RunView[] = [];
  const transports: Transport[] = [];
  const connection: boolean[] = [];
  const stop = watchRun({
    runId,
    onUpdate: (v) => updates.push(v),
    onTransport: (t) => transports.push(t),
    onConnection: (ok) => connection.push(ok),
    openStream: () => source,
    fetchRun,
    pollIntervalMs: 3000,
    streamSilenceMs: 20_000,
  });
  return { source, updates, transports, connection, fetchRun, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('watchRun', () => {
  it('delivers updates from the live stream and never polls while it works', async () => {
    const t = setup();
    t.source.push(view({ status: 'QUEUED', stage: 'setup' }));
    t.source.push(view());

    expect(t.updates.map((v) => v.status)).toEqual(['QUEUED', 'RUNNING']);
    expect(t.transports).toEqual(['stream']);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.fetchRun).not.toHaveBeenCalled();
  });

  it('closes the stream when the run reaches a final status', async () => {
    const t = setup();
    t.source.push(view({ status: 'SMOKE_OK', stage: 'done' }));

    expect(t.source.closed).toBe(true);
    // The server closing its side now causes an error event. It must not
    // start polling for a run that is already finished.
    t.source.fail();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.fetchRun).not.toHaveBeenCalled();
    expect(t.transports).toEqual(['stream']);
  });

  it('switches to polling when the stream errors, and keeps going until the run ends', async () => {
    const fetchRun = vi
      .fn<(id: string) => Promise<RunView>>()
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view({ status: 'SMOKE_OK', stage: 'done' }));
    const t = setup(fetchRun);

    t.source.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.source.closed).toBe(true);
    expect(t.transports).toEqual(['stream', 'polling']);
    expect(t.updates).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(3000);
    expect(t.updates.map((v) => v.status)).toEqual(['RUNNING', 'SMOKE_OK']);

    // Final status reached: polling stops.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchRun).toHaveBeenCalledTimes(2);
  });

  it('switches to polling when the stream stays silent', async () => {
    const fetchRun = vi.fn<(id: string) => Promise<RunView>>().mockResolvedValue(view());
    const t = setup(fetchRun);

    await vi.advanceTimersByTimeAsync(19_999);
    expect(fetchRun).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(t.transports).toEqual(['stream', 'polling']);
    expect(fetchRun).toHaveBeenCalledTimes(1);
  });

  it('does not treat the stream as silent while messages keep arriving', async () => {
    const t = setup();
    for (let i = 0; i < 5; i += 1) {
      await vi.advanceTimersByTimeAsync(15_000);
      t.source.push(view());
    }
    expect(t.transports).toEqual(['stream']);
  });

  it('keeps polling through server errors and reports the connection state', async () => {
    const fetchRun = vi
      .fn<(id: string) => Promise<RunView>>()
      .mockRejectedValueOnce(new Error('503'))
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue(view({ status: 'SMOKE_OK', stage: 'done' }));
    const t = setup(fetchRun);

    t.source.fail();
    await vi.advanceTimersByTimeAsync(6000);

    expect(fetchRun).toHaveBeenCalledTimes(3);
    expect(t.connection).toEqual([false, false, true]);
    expect(t.updates.at(-1)?.status).toBe('SMOKE_OK');
  });

  it('ignores stream data that is not a valid run', () => {
    const t = setup();
    t.source.pushRaw('not json');
    t.source.pushRaw(JSON.stringify({ id: 'x', status: 'HACKED' }));
    expect(t.updates).toEqual([]);
  });

  it('goes straight to polling when a stream cannot be opened', async () => {
    const fetchRun = vi.fn<(id: string) => Promise<RunView>>().mockResolvedValue(view());
    const transports: Transport[] = [];
    watchRun({
      runId,
      onUpdate: () => undefined,
      onTransport: (t) => transports.push(t),
      openStream: () => {
        throw new Error('EventSource is not available');
      },
      fetchRun,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(transports).toEqual(['stream', 'polling']);
    expect(fetchRun).toHaveBeenCalledTimes(1);
  });

  it('stops everything when asked to', async () => {
    const fetchRun = vi.fn<(id: string) => Promise<RunView>>().mockResolvedValue(view());
    const t = setup(fetchRun);
    t.source.fail();
    await vi.advanceTimersByTimeAsync(0);

    t.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchRun).toHaveBeenCalledTimes(1);
    expect(t.updates).toHaveLength(1);
  });
});
