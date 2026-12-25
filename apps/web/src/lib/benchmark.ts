import { z } from 'zod';
import { BugIdSchema } from '@reprolab/shared';

/**
 * The benchmark file: /benchmark.json.
 *
 * It is written by `npm run benchmark` from real runs and committed with the
 * site. Until that script has been run, the file holds `null`, and the page
 * says so. No number on the benchmark page is typed in by hand.
 */
const TrialSchema = z.object({
  status: z.enum(['REPRODUCED', 'NOT_REPRODUCED', 'FLAKY', 'ERROR']),
  actions: z.int(),
  seconds: z.number(),
  reason: z.string(),
});

const RowSchema = z.object({
  bugId: BugIdSchema,
  /** The right answer for this report. */
  expected: z.enum(['REPRODUCED', 'NOT_REPRODUCED']),
  trials: z.array(TrialSchema),
});

export const BenchmarkSchema = z
  .object({
    generatedAt: z.iso.datetime(),
    llmProvider: z.string(),
    llmModel: z.string(),
    rows: z.array(RowSchema),
  })
  .nullable();
export type Benchmark = z.infer<typeof BenchmarkSchema>;
export type BenchmarkRow = z.infer<typeof RowSchema>;

export async function loadBenchmark(): Promise<Benchmark> {
  const response = await fetch('/benchmark.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('The benchmark file could not be loaded.');
  return BenchmarkSchema.parse(await response.json());
}

export interface RowSummary {
  total: number;
  /** Trials that ended with the right answer. */
  correct: number;
  errors: number;
  flaky: number;
  avgActions: number;
  avgSeconds: number;
}

export function summarize(row: BenchmarkRow): RowSummary {
  const total = row.trials.length;
  const sum = (pick: (trial: BenchmarkRow['trials'][number]) => number): number =>
    row.trials.reduce((acc, trial) => acc + pick(trial), 0);
  return {
    total,
    correct: row.trials.filter((trial) => trial.status === row.expected).length,
    errors: row.trials.filter((trial) => trial.status === 'ERROR').length,
    flaky: row.trials.filter((trial) => trial.status === 'FLAKY').length,
    avgActions: total === 0 ? 0 : Math.round((sum((t) => t.actions) / total) * 10) / 10,
    avgSeconds: total === 0 ? 0 : Math.round(sum((t) => t.seconds) / total),
  };
}
