import { useEffect } from 'react';
import { RunDetails } from '../components/RunDetails';
import { useRun } from '../hooks/useRun';
import { titleOf } from '../lib/runText';
import { liveSource } from '../lib/source';
import { CARD, LINK, MUTED } from '../lib/ui';
import { Link } from '../router';

export function RunPage({ runId }: { runId: string }) {
  const { view, transport, connected, notFound } = useRun(runId);

  useEffect(() => {
    document.title = view ? `${titleOf(view)} - ReproLab` : 'Run - ReproLab';
  }, [view]);

  if (notFound) {
    return (
      <div className="space-y-3">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
          Run not found
        </h1>
        <p className={MUTED}>
          This run does not exist. Runs are deleted after 7 days, and only the newest 40 are kept.
        </p>
        <p>
          <Link to="/history" className={LINK}>
            See the run history
          </Link>
        </p>
      </div>
    );
  }

  if (!view) {
    return (
      <div className={CARD}>
        <h1 id="page-title" tabIndex={-1} className="text-xl font-semibold">
          Loading the run…
        </h1>
        <p role="status" className={`mt-2 text-sm ${MUTED}`}>
          {connected
            ? 'Asking the server. If it was asleep, this takes about a minute.'
            : 'The server is not answering yet. Still trying.'}
        </p>
      </div>
    );
  }

  const live = view.finishedAt === null;
  const liveNote = !live
    ? null
    : `${transport === 'stream' ? 'Live stream' : 'Checking every 3 seconds'}${connected ? '' : ' (reconnecting…)'}`;

  return <RunDetails view={view} source={liveSource(runId)} liveNote={liveNote} />;
}
