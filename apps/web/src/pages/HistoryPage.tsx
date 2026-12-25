import { useCallback, useEffect, useState } from 'react';
import type { RunSummary } from '@reprolab/shared';
import {
  Callout,
  EmptyState,
  LINK,
  MUTED,
  PageHeader,
  StatusBadge,
  StatusLine,
  buttonClass,
} from '../components/ui';
import { ApiRequestError, listRuns } from '../lib/api';
import { formatDuration, formatWhen, titleOf } from '../lib/runText';
import { Link } from '../router';

type State =
  | { status: 'loading'; runs: RunSummary[] }
  | { status: 'ready'; runs: RunSummary[]; nextBefore: string | null }
  | { status: 'error'; runs: RunSummary[]; message: string; before: string | null };

/** The link covers its whole row, so the row can be clicked anywhere. */
const ROW_LINK =
  'inline-flex min-h-11 items-center text-base font-semibold underline decoration-line-strong decoration-1 underline-offset-4 after:absolute after:inset-0 hover:decoration-ink';

function took(run: RunSummary): string | null {
  return run.finishedAt === null
    ? null
    : formatDuration(Date.parse(run.finishedAt) - Date.parse(run.createdAt));
}

/** A phone has no room for five columns, so each run becomes a small block. */
function RunList({ runs }: { runs: RunSummary[] }) {
  return (
    <ul className="space-y-3 md:hidden">
      {runs.map((run) => (
        <li key={run.id} className="space-y-2 rounded-panel bg-surface p-5">
          <StatusBadge status={run.status} />
          <p>
            <Link to={`/runs/${run.id}`} className={`inline-flex min-h-11 items-center ${LINK}`}>
              {titleOf(run)}
            </Link>
          </p>
          <dl className={`grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm ${MUTED}`}>
            <dt>When</dt>
            <dd className="tabular-nums">{formatWhen(run.createdAt)}</dd>
            {took(run) !== null && (
              <>
                <dt>Took</dt>
                <dd className="tabular-nums">{took(run)}</dd>
              </>
            )}
            <dt>Steps</dt>
            <dd className="tabular-nums">{run.stepCount}</dd>
            <dt>Model</dt>
            <dd translate="no" className="font-mono text-xs break-all">
              {run.llmModel ?? 'none'}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function RunTable({ runs }: { runs: RunSummary[] }) {
  return (
    <div className="hidden overflow-x-auto rounded-panel bg-surface px-3 py-2 md:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Past runs</caption>
        <thead className={`border-b border-line ${MUTED}`}>
          <tr>
            <th scope="col" className="px-4 py-4 font-medium">
              Result
            </th>
            <th scope="col" className="px-4 py-4 font-medium">
              Report
            </th>
            <th scope="col" className="px-4 py-4 text-right font-medium">
              Steps
            </th>
            <th scope="col" className="px-4 py-4 font-medium">
              Model
            </th>
            <th scope="col" className="px-4 py-4 font-medium">
              When
            </th>
            <th scope="col" className="px-4 py-4 text-right font-medium">
              Took
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr
              key={run.id}
              className="relative border-b border-line transition-colors duration-150 last:border-0 hover:bg-sunken"
            >
              <td className="px-4 py-4 whitespace-nowrap">
                <StatusBadge status={run.status} />
              </td>
              <th scope="row" className="px-4 py-2 font-normal">
                <Link to={`/runs/${run.id}`} className={ROW_LINK}>
                  {titleOf(run)}
                </Link>
              </th>
              <td className="px-4 py-4 text-right tabular-nums">{run.stepCount}</td>
              <td translate="no" className="px-4 py-4 font-mono text-xs">
                {run.llmModel ?? 'none'}
              </td>
              <td className={`px-4 py-4 whitespace-nowrap tabular-nums ${MUTED}`}>
                {formatWhen(run.createdAt)}
              </td>
              <td className={`px-4 py-4 text-right whitespace-nowrap tabular-nums ${MUTED}`}>
                {took(run) ?? 'Running'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HistoryPage() {
  const [state, setState] = useState<State>({ status: 'loading', runs: [] });

  useEffect(() => {
    document.title = 'Run history - ReproLab';
  }, []);

  /** Fetches one page and adds it to the runs already shown. */
  const fetchPage = useCallback((before: string | null, already: RunSummary[]) => {
    listRuns(before)
      .then((list) => {
        setState({ status: 'ready', runs: [...already, ...list.runs], nextBefore: list.nextBefore });
      })
      .catch((error: unknown) => {
        setState({
          status: 'error',
          runs: already,
          before,
          message:
            error instanceof ApiRequestError && error.code === 'network'
              ? 'The server could not be reached. It may be waking up, which takes about a minute.'
              : 'The run history could not be loaded.',
        });
      });
  }, []);

  // The page starts in the "loading" state, so the first fetch needs no
  // state change of its own.
  useEffect(() => {
    fetchPage(null, []);
  }, [fetchPage]);

  const load = (before: string | null, already: RunSummary[]): void => {
    setState({ status: 'loading', runs: already });
    fetchPage(before, already);
  };

  const { runs } = state;

  return (
    <div className="space-y-10 sm:space-y-14">
      <PageHeader title="Run history">
        Every live run, newest first, failures included. Runs are deleted after 7 days and only
        the newest 40 are kept, to stay inside the free database.
      </PageHeader>

      {state.status === 'error' && (
        <Callout tone="warn" role="alert">
          <p>{state.message}</p>
          <p>
            <button
              type="button"
              onClick={() => {
                load(state.before, state.runs);
              }}
              className={buttonClass('secondary')}
            >
              Try again
            </button>
          </p>
        </Callout>
      )}

      {state.status === 'ready' && runs.length === 0 && (
        <EmptyState title="No runs yet">
          <p>Every live run is listed here, whatever its result.</p>
          {/* Two separate links, each tall enough to tap. */}
          <ul className="mt-1 flex flex-wrap gap-x-8">
            <li>
              <Link to="/" className={`inline-flex min-h-11 items-center ${LINK}`}>
                Start a live run
              </Link>
            </li>
            <li>
              <Link to="/recorded" className={`inline-flex min-h-11 items-center ${LINK}`}>
                Watch a recorded run
              </Link>
            </li>
          </ul>
        </EmptyState>
      )}

      {runs.length > 0 && (
        <div className="animate-appear">
          <RunList runs={runs} />
          <RunTable runs={runs} />
        </div>
      )}

      {state.status === 'loading' && <StatusLine>Loading runs…</StatusLine>}

      {state.status === 'ready' && state.nextBefore !== null && (
        <button
          type="button"
          onClick={() => {
            load(state.nextBefore, state.runs);
          }}
          className={buttonClass('secondary')}
        >
          Load older runs
        </button>
      )}
    </div>
  );
}
