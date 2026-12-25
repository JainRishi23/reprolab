import { useEffect, useState } from 'react';
import { findBug, summarizeRow, type Benchmark } from '@reprolab/shared';
import { Callout, EmptyState, LINK, MUTED, PageHeader, StatusLine } from '../components/ui';
import { loadBenchmark } from '../lib/benchmark';
import { isScripted } from '../lib/recorded';
import { formatWhen } from '../lib/runText';
import { Link } from '../router';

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
    <div className="space-y-8">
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

      {state.status === 'ready' && state.data === null && (
        <EmptyState title="No benchmark has been run yet">
          <p>
            The numbers are written by a script from real agent runs. Until it has run with a real
            AI model, this page stays empty instead of showing made-up figures.
          </p>
          <p className="mt-2">
            One real run exists so far. You can{' '}
            <Link to="/recorded" className={LINK}>
              watch it as a recording
            </Link>
            .
          </p>
        </EmptyState>
      )}

      {state.status === 'ready' && state.data !== null && <Results data={state.data} />}
    </div>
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

      <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <p>
          <span className="block text-4xl font-semibold tracking-tight tabular-nums">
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

      {/* A phone has no room for seven columns, so each report becomes a small block. */}
      <ul className="divide-y divide-line rounded-panel border border-line bg-surface sm:hidden">
        {rows.map(({ row, summary }) => (
          <li key={row.bugId} className="space-y-2 p-4">
            <p className="font-semibold">{findBug(row.bugId).title}</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className={MUTED}>Right answer</dt>
              <dd>{row.expected === 'REPRODUCED' ? 'Reproduced' : 'Not reproduced'}</dd>
              <dt className={MUTED}>Correct</dt>
              <dd className="font-semibold tabular-nums">
                {summary.correct} of {summary.total}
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

      <div className="hidden overflow-x-auto rounded-panel border border-line bg-surface sm:block">
        <table className="w-full min-w-[42rem] text-left text-sm">
          <caption className="sr-only">Benchmark results per bug report</caption>
          <thead className={`border-b border-line ${MUTED}`}>
            <tr>
              <th scope="col" className="px-5 py-3 font-medium">
                Report
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Right answer
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Correct
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Flaky
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Errors
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Average actions
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Average time
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, summary }) => (
              <tr key={row.bugId} className="border-b border-line last:border-0">
                <th scope="row" className="px-5 py-3 font-medium">
                  {findBug(row.bugId).title}
                </th>
                <td className="px-5 py-3">
                  {row.expected === 'REPRODUCED' ? 'Reproduced' : 'Not reproduced'}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">
                  {summary.correct} of {summary.total}
                </td>
                <td className="px-5 py-3 text-right tabular-nums">{summary.flaky}</td>
                <td className="px-5 py-3 text-right tabular-nums">{summary.errors}</td>
                <td className="px-5 py-3 text-right tabular-nums">{summary.avgActions}</td>
                <td className="px-5 py-3 text-right tabular-nums">{summary.avgSeconds}&nbsp;s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
