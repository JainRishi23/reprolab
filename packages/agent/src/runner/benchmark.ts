import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BenchmarkSchema,
  type Benchmark,
  type BenchmarkRow,
  type BenchmarkTrial,
} from '@reprolab/shared';
import type { LlmProvider } from '../llm/provider.js';
import { createFileTrace } from '../trace/trace.js';
import { FLAG_FOR_REPORT, type ReportId } from './bugs.js';
import { reproduce } from './reproduce.js';

/**
 * The benchmark: run the agent on each report several times and write down
 * what really happened, failures included.
 *
 * The free AI budget allows about two runs a day, so a benchmark is built up
 * over several days. That is why this:
 *   - saves the file after every single run, so nothing is lost
 *   - adds to an existing file made with the same model, instead of
 *     starting again
 *   - stops as soon as the model becomes unavailable, instead of filling the
 *     file with errors
 */
export interface BenchmarkOptions {
  reportIds: readonly ReportId[];
  /** How many new runs to add per report. */
  trials: number;
  provider: LlmProvider;
  mongoUri: string;
  /** The JSON file to write: apps/web/public/benchmark.json. */
  outFile: string;
  /** A folder for the trace of every run. */
  tracesDir: string;
  log?: (line: string) => void;
  now?: () => Date;
}

/** The right answer: a planted bug is reproduced, the false report is not. */
export function expectedFor(reportId: ReportId): BenchmarkRow['expected'] {
  return FLAG_FOR_REPORT[reportId] === null ? 'NOT_REPRODUCED' : 'REPRODUCED';
}

async function readExisting(file: string): Promise<Benchmark> {
  try {
    return BenchmarkSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    return null;
  }
}

/** True when the reason says the model itself could not be used. */
function modelWasUnavailable(reason: string): boolean {
  return /rate limited|could not reach|kept answering|refused the request|not set/i.test(reason);
}

export async function runBenchmark(options: BenchmarkOptions): Promise<NonNullable<Benchmark>> {
  const { reportIds, trials, provider, mongoUri, outFile, tracesDir } = options;
  const now = options.now ?? (() => new Date());
  const log =
    options.log ??
    ((line: string): void => {
      console.log(line);
    });

  // Results from another model are not mixed in. They would not be comparable.
  const existing = await readExisting(outFile);
  const sameModel =
    existing !== null &&
    existing.llmProvider === provider.name &&
    existing.llmModel === provider.model;
  if (existing !== null && !sameModel) {
    log(
      `The existing file was made with ${existing.llmProvider} / ${existing.llmModel}. Starting a new one for ${provider.name} / ${provider.model}.`,
    );
  }
  const rows = new Map<string, BenchmarkRow>(
    sameModel ? existing.rows.map((row) => [row.bugId, row]) : [],
  );

  const save = async (): Promise<NonNullable<Benchmark>> => {
    const file: NonNullable<Benchmark> = {
      generatedAt: now().toISOString(),
      llmProvider: provider.name,
      llmModel: provider.model,
      rows: [...rows.values()],
    };
    await mkdir(path.dirname(outFile), { recursive: true });
    await writeFile(outFile, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    return file;
  };

  let file = await save();
  for (let trial = 1; trial <= trials; trial += 1) {
    for (const reportId of reportIds) {
      const row = rows.get(reportId) ?? {
        bugId: reportId,
        expected: expectedFor(reportId),
        trials: [],
      };
      rows.set(reportId, row);

      const started = Date.now();
      const stamp = now().toISOString().replace(/[:.]/g, '-');
      const result = await reproduce({
        reportId,
        provider,
        mongoUri,
        trace: createFileTrace(path.join(tracesDir, `${reportId}-${stamp}`)),
      });
      const record: BenchmarkTrial = {
        status: result.status,
        actions: result.actionCount,
        seconds: Math.round((Date.now() - started) / 100) / 10,
        reason: result.reason.slice(0, 300),
        at: now().toISOString(),
      };
      row.trials.push(record);
      file = await save();

      const right = record.status === row.expected ? 'right' : 'WRONG';
      log(
        `${reportId.padEnd(18)} ${record.status.padEnd(15)} ${right.padEnd(5)} ${String(record.actions).padStart(2)} actions ${String(record.seconds).padStart(6)} s`,
      );

      if (record.status === 'ERROR' && modelWasUnavailable(record.reason)) {
        log(`Stopping: ${record.reason}`);
        log('Everything so far is saved. Run the benchmark again later to add more runs.');
        return file;
      }
    }
  }
  return file;
}
