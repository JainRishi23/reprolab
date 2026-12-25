import { RunViewSchema, isFinalStatus, type RunView } from '@reprolab/shared';

/**
 * Follows one run until it ends.
 *
 * Plan A is a live stream (Server-Sent Events): the server pushes each change.
 * Plan B is polling: ask the server every few seconds.
 *
 * It switches from A to B, once and for good, when:
 * - the stream reports an error (server restarted, proxy cut it, too many viewers)
 * - the stream is silent for too long (something on the way is buffering it)
 *
 * Both plans deliver the same thing, the whole current run. So the page does
 * not care which one is in use.
 *
 * Everything this needs from the outside world is passed in, which is what
 * lets the tests run it without a browser or a server.
 */

export type Transport = 'stream' | 'polling';

/** The small part of the browser's EventSource that is used here. */
export interface EventSourceLike {
  addEventListener(type: 'run', listener: (event: { data: string }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
  close(): void;
}

export interface WatchRunOptions {
  runId: string;
  onUpdate: (view: RunView) => void;
  onTransport?: (transport: Transport) => void;
  /** Called when polling fails or recovers, so the page can say so. */
  onConnection?: (ok: boolean) => void;
  openStream: (runId: string) => EventSourceLike;
  fetchRun: (runId: string) => Promise<RunView>;
  pollIntervalMs?: number;
  /** The server sends a heartbeat every 15 seconds. Silence beyond this is a fault. */
  streamSilenceMs?: number;
}

/** Starts watching. Call the returned function to stop. */
export function watchRun(options: WatchRunOptions): () => void {
  const { runId, onUpdate, onTransport, onConnection, openStream, fetchRun } = options;
  const pollIntervalMs = options.pollIntervalMs ?? 3000;
  const streamSilenceMs = options.streamSilenceMs ?? 20_000;

  let stopped = false;
  // Read through a function: the value can change while a request is waiting.
  const isStopped = (): boolean => stopped;
  let source: EventSourceLike | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;

  const stop = (): void => {
    stopped = true;
    source?.close();
    source = null;
    clearTimeout(silenceTimer);
    clearTimeout(pollTimer);
  };

  const deliver = (view: RunView): void => {
    if (stopped) return;
    onUpdate(view);
    if (isFinalStatus(view.status)) stop();
  };

  const poll = async (): Promise<void> => {
    if (isStopped()) return;
    try {
      const view = await fetchRun(runId);
      if (isStopped()) return;
      onConnection?.(true);
      deliver(view);
    } catch {
      // The server may be restarting. Keep trying.
      if (!isStopped()) onConnection?.(false);
    }
    if (!isStopped()) pollTimer = setTimeout(() => void poll(), pollIntervalMs);
  };

  const fallBackToPolling = (): void => {
    if (stopped || source === null) return;
    source.close();
    source = null;
    clearTimeout(silenceTimer);
    onTransport?.('polling');
    void poll();
  };

  const resetSilenceTimer = (): void => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(fallBackToPolling, streamSilenceMs);
  };

  onTransport?.('stream');
  try {
    source = openStream(runId);
  } catch {
    // No EventSource support, or a bad URL. Go straight to plan B.
    onTransport?.('polling');
    void poll();
    return stop;
  }

  source.addEventListener('run', (event) => {
    const parsed = parseView(event.data);
    if (!parsed) return;
    resetSilenceTimer();
    onConnection?.(true);
    deliver(parsed);
  });
  // The browser would retry the stream by itself. Polling is simpler and
  // always works, so one error is enough to switch.
  source.addEventListener('error', fallBackToPolling);
  resetSilenceTimer();

  return stop;
}

/** Data from the network is checked before it is trusted, even from our API. */
function parseView(data: string): RunView | null {
  try {
    const result = RunViewSchema.safeParse(JSON.parse(data));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
