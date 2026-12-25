import { useEffect, useState } from 'react';
import type { RunView } from '@reprolab/shared';
import { eventsUrl, fetchRun } from '../lib/api';
import { watchRun, type Transport } from '../lib/watchRun';

export interface RunState {
  view: RunView | null;
  transport: Transport;
  /** False while polling cannot reach the server. */
  connected: boolean;
}

const INITIAL: RunState = { view: null, transport: 'stream', connected: true };

/** What we know, and which run it is about. */
interface Tracked extends RunState {
  forRunId: string | null;
}

/** Follows one run live. Pass null to follow nothing. */
export function useRun(runId: string | null): RunState {
  const [tracked, setTracked] = useState<Tracked>({ ...INITIAL, forRunId: null });

  useEffect(() => {
    if (runId === null) return undefined;

    // If the stored state belongs to another run, start again from scratch.
    const update = (patch: Partial<RunState>): void => {
      setTracked((current) =>
        current.forRunId === runId
          ? { ...current, ...patch }
          : { ...INITIAL, ...patch, forRunId: runId },
      );
    };

    return watchRun({
      runId,
      onUpdate: (view) => {
        update({ view });
      },
      onTransport: (transport) => {
        update({ transport });
      },
      onConnection: (connected) => {
        update({ connected });
      },
      openStream: (id) => new EventSource(eventsUrl(id)),
      fetchRun,
    });
  }, [runId]);

  // Never show one run's data under another run's id.
  return tracked.forRunId === runId ? tracked : INITIAL;
}
