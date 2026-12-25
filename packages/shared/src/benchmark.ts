import { z } from 'zod';
import { BugIdSchema } from './catalog.js';

/**
 * The benchmark file: apps/web/public/benchmark.json.
 *
 * It is written by `npm run benchmark` from real agent runs and committed
 * with the site. Until that script has been run, the file holds `null`, and
 * the Benchmark page says so. No number on that page is typed in by hand.
 */
export const BenchmarkTrialSchema = z.object({
  status: z.enum(['REPRODUCED', 'NOT_REPRODUCED', 'FLAKY', 'ERROR']),
  /** How many actions the agent used. */
  actions: z.int(),
  /** How long the whole run took, exploring and verifying. */
  seconds: z.number(),
  /** The run's own explanation of its status. */
  reason: z.string(),
  /** When this trial was run. */
  at: z.iso.datetime(),
});
export type BenchmarkTrial = z.infer<typeof BenchmarkTrialSchema>;

export const BenchmarkRowSchema = z.object({
  bugId: BugIdSchema,
  /** The right answer for this report. */
  expected: z.enum(['REPRODUCED', 'NOT_REPRODUCED']),
  trials: z.array(BenchmarkTrialSchema),
});
export type BenchmarkRow = z.infer<typeof BenchmarkRowSchema>;

export const BenchmarkSchema = z
  .object({
    /** When the file was last written. */
    generatedAt: z.iso.datetime(),
    /** Which model made these runs. All trials in one file share it. */
    llmProvider: z.string(),
    llmModel: z.string(),
    rows: z.array(BenchmarkRowSchema),
  })
  .nullable();
export type Benchmark = z.infer<typeof BenchmarkSchema>;

export interface BenchmarkSummary {
  total: number;
  /** Trials that ended with the right answer. */
  correct: number;
  errors: number;
  flaky: number;
  avgActions: number;
  avgSeconds: number;
}

export function summarizeRow(row: BenchmarkRow): BenchmarkSummary {
  const total = row.trials.length;
  const sum = (pick: (trial: BenchmarkTrial) => number): number =>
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
