import { useEffect, useState } from 'react';
import { BUG_CATALOG, type Bug, type RunView } from '@reprolab/shared';
import { ProofGrid } from '../components/ProofGrid';
import { ServerLine } from '../components/ServerLine';
import { PlayIcon } from '../components/icons';
import { Callout, LINK, MEASURE, MUTED, StatusBadge, buttonClass } from '../components/ui';
import { useServerStatus } from '../hooks/useServerStatus';
import { ApiRequestError, createRun } from '../lib/api';
import { loadRecordedIndex, loadRecordedRun } from '../lib/recorded';
import { formatWhen, statusLook, titleOf } from '../lib/runText';
import { Link, navigate } from '../router';

interface StartProblem {
  message: string;
  activeRunId?: string;
}

const REPORTS = BUG_CATALOG.filter((bug) => bug.kind === 'report');
const CHECK = BUG_CATALOG.find((bug) => bug.kind === 'check');

interface Featured {
  name: string;
  view: RunView;
}

/** The newest recorded run, if the site ships one. It is the home page's opening picture. */
function useFeaturedRun(): Featured | 'loading' | 'none' {
  const [featured, setFeatured] = useState<Featured | 'loading' | 'none'>('loading');
  useEffect(() => {
    let cancelled = false;
    loadRecordedIndex()
      .then(async (entries) => {
        const newest = entries[0];
        if (newest === undefined) return 'none' as const;
        return { name: newest.name, view: await loadRecordedRun(newest.name) };
      })
      .then((result) => {
        if (!cancelled) setFeatured(result);
      })
      .catch(() => {
        if (!cancelled) setFeatured('none');
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return featured;
}

/**
 * The opening figure: the six test runs of a real recorded run.
 *
 * It shows the site's whole idea in one picture, with real data. If there is
 * no recording, it shows the same grid as a labelled example instead.
 */
function ProofFigure({ featured }: { featured: Featured | 'loading' | 'none' }) {
  const real = typeof featured === 'object' && featured.view.verification !== null ? featured : null;
  const verification = real?.view.verification ?? null;

  return (
    <figure className="relative overflow-hidden rounded-panel border border-line bg-surface shadow-float">
      <div aria-hidden="true" className="graph-paper absolute inset-0 opacity-45" />
      <div className="relative space-y-5 p-6 sm:p-8">
        <figcaption className="space-y-1">
          <p className={`text-sm ${MUTED}`}>
            {real
              ? `Recorded run from ${formatWhen(real.view.createdAt)}`
              : featured === 'loading'
                ? 'Loading a recorded run…'
                : 'An example of a reproduced bug'}
          </p>
          <p className="text-lg font-semibold">
            {real ? titleOf(real.view) : 'How a verdict is decided'}
          </p>
        </figcaption>

        {featured === 'loading' ? (
          <ProofGrid bugOn={[]} bugOff={[]} />
        ) : verification ? (
          <ProofGrid bugOn={verification.bugOn} bugOff={verification.bugOff} animate />
        ) : (
          <ProofGrid
            bugOn={['assertion_fail', 'assertion_fail', 'assertion_fail']}
            bugOff={['pass', 'pass', 'pass']}
            animate
          />
        )}

        <div className="space-y-2">
          {real && (
            <p>
              <StatusBadge status={real.view.status} />
            </p>
          )}
          <p className="max-w-[46ch] text-sm">
            {real
              ? statusLook(real.view.status).meaning
              : 'The test must fail 3 times with the bug switched on and pass 3 times with it off.'}{' '}
            Six real test runs decide. The AI does not get a vote.
          </p>
        </div>
      </div>
    </figure>
  );
}

export function HomePage() {
  const server = useServerStatus();
  const featured = useFeaturedRun();
  const [starting, setStarting] = useState<Bug['id'] | null>(null);
  const [problem, setProblem] = useState<StartProblem | null>(null);

  useEffect(() => {
    document.title = 'ReproLab';
  }, []);

  const canStart = server === 'ready' && starting === null;
  const recordedTo = typeof featured === 'object' ? `/recorded/${featured.name}` : '/recorded';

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
    <div className="space-y-12 sm:space-y-16">
      <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
        <div className="space-y-6">
          <h1
            id="page-title"
            tabIndex={-1}
            className="max-w-[16ch] text-4xl font-semibold tracking-tight sm:text-5xl"
          >
            Turn a bug report into a failing test
          </h1>
          <p className={`text-lg ${MUTED} max-w-[56ch]`}>
            Pick a bug report. An AI agent uses a demo shop like a real visitor, one action at a
            time, until it sees the bug. It then hands over a Playwright test, and that test is
            run 3 times with the bug switched on and 3 times with it off.
          </p>
          {/* The recording is the main action: it always works, and live runs are rationed. */}
          <Link to={recordedTo} className={buttonClass('primary')}>
            <PlayIcon className="size-4" />
            Watch a recorded run
          </Link>
        </div>
        <ProofFigure featured={featured} />
      </section>

      <section aria-labelledby="reports-heading" className="space-y-5">
        <div className="space-y-2">
          <h2 id="reports-heading" className="text-2xl font-semibold tracking-tight">
            Start a live run
          </h2>
          <p className={`${MUTED} ${MEASURE}`}>
            These six reports are the only inputs. You cannot type your own text or point the
            agent at another site. One of them is false: the shop is right and the reporter is
            wrong. A live run takes a few minutes, and the free AI budget allows about two a day.
          </p>
          <ServerLine status={server} />
        </div>

        {problem && (
          <Callout tone="warn" role="alert">
            <p>{problem.message}</p>
            {problem.activeRunId !== undefined && (
              <p>
                <Link to={`/runs/${problem.activeRunId}`} className={LINK}>
                  Watch the run in progress
                </Link>
              </p>
            )}
          </Callout>
        )}

        <ul className="divide-y divide-line rounded-panel border border-line bg-surface">
          {REPORTS.map((bug) => (
            <li
              key={bug.id}
              className="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6"
            >
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold">{bug.title}</h3>
                {/* The report is what a person wrote, so it is set as a quotation. */}
                <blockquote className={`text-sm ${MUTED} ${MEASURE}`}>
                  &ldquo;{bug.reportText}&rdquo;
                </blockquote>
              </div>
              <button
                type="button"
                onClick={() => void start(bug)}
                disabled={!canStart}
                aria-busy={starting === bug.id}
                aria-label={`Reproduce: ${bug.title}`}
                className={`${buttonClass('secondary')} sm:min-w-32`}
              >
                {starting === bug.id ? 'Starting…' : 'Reproduce'}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {CHECK && (
        <section
          aria-labelledby="check-heading"
          className="grid gap-x-8 gap-y-4 border-t border-line pt-8 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
        >
          <div className="space-y-1.5">
            <h2 id="check-heading" className="text-lg font-semibold">
              {CHECK.title}
            </h2>
            <p className={`text-sm ${MUTED} ${MEASURE}`}>
              A quick test of the pipeline with no AI. A GitHub Actions job opens a test page in a
              real browser and sends a screenshot back through a signed message. It takes about a
              minute and does not use the AI budget.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void start(CHECK)}
            disabled={!canStart}
            aria-busy={starting === CHECK.id}
            className={buttonClass('secondary')}
          >
            {starting === CHECK.id ? 'Starting…' : 'Run deployment check'}
          </button>
        </section>
      )}
    </div>
  );
}
