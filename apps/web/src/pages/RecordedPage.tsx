import { useEffect, useState } from 'react';
import { findBug, type RunView } from '@reprolab/shared';
import { ProofGrid } from '../components/ProofGrid';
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

/** One recording: the last page the agent saw, what was reported, and the proof. */
function RecordedCard({ entry }: { entry: RecordedEntry }) {
  const [view, setView] = useState<RunView | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadRecordedRun(entry.name)
      .then((loaded) => {
        if (!cancelled) setView(loaded);
      })
      .catch(() => {
        // The card still works without its picture. The run's own page says what is wrong.
      });
    return () => {
      cancelled = true;
    };
  }, [entry.name]);

  const lastStep = view?.steps.findLast((step) => step.hasScreenshot);
  const verification = view?.verification ?? null;

  return (
    <li className="relative grid overflow-hidden rounded-field bg-surface transition-colors duration-200 hover:bg-sunken lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="bg-field p-4 sm:p-8">
        <div className="aspect-video overflow-hidden rounded-control bg-surface">
          {lastStep && (
            <img
              src={recordedSource(entry.name).screenshotUrl(lastStep.number)}
              alt=""
              width={1280}
              height={720}
              className="size-full animate-appear object-cover"
            />
          )}
        </div>
      </div>
      <div className="flex flex-col items-start gap-6 p-6 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
          <Link
            to={`/recorded/${entry.name}`}
            className="underline decoration-line-strong decoration-1 underline-offset-4 after:absolute after:inset-0"
          >
            {findBug(entry.bugId).title}
          </Link>
        </h2>
        <StatusBadge status={entry.status} />
        {/* Empty rings hold the place until the run has loaded. */}
        <ProofGrid
          size="md"
          bugOn={verification?.bugOn ?? []}
          bugOff={verification?.bugOff ?? []}
        />
        <dl className={`mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm ${MUTED}`}>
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
    </li>
  );
}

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
    <div className="space-y-10 sm:space-y-14">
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
        <ul className="animate-appear space-y-6">
          {state.entries.map((entry) => (
            <RecordedCard key={entry.name} entry={entry} />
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
