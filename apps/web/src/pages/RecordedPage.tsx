import { useEffect, useState } from 'react';
import { findBug, type RunView } from '@reprolab/shared';
import { RunDetails, StatusBadge } from '../components/RunDetails';
import { isScripted, loadRecordedIndex, loadRecordedRun, type RecordedEntry } from '../lib/recorded';
import { formatWhen } from '../lib/runText';
import { recordedSource } from '../lib/source';
import { CARD, LINK, MUTED } from '../lib/ui';
import { Link } from '../router';

type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; entries: RecordedEntry[] };

/** The list of recorded runs. Plain files, so it works with the API down. */
export function RecordedListPage() {
  const [state, setState] = useState<ListState>({ status: 'loading' });

  useEffect(() => {
    document.title = 'Recorded runs - ReproLab';
    let cancelled = false;
    loadRecordedIndex()
      .then((entries) => {
        if (!cancelled) setState({ status: 'ready', entries });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Recorded runs
        </h1>
        <p className={MUTED}>
          Real runs, saved as files with this site. They load at once and do not need the server,
          so they work even when it is asleep. Each one is a replay and is labelled
          &quot;Recorded&quot;.
        </p>
      </header>

      {state.status === 'loading' && (
        <p role="status" className={`text-sm ${MUTED}`}>
          Loading recordings…
        </p>
      )}
      {state.status === 'error' && (
        <p role="alert" className={CARD}>
          The list of recordings could not be loaded.
        </p>
      )}
      {state.status === 'ready' && state.entries.length === 0 && (
        <div className={CARD}>
          <p className="font-medium">No run has been recorded yet.</p>
          <p className={`mt-1 text-sm ${MUTED}`}>
            Recordings are exported from real runs by a script. None has been exported so far.
          </p>
        </div>
      )}
      {state.status === 'ready' && state.entries.length > 0 && (
        <ul className="space-y-3">
          {state.entries.map((entry) => (
            <li key={entry.name} className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${CARD}`}>
              <StatusBadge status={entry.status} />
              <Link to={`/recorded/${entry.name}`} className={`font-semibold ${LINK}`}>
                {findBug(entry.bugId).title}
              </Link>
              <span className={`text-sm ${MUTED}`}>
                Recorded {formatWhen(entry.recordedAt)}
                {' · '}
                {isScripted(entry.llmProvider)
                  ? 'scripted stand-in, no AI'
                  : `model: ${entry.llmModel ?? 'none'}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type RunState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; view: RunView };

export function RecordedRunPage({ name }: { name: string }) {
  const [loaded, setLoaded] = useState<{ name: string; state: RunState }>({
    name,
    state: { status: 'loading' },
  });

  useEffect(() => {
    document.title = 'Recorded run - ReproLab';
    let cancelled = false;
    loadRecordedRun(name)
      .then((view) => {
        if (!cancelled) setLoaded({ name, state: { status: 'ready', view } });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ name, state: { status: 'error' } });
      });
    return () => {
      cancelled = true;
    };
  }, [name]);

  const state: RunState = loaded.name === name ? loaded.state : { status: 'loading' };

  if (state.status === 'loading') {
    return (
      <p role="status" className={`text-sm ${MUTED}`}>
        Loading the recording…
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="space-y-3">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
          Recording not found
        </h1>
        <p>
          <Link to="/recorded" className={LINK}>
            See all recorded runs
          </Link>
        </p>
      </div>
    );
  }
  return <RunDetails view={state.view} source={recordedSource(name)} />;
}
