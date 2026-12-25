import { useCallback, useEffect, useState } from 'react';
import { RUN_ID_PATTERN } from '@reprolab/shared';
import { RunPanel } from './components/RunPanel';
import { useRun } from './hooks/useRun';
import { useServerStatus, type ServerStatus } from './hooks/useServerStatus';
import { ApiRequestError, createRun } from './lib/api';

/** The run id lives in the address (#run=...), so a refresh keeps watching it. */
function readRunIdFromHash(): string | null {
  const match = /^#run=([a-f0-9]{24})$/.exec(window.location.hash);
  const id = match?.[1];
  return id !== undefined && RUN_ID_PATTERN.test(id) ? id : null;
}

function useHashRunId(): [string | null, (id: string | null) => void] {
  const [runId, setRunId] = useState<string | null>(readRunIdFromHash);

  useEffect(() => {
    const onChange = (): void => {
      setRunId(readRunIdFromHash());
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);

  const set = useCallback((id: string | null) => {
    window.location.hash = id === null ? '' : `run=${id}`;
    setRunId(id);
  }, []);

  return [runId, set];
}

const SERVER_MESSAGES: Record<ServerStatus, string> = {
  checking: 'Checking the server…',
  waking:
    'The server is waking up. It runs on free hosting that sleeps after 15 minutes without visitors. This takes about a minute.',
  ready: 'Server is ready.',
  unreachable: 'The server cannot be reached right now. Still trying.',
};

function ServerLine({ status }: { status: ServerStatus }) {
  const dot =
    status === 'ready'
      ? 'bg-emerald-500'
      : status === 'unreachable'
        ? 'bg-red-500'
        : 'animate-pulse bg-amber-500';
  return (
    <p role="status" className="flex items-start gap-2 text-sm text-zinc-600 dark:text-zinc-400">
      <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} />
      {SERVER_MESSAGES[status]}
    </p>
  );
}

interface StartProblem {
  message: string;
  activeRunId?: string;
}

export function App() {
  const server = useServerStatus();
  const [runId, setRunId] = useHashRunId();
  const run = useRun(runId);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<StartProblem | null>(null);

  const runInProgress = runId !== null && run.view !== null && run.view.finishedAt === null;
  const canStart = server === 'ready' && !starting && !runInProgress;

  const start = async (): Promise<void> => {
    setStarting(true);
    setProblem(null);
    try {
      // The only thing sent is the id of a fixed target. No text, no URL.
      setRunId(await createRun('smoke'));
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setProblem({
          message: error.message,
          ...(error.activeRunId === undefined ? {} : { activeRunId: error.activeRunId }),
        });
      } else {
        setProblem({ message: 'Something went wrong. Please try again.' });
      }
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
      <header className="space-y-3">
        <p className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400">
          ReproLab
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Turn a bug report into a failing test
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          An AI agent uses a web app like a real user, reproduces the bug, and writes a Playwright
          test that proves it. The agent is not built yet. This page proves that the pipeline it
          will run on works end to end.
        </p>
      </header>

      <main className="space-y-6">
        <section
          aria-labelledby="check-heading"
          className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <h2 id="check-heading" className="text-lg font-semibold">
            Deployment check
          </h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Starts a GitHub Actions job. A real browser on that machine opens a test page, takes a
            screenshot, and sends it back here with a signed message. No AI is used.
          </p>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => void start()}
              disabled={!canStart}
              aria-busy={starting}
              className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-600 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
            >
              {starting ? 'Starting…' : runInProgress ? 'Run in progress' : 'Run deployment check'}
            </button>
            <ServerLine status={server} />
          </div>

          {problem && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
            >
              <p>{problem.message}</p>
              {problem.activeRunId !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setProblem(null);
                    setRunId(problem.activeRunId ?? null);
                  }}
                  className="font-semibold underline underline-offset-2"
                >
                  Watch the run in progress
                </button>
              )}
            </div>
          )}
        </section>

        {runId !== null && <RunPanel state={run} runId={runId} />}
      </main>

      <footer className="mt-auto text-sm text-zinc-500">
        Stage 1 of 6: deployment proof.{' '}
        <a
          href="https://github.com/JainRishi23/reprolab"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-zinc-700 dark:hover:text-zinc-300"
        >
          Source on GitHub
        </a>
      </footer>
    </div>
  );
}
