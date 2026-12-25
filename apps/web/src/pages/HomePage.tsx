import { useEffect, useState } from 'react';
import { BUG_CATALOG, type Bug, type RunView } from '@reprolab/shared';
import { ProofGrid } from '../components/ProofGrid';
import { RunPlayer, RunPlayerPlaceholder } from '../components/RunPlayer';
import { ServerLine } from '../components/ServerLine';
import { ChevronIcon } from '../components/icons';
import { Callout, LINK, MEASURE, MUTED, buttonClass } from '../components/ui';
import { useServerStatus } from '../hooks/useServerStatus';
import { ApiRequestError, createRun } from '../lib/api';
import { loadRecordedIndex, loadRecordedRun } from '../lib/recorded';
import { formatWhen, titleOf } from '../lib/runText';
import { recordedSource } from '../lib/source';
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
 * The opening picture: a real recorded run that plays itself, step by step,
 * and ends with the six test runs that decided it.
 *
 * If there is no recording, it shows how a verdict is decided, labelled as an
 * example. Nothing here is made up to look like a run.
 */
function Opening({ featured }: { featured: Featured | 'loading' | 'none' }) {
  if (typeof featured === 'object') {
    return (
      <figure className="space-y-4">
        <RunPlayer
          view={featured.view}
          source={recordedSource(featured.name)}
          showVerdict
          autoPlay
        />
        <figcaption className={`px-1 text-sm ${MUTED}`}>
          Recorded run from {formatWhen(featured.view.createdAt)}: &ldquo;{titleOf(featured.view)}
          &rdquo;. A replay of real steps, not a live run.
        </figcaption>
      </figure>
    );
  }
  if (featured === 'loading') {
    return (
      <div className="space-y-4">
        <RunPlayerPlaceholder steps={8} />
        <p role="status" className={`px-1 text-sm ${MUTED}`}>
          Loading a recorded run…
        </p>
      </div>
    );
  }
  return (
    <div className="grid min-h-96 place-items-center rounded-field bg-field p-6 text-on-field lg:min-h-[36rem]">
        <figure className="space-y-6">
          <div className="rounded-panel bg-surface p-6 text-ink sm:p-8">
            <ProofGrid
              bugOn={['assertion_fail', 'assertion_fail', 'assertion_fail']}
              bugOff={['pass', 'pass', 'pass']}
            />
          </div>
          <figcaption className="max-w-[40ch] text-sm">
            An example of a reproduced bug. The test must fail 3 times with the bug switched on
            and pass 3 times with it off.
          </figcaption>
        </figure>
    </div>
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
    <div className="space-y-24 sm:space-y-36">
      <section className="space-y-10 sm:space-y-14">
        <div className="grid items-end gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h1
            id="page-title"
            tabIndex={-1}
            className="display max-w-[13ch] text-4xl sm:text-5xl"
          >
            Turn a bug report into a failing test
          </h1>
          <div className="space-y-6">
            <p className={`text-lg ${MUTED} max-w-[52ch]`}>
              An AI agent uses a demo shop like a real visitor until it sees the bug. It then
              hands over a Playwright test, and six real test runs decide if it is right.
            </p>
            <div className="flex flex-wrap gap-3">
              {/* The recording is the main action: it always works, and live runs are rationed. */}
              <Link to={recordedTo} className={buttonClass('primary')}>
                Open the recorded run
              </Link>
              <a href="#reports" className={buttonClass('secondary')}>
                Start a live run
              </a>
            </div>
          </div>
        </div>
        <Opening featured={featured} />
      </section>

      <section
        id="reports"
        aria-labelledby="reports-heading"
        className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
      >
        <div className="space-y-5 lg:sticky lg:top-28">
          <h2 id="reports-heading" className="display text-3xl">
            Pick a bug report
          </h2>
          <div className={`space-y-3 ${MUTED} max-w-[52ch]`}>
            <p>
              These six reports are the only inputs. You cannot type your own text or point the
              agent at another site.
            </p>
            <p>
              <strong className="font-semibold text-ink">One of them is false:</strong> the shop is
              right and the reporter is wrong.
            </p>
            <p>
              A live run takes a few minutes, and the free AI budget allows about two a day.
            </p>
          </div>
          <ServerLine status={server} />
        </div>

        <div className="min-w-0 space-y-4">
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

          <ul className="divide-y divide-line border-y border-line">
            {REPORTS.map((bug, index) => (
              <li key={bug.id}>
                {/* The shared name makes the browser close one report when another opens. */}
                <details name="report" open={index === 0} className="report group">
                  <summary className="flex min-h-18 cursor-pointer transition-colors duration-150 items-center justify-between gap-6 py-4 hover:text-brand">
                    <h3 className="text-lg font-semibold tracking-tight sm:text-xl">{bug.title}</h3>
                    <ChevronIcon className="size-5 transition-transform duration-300 ease-[cubic-bezier(0.2,0,0,1)] group-open:rotate-180" />
                  </summary>
                  <div className="space-y-5 pt-1 pb-7">
                    {/* The report is what a person wrote, so it is set as a quotation. */}
                    <blockquote className={`${MUTED} max-w-[60ch]`}>
                      &ldquo;{bug.reportText}&rdquo;
                    </blockquote>
                    <button
                      type="button"
                      onClick={() => void start(bug)}
                      disabled={!canStart}
                      aria-busy={starting === bug.id}
                      aria-label={`Reproduce: ${bug.title}`}
                      className={buttonClass('primary')}
                    >
                      {starting === bug.id ? 'Starting…' : 'Reproduce this bug'}
                    </button>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {CHECK && (
        <section
          aria-labelledby="check-heading"
          className="grid gap-x-16 gap-y-6 rounded-field bg-sunken p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
        >
          <div className="space-y-2">
            <h2 id="check-heading" className="text-xl font-semibold tracking-tight">
              Just want to see it work? Run the deployment check
            </h2>
            <p className={`${MUTED} ${MEASURE}`}>
              A quick test of the pipeline with no AI. A GitHub Actions job opens a test page in a
              real browser and sends back a screenshot. It takes about a minute and does not use
              the AI budget.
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
