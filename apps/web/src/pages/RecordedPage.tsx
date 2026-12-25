import { useEffect, useState } from 'react';
import { findBug, type RunView } from '@reprolab/shared';
import { RunDetails } from '../components/RunDetails';
import {
  Callout,
  EmptyState,
  LINK,
  MUTED,
  PageHeader,
  StatusBadge,
  StatusLine,
} from '../components/ui';
import { isScripted, loadRecordedIndex, loadRecordedRun, type RecordedEntry } from '../lib/recorded';
import { formatWhen } from '../lib/runText';
import { recordedSource } from '../lib/source';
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
    <div className="space-y-8">
      <PageHeader title="Recorded runs">
        Real runs, saved as files with this site. They load at once and do not need the server,
        so they work even when it is asleep. Each one is a replay and is labelled
        &ldquo;Recorded&rdquo;.
      </PageHeader>

      {state.status === 'loading' && <StatusLine>Loading recordings…</StatusLine>}
      {state.status === 'error' && (
        <Callout tone="bad" role="alert">
          <p>The list of recordings could not be loaded. Reload the page to try again.</p>
        </Callout>
      )}
      {state.status === 'ready' && state.entries.length === 0 && (
        <EmptyState title="No run has been recorded yet">
          <p>
            Recordings are exported from real runs by a script. None has been exported so far. You
            can still{' '}
            <Link to="/" className={LINK}>
              start a live run
            </Link>
            .
          </p>
        </EmptyState>
      )}
      {state.status === 'ready' && state.entries.length > 0 && (
        <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
          {state.entries.map((entry) => (
            <li
              key={entry.name}
              className="grid gap-x-8 gap-y-2 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6"
            >
              <div className="space-y-1">
                <p>
                  <Link
                    to={`/recorded/${entry.name}`}
                    className={`inline-flex min-h-11 items-center text-lg font-semibold ${LINK}`}
                  >
                    {findBug(entry.bugId).title}
                  </Link>
                </p>
                <dl className={`grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm ${MUTED}`}>
                  <dt>Recorded</dt>
                  <dd className="tabular-nums">{formatWhen(entry.recordedAt)}</dd>
                  <dt>Model</dt>
                  <dd>
                    {isScripted(entry.llmProvider) ? (
                      'A scripted stand-in. No AI was used.'
                    ) : (
                      <span translate="no" className="font-mono text-xs">
                        {entry.llmModel ?? 'none'}
                      </span>
                    )}
                  </dd>
                </dl>
              </div>
              <StatusBadge status={entry.status} />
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
    return <StatusLine>Loading the recording…</StatusLine>;
  }
  if (state.status === 'error') {
    return (
      <div className="space-y-4">
        <PageHeader title="Recording not found">
          There is no recording at this address. It may have been replaced by a newer one.
        </PageHeader>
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
