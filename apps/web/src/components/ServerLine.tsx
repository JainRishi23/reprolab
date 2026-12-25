import type { ServerStatus } from '../hooks/useServerStatus';

const MESSAGES: Record<ServerStatus, string> = {
  checking: 'Checking the server…',
  waking:
    'The server is waking up. It runs on free hosting that sleeps after 15 minutes without visitors. This takes about a minute.',
  ready: 'The server is ready.',
  unreachable: 'The server cannot be reached right now. Still trying. Recorded runs still work.',
};

/** One line saying whether a live run can be started right now. */
export function ServerLine({ status }: { status: ServerStatus }) {
  // The dot's shape changes with the state as well as its colour: filled when
  // ready, a ring when not, so the line does not depend on colour.
  const dot =
    status === 'ready'
      ? 'bg-good'
      : status === 'unreachable'
        ? 'border-2 border-bad'
        : 'animate-pulse border-2 border-warn';
  return (
    <p role="status" className="flex max-w-[60ch] items-start gap-2.5 text-sm text-ink-2">
      <span aria-hidden="true" className={`mt-[0.45rem] size-2.5 shrink-0 rounded-full ${dot}`} />
      {MESSAGES[status]}
    </p>
  );
}
