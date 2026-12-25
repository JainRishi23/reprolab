import { useEffect, useState } from 'react';
import { checkHealth } from '../lib/api';

/**
 * - checking: the first request is on its way
 * - waking: no answer yet. The free server sleeps after 15 minutes without
 *   visitors and needs about a minute to start.
 * - ready: the server answered
 * - unreachable: still no answer after two minutes
 */
export type ServerStatus = 'checking' | 'waking' | 'ready' | 'unreachable';

const WAKING_AFTER_MS = 3000;
const UNREACHABLE_AFTER_MS = 120_000;

export function useServerStatus(): ServerStatus {
  const [status, setStatus] = useState<ServerStatus>('checking');

  useEffect(() => {
    let cancelled = false;
    // Read through a function: the value can change while a request is waiting.
    const isCancelled = (): boolean => cancelled;
    const started = Date.now();

    const wakingTimer = setTimeout(() => {
      if (!isCancelled()) setStatus((current) => (current === 'checking' ? 'waking' : current));
    }, WAKING_AFTER_MS);

    const loop = async (): Promise<void> => {
      while (!isCancelled()) {
        const ok = await checkHealth(10_000);
        if (isCancelled()) return;
        if (ok) {
          setStatus('ready');
          return;
        }
        const waited = Date.now() - started;
        if (waited > UNREACHABLE_AFTER_MS) setStatus('unreachable');
        else if (waited > WAKING_AFTER_MS) setStatus('waking');
        // Keep trying, more slowly once it looks down.
        await new Promise((resolve) =>
          setTimeout(resolve, waited > UNREACHABLE_AFTER_MS ? 10_000 : 3000),
        );
      }
    };
    void loop();

    return () => {
      cancelled = true;
      clearTimeout(wakingTimer);
    };
  }, []);

  return status;
}
