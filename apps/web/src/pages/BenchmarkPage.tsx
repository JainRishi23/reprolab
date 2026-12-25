import { useEffect, useState } from 'react';
import { findBug, summarizeRow, type Benchmark } from '@reprolab/shared';
import { loadBenchmark } from '../lib/benchmark';
import { isScripted } from '../lib/recorded';
import { formatWhen } from '../lib/runText';
import { CARD, MUTED } from '../lib/ui';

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
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Benchmark
        </h1>
        <p className={MUTED}>
          How often the agent gets each report right, measured by running it several times. The
          right answer is &quot;Reproduced&quot; for the five planted bugs and &quot;Not
          reproduced&quot; for the false report. Every number comes from real runs, failures
          included.
        </p>
      </header>

      {state.status === 'loading' && (
        <p role="status" className={`text-sm ${MUTED}`}>
          Loading the benchmark…
        </p>
      )}

      {state.status === 'error' && (
        <p role="alert" className={CARD}>
          The benchmark results could not be loaded.
        </p>
      )}

      {state.status === 'ready' && state.data === null && (
        <div className={CARD}>
          <p className="font-medium">No benchmark has been run yet.</p>
          <p className={`mt-1 text-sm ${MUTED}`}>
            The numbers are written by a script from real agent runs. Until it has been run with a
            real AI model, this page stays empty instead of showing made-up figures.
          </p>
        </div>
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
        <p
          role="note"
          className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          <strong>These are not AI results.</strong> The actions were chosen by the fixed script
          that stands in for the AI model in tests.
        </p>
      )}
      <p className="text-sm">
        <span className="font-semibold">
          {correct} of {total} runs
        </span>{' '}
        ended with the right answer. Model:{' '}
        <span className="font-mono text-xs">
          {data.llmProvider} / {data.llmModel}
        </span>
        . Measured {formatWhen(data.generatedAt)}.
      </p>
      <div className={`overflow-x-auto p-0 ${CARD}`}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Benchmark results per bug report</caption>
          <thead className={`border-b border-zinc-200 dark:border-zinc-800 ${MUTED}`}>
            <tr>
              <th scope="col" className="p-3 font-medium">
                Report
              </th>
              <th scope="col" className="p-3 font-medium">
                Right answer
              </th>
              <th scope="col" className="p-3 font-medium">
                Correct
              </th>
              <th scope="col" className="p-3 font-medium">
                Flaky
              </th>
              <th scope="col" className="p-3 font-medium">
                Errors
              </th>
              <th scope="col" className="p-3 font-medium">
                Avg actions
              </th>
              <th scope="col" className="p-3 font-medium">
                Avg time
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ row, summary }) => (
              <tr key={row.bugId} className="border-b border-zinc-100 last:border-0 dark:border-zinc-800">
                <th scope="row" className="p-3 font-medium">
                  {findBug(row.bugId).title}
                </th>
                <td className="p-3">
                  {row.expected === 'REPRODUCED' ? 'Reproduced' : 'Not reproduced'}
                </td>
                <td className="p-3 tabular-nums">
                  {summary.correct} of {summary.total}
                </td>
                <td className="p-3 tabular-nums">{summary.flaky}</td>
                <td className="p-3 tabular-nums">{summary.errors}</td>
                <td className="p-3 tabular-nums">{summary.avgActions}</td>
                <td className="p-3 tabular-nums">{summary.avgSeconds} s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
