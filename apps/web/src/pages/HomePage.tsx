import { useEffect, useState } from 'react';
import { BUG_CATALOG, type Bug } from '@reprolab/shared';
import { ServerLine } from '../components/ServerLine';
import { useServerStatus } from '../hooks/useServerStatus';
import { ApiRequestError, createRun } from '../lib/api';
import { CARD, H2, MUTED, PRIMARY_BUTTON, QUIET_BUTTON } from '../lib/ui';
import { Link, navigate } from '../router';

interface StartProblem {
  message: string;
  activeRunId?: string;
}

const REPORTS = BUG_CATALOG.filter((bug) => bug.kind === 'report');
const CHECK = BUG_CATALOG.find((bug) => bug.kind === 'check');

export function HomePage() {
  const server = useServerStatus();
  const [starting, setStarting] = useState<Bug['id'] | null>(null);
  const [problem, setProblem] = useState<StartProblem | null>(null);

  useEffect(() => {
    document.title = 'ReproLab';
  }, []);

  const canStart = server === 'ready' && starting === null;

  const start = async (bug: Bug): Promise<void> => {
    setStarting(bug.id);
    setProblem(null);
    try {
      // The only thing sent is the id of a report from the fixed list.
      navigate(`/runs/${await createRun(bug.id)}`);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setProblem({
          message: error.message,
          ...(error.activeRunId === undefined ? {} : { activeRunId: error.activeRunId }),
        });
      } else {
        setProblem({ message: 'Something went wrong. Please try again.' });
      }
      setStarting(null);
    }
  };

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <h1 id="page-title" tabIndex={-1} className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Turn a bug report into a failing test
        </h1>
        <p className={MUTED}>
          Pick a bug report. An AI agent uses a demo shop like a real visitor, one action at a
          time, until it sees the bug. It then hands over a Playwright test. The test is run 3
          times with the bug switched on and 3 times with it off. Only those runs decide the
          result, never the AI.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link to="/recorded" className={`inline-block ${QUIET_BUTTON}`}>
            Watch a recorded run
          </Link>
          <ServerLine status={server} />
        </div>
      </header>

      {problem && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          <p>{problem.message}</p>
          {problem.activeRunId !== undefined && (
            <Link
              to={`/runs/${problem.activeRunId}`}
              className="font-semibold underline underline-offset-2"
            >
              Watch the run in progress
            </Link>
          )}
        </div>
      )}

      <section aria-labelledby="reports-heading" className="space-y-4">
        <div>
          <h2 id="reports-heading" className={H2}>
            Bug reports
          </h2>
          <p className={`mt-1 text-sm ${MUTED}`}>
            These are the only inputs. You cannot type your own text or point the agent at another
            site. One of the six reports is false: the shop is right and the reporter is wrong.
            A live run takes several minutes, and the free AI budget allows about two a day.
          </p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {REPORTS.map((bug) => (
            <li key={bug.id} className={`flex flex-col gap-3 ${CARD}`}>
              <h3 className="font-semibold">{bug.title}</h3>
              <p className={`flex-1 text-sm ${MUTED}`}>{bug.reportText}</p>
              <div>
                <button
                  type="button"
                  onClick={() => void start(bug)}
                  disabled={!canStart}
                  aria-busy={starting === bug.id}
                  aria-label={`Reproduce: ${bug.title}`}
                  className={PRIMARY_BUTTON}
                >
                  {starting === bug.id ? 'Starting…' : 'Reproduce'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {CHECK && (
        <section aria-labelledby="check-heading" className={`space-y-3 ${CARD}`}>
          <h2 id="check-heading" className={H2}>
            {CHECK.title}
          </h2>
          <p className={`text-sm ${MUTED}`}>
            A quick test of the pipeline with no AI: a GitHub Actions job opens a test page in a
            real browser and sends a screenshot back through a signed message. Takes about a
            minute.
          </p>
          <button
            type="button"
            onClick={() => void start(CHECK)}
            disabled={!canStart}
            aria-busy={starting === CHECK.id}
            className={QUIET_BUTTON}
          >
            {starting === CHECK.id ? 'Starting…' : 'Run deployment check'}
          </button>
        </section>
      )}
    </div>
  );
}
