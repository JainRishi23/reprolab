import type { ServerStatus } from '../hooks/useServerStatus';
import { MUTED } from '../lib/ui';

const MESSAGES: Record<ServerStatus, string> = {
  checking: 'Checking the server…',
  waking:
    'The server is waking up. It runs on free hosting that sleeps after 15 minutes without visitors. This takes about a minute.',
  ready: 'Server is ready.',
  unreachable: 'The server cannot be reached right now. Still trying. Recorded runs still work.',
};

export function ServerLine({ status }: { status: ServerStatus }) {
  const dot =
    status === 'ready'
      ? 'bg-emerald-500'
      : status === 'unreachable'
        ? 'bg-red-500'
        : 'animate-pulse bg-amber-500';
  return (
    <p role="status" className={`flex items-start gap-2 text-sm ${MUTED}`}>
      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} />
      {MESSAGES[status]}
    </p>
  );
}
