import { useCallback, useEffect, useState } from 'react';
import type { RunSummary } from '@reprolab/shared';
import { StatusBadge } from '../components/RunDetails';
import { ApiRequestError, listRuns } from '../lib/api';
import { formatDuration, formatWhen, titleOf } from '../lib/runText';
import { CARD, LINK, MUTED, QUIET_BUTTON } from '../lib/ui';
import { Link } from '../router';

type State =
  | { status: 'loading'; runs: RunSummary[] }
  | { status: 'ready'; runs: RunSummary[]; nextBefore: string | null }
  | { status: 'error'; runs: RunSummary[]; message: string; before: string | null };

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
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Run history
        </h1>
        <p className={MUTED}>
          Every live run, newest first, failures included. Runs are deleted after 7 days and only
          the newest 40 are kept, to stay inside the free database.
        </p>
      </header>

      {state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          <span>{state.message}</span>
          <button
            type="button"
            onClick={() => {
              load(state.before, state.runs);
            }}
            className={QUIET_BUTTON}
          >
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && runs.length === 0 && (
        <div className={CARD}>
          <p className="font-medium">No runs yet.</p>
          <p className={`mt-1 text-sm ${MUTED}`}>
            Start one from the{' '}
            <Link to="/" className={LINK}>
              home page
            </Link>
            , or{' '}
            <Link to="/recorded" className={LINK}>
              watch a recorded run
            </Link>
            .
          </p>
        </div>
      )}

      {runs.length > 0 && (
        <div className={`overflow-x-auto p-0 ${CARD}`}>
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Past runs</caption>
            <thead className={`border-b border-zinc-200 dark:border-zinc-800 ${MUTED}`}>
              <tr>
                <th scope="col" className="p-3 font-medium">
                  Result
                </th>
                <th scope="col" className="p-3 font-medium">
                  Report
                </th>
                <th scope="col" className="p-3 font-medium">
                  Steps
                </th>
                <th scope="col" className="p-3 font-medium">
                  Model
                </th>
                <th scope="col" className="p-3 font-medium">
                  When
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                  <td className="p-3 whitespace-nowrap">
                    <StatusBadge status={run.status} />
                  </td>
                  <th scope="row" className="p-3 font-medium">
                    <Link to={`/runs/${run.id}`} className={LINK}>
                      {titleOf(run)}
                    </Link>
                  </th>
                  <td className="p-3 tabular-nums">{run.stepCount}</td>
                  <td className="p-3 font-mono text-xs">{run.llmModel ?? 'none'}</td>
                  <td className={`p-3 whitespace-nowrap ${MUTED}`}>
                    {formatWhen(run.createdAt)}
                    {run.finishedAt !== null &&
                      `, ${formatDuration(Date.parse(run.finishedAt) - Date.parse(run.createdAt))}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {state.status === 'loading' && (
        <p role="status" className={`text-sm ${MUTED}`}>
          Loading runs…
        </p>
      )}

      {state.status === 'ready' && state.nextBefore !== null && (
        <button
          type="button"
          onClick={() => {
            load(state.nextBefore, state.runs);
          }}
          className={QUIET_BUTTON}
        >
          Load older runs
        </button>
      )}
    </div>
  );
}
