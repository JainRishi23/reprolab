import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * The trace: a full record of one agent run, one JSON object per line.
 *
 * It holds every prompt sent to the model, every reply, every action and
 * what came of it. With it, any run can be explained afterwards, and a bad
 * run can be debugged without running it again.
 *
 * It never holds a secret. The API key lives inside the provider and is not
 * part of any prompt.
 */
export interface TraceEntry {
  kind: string;
  [key: string]: unknown;
}

export interface Trace {
  record(entry: TraceEntry): void;
  /** Waits until everything recorded so far is on disk. */
  flush(): Promise<void>;
  readonly entries: readonly TraceEntry[];
}

/** Keeps the trace in memory. Used by tests. */
export function createMemoryTrace(): Trace {
  const entries: TraceEntry[] = [];
  return {
    entries,
    record: (entry) => {
      entries.push({ time: new Date().toISOString(), ...entry });
    },
    flush: () => Promise.resolve(),
  };
}

/** Appends the trace to `<dir>/trace.jsonl` as the run goes. */
export function createFileTrace(dir: string): Trace & { file: string } {
  const file = path.join(dir, 'trace.jsonl');
  const entries: TraceEntry[] = [];
  let queue: Promise<void> = mkdir(dir, { recursive: true }).then(() => undefined);
  return {
    file,
    entries,
    record: (entry) => {
      const stamped = { time: new Date().toISOString(), ...entry };
      entries.push(stamped);
      // Writes are chained so lines land in order. A failed write must not
      // stop the run, so it is swallowed.
      queue = queue.then(() => appendFile(file, `${JSON.stringify(stamped)}\n`, 'utf8')).catch(() => undefined);
    },
    flush: () => queue,
  };
}
