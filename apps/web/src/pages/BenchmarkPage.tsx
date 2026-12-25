import { useEffect, useState } from 'react';
import {
  BUG_CATALOG,
  findBug,
  summarizeRow,
  type Benchmark,
  type BenchmarkRow,
} from '@reprolab/shared';
import { AlertIcon, CheckIcon, CrossIcon } from '../components/icons';
import { Callout, LINK, MEASURE, MUTED, PageHeader, StatusLine } from '../components/ui';
import { loadBenchmark } from '../lib/benchmark';
import { isScripted } from '../lib/recorded';
import { formatWhen } from '../lib/runText';
import { Link } from '../router';

const REPORTS = BUG_CATALOG.filter((bug) => bug.kind === 'report');

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: Benchmark };

export function BenchmarkPage() {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    document.title = 'Benchmark - ReproLab';
    let cancelled = false;
    loadBenchmark()
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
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
      <PageHeader title="Benchmark">
        How often the agent gets each report right, measured by running it several times. The
        right answer is &ldquo;Reproduced&rdquo; for the five planted bugs and &ldquo;Not
        reproduced&rdquo; for the false report. Every number comes from real runs, failures
        included.
      </PageHeader>

      {state.status === 'loading' && <StatusLine>Loading the benchmark…</StatusLine>}

      {state.status === 'error' && (
        <Callout tone="bad" role="alert">
          <p>The benchmark results could not be loaded. Reload the page to try again.</p>
        </Callout>
      )}

      {state.status === 'ready' && state.data === null && <NotMeasured />}

      {state.status === 'ready' && state.data !== null && <Results data={state.data} />}
    </div>
  );
}

/** Nothing has been measured. Show what will be, with empty places and no figures. */
function NotMeasured() {
  return (
    <div className="grid animate-appear items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">No benchmark has been run yet</h2>
        <p className={`${MUTED} ${MEASURE}`}>
          The numbers are written by a script from real agent runs. Until it has run with a real
          AI model, this page stays empty instead of showing made-up figures.
        </p>
        <p>
          <Link to="/recorded" className={`inline-flex min-h-11 items-center ${LINK}`}>
            Watch the recorded run instead
          </Link>
        </p>
      </div>
      <section aria-labelledby="waiting-heading" className="min-w-0">
        <h3 id="waiting-heading" className="font-semibold">
          What will be measured
        </h3>
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {REPORTS.map((bug) => (
            <li key={bug.id} className="flex items-center justify-between gap-6 py-4">
              <span className="min-w-0">{bug.title}</span>
              <span className="shrink-0">
                <span aria-hidden="true" className="flex gap-1.5">
                  {[0, 1, 2].map((slot) => (
                    <span
                      key={slot}
                      className="size-6 rounded-full border-2 border-dashed border-line-strong"
                    />
                  ))}
                </span>
                <span className="sr-only">Not measured yet</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** One mark per run: a tick for the right answer, a cross for a wrong one, a mark for an error. */
function TrialCells({ row }: { row: BenchmarkRow }) {
  return (
    <span aria-hidden="true" className="flex flex-wrap gap-1">
      {row.trials.map((trial, index) => {
        const right = trial.status === row.expected;
        const broke = trial.status === 'ERROR' || trial.status === 'FLAKY';
        const Icon = right ? CheckIcon : broke ? AlertIcon : CrossIcon;
        const colour = right ? 'bg-good-soft text-good' : broke ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad';
        return (
          <span
            key={index}
            className={`flex size-6 items-center justify-center rounded-full ${colour}`}
          >
            <Icon className="size-4" />
          </span>
        );
      })}
    </span>
  );
}

function Results({ data }: { data: NonNullable<Benchmark> }) {
  const rows = data.rows.map((row) => ({ row, summary: summarizeRow(row) }));
  const total = rows.reduce((sum, { summary }) => sum + summary.total, 0);
  const correct = rows.reduce((sum, { summary }) => sum + summary.correct, 0);

  return (
    <>
      {isScripted(data.llmProvider) && (
        <Callout tone="warn" role="note">
          <p>
            <strong>These are not AI results.</strong> The actions were chosen by the fixed script
            that stands in for the AI model in tests.
          </p>
        </Callout>
      )}

      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6 rounded-field bg-sunken p-6 sm:p-10">
        <p>
          <span className="display block text-4xl tabular-nums sm:text-5xl">
            {correct} of {total}
          </span>
          <span className={MUTED}>runs ended with the right answer</span>
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className={MUTED}>Model</dt>
          <dd translate="no" className="font-mono text-xs leading-6">
            {data.llmProvider} / {data.llmModel}
          </dd>
          <dt className={MUTED}>Measured</dt>
          <dd className="tabular-nums">{formatWhen(data.generatedAt)}</dd>
        </dl>
      </div>

      {/* Seven columns need a wide screen. Below that, each report is a small block. */}
      <ul className="divide-y divide-line rounded-panel bg-surface px-5 lg:hidden">
        {rows.map(({ row, summary }) => (
          <li key={row.bugId} className="space-y-3 py-5">
            <p className="font-semibold">{findBug(row.bugId).title}</p>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5 text-sm">
              <dt className={MUTED}>Right answer</dt>
              <dd>{row.expected === 'REPRODUCED' ? 'Reproduced' : 'Not reproduced'}</dd>
              <dt className={MUTED}>Correct</dt>
              <dd className="flex items-center gap-3 font-semibold tabular-nums">
                <TrialCells row={row} />
                <span className="whitespace-nowrap">
                  {summary.correct} of {summary.total}
                </span>
              </dd>
              <dt className={MUTED}>Flaky</dt>
              <dd className="tabular-nums">{summary.flaky}</dd>
              <dt className={MUTED}>Errors</dt>
              <dd className="tabular-nums">{summary.errors}</dd>
              <dt className={MUTED}>Average actions</dt>
              <dd className="tabular-nums">{summary.avgActions}</dd>
              <dt className={MUTED}>Average time</dt>
              <dd className="tabular-nums">{summary.avgSeconds}&nbsp;s</dd>
            </dl>
          </li>
        ))}
      </ul>

      <div className="hidden rounded-panel bg-surface px-3 py-2 lg:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Benchmark results per bug report</caption>
          <thead className={`border-b border-line ${MUTED}`}>
            <tr>
              <th scope="col" className="px-4 py-4 font-medium">
                Report
              </th>
              <th scope="col" className="px-4 py-4 font-medium">
                Right answer
              </th>
              <th scope="col" className="px-4 py-4 font-medium">
                Correct
              </th>
              <th scope="col" className="px-4 py-4 text-right font-medium">
                Flaky
              </th>
              <th scope="col" className="px-4 py-4 text-right font-medium">
                Errors
              </th>
              <th scope="col" className="px-4 py-4 text-right font-medium">
                Average actions
              </th>
              <th scope="col" className="px-4 py-4 text-right font-medium">
                Average time
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, summary }) => (
              <tr key={row.bugId} className="border-b border-line last:border-0">
                <th scope="row" className="px-4 py-4 font-medium">
                  {findBug(row.bugId).title}
                </th>
                <td className="px-4 py-4">
                  {row.expected === 'REPRODUCED' ? 'Reproduced' : 'Not reproduced'}
                </td>
                <td className="px-4 py-4 tabular-nums">
                  <span className="flex items-center gap-3">
                    <TrialCells row={row} />
                    <span className="whitespace-nowrap">
                      {summary.correct} of {summary.total}
                    </span>
                  </span>
                </td>
                <td className="px-4 py-4 text-right tabular-nums">{summary.flaky}</td>
                <td className="px-4 py-4 text-right tabular-nums">{summary.errors}</td>
                <td className="px-4 py-4 text-right tabular-nums">{summary.avgActions}</td>
                <td className="px-4 py-4 text-right tabular-nums">{summary.avgSeconds}&nbsp;s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
