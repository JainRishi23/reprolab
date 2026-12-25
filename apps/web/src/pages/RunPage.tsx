import { useEffect } from 'react';
import { RunDetails } from '../components/RunDetails';
import { LINK, PageHeader, StatusLine } from '../components/ui';
import { useRun } from '../hooks/useRun';
import { titleOf } from '../lib/runText';
import { liveSource } from '../lib/source';
import { Link } from '../router';

export function RunPage({ runId }: { runId: string }) {
  const { view, transport, connected, notFound } = useRun(runId);

  useEffect(() => {
    document.title = view ? `${titleOf(view)} - ReproLab` : 'Run - ReproLab';
  }, [view]);

  if (notFound) {
    return (
      <div className="space-y-4">
        <PageHeader title="Run not found">
          This run does not exist. Runs are deleted after 7 days, and only the newest 40 are
          kept.
        </PageHeader>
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
      <div className="space-y-4">
        <PageHeader title="Loading the run…" />
        <StatusLine>
          {connected
            ? 'Asking the server. If it was asleep, this takes about a minute.'
            : 'The server is not answering yet. Still trying.'}
        </StatusLine>
      </div>
    );
  }

  const live = view.finishedAt === null;
  const liveNote = !live
    ? null
    : `${transport === 'stream' ? 'Live stream' : 'Checking every 3 seconds'}${connected ? '' : ' (reconnecting…)'}`;

  return <RunDetails view={view} source={liveSource(runId)} liveNote={liveNote} />;
}
