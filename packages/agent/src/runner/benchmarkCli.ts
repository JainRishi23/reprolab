import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { summarizeRow } from '@reprolab/shared';
import { providerFromEnv } from '../llm/fromEnv.js';
import { runBenchmark } from './benchmark.js';
import { FLAG_FOR_REPORT, type ReportId } from './bugs.js';

/**
 * Measures how often the agent gets each report right, with a real model.
 *
 *   npm run benchmark                          one run of each report
 *   npm run benchmark -- --trials=3            three runs of each
 *   npm run benchmark -- --bug=coupon-total    only one report
 *
 * It writes apps/web/public/benchmark.json, which the Benchmark page shows.
 * Runs are added to the existing file, so the benchmark can be built up over
 * several days. Settings: LLM_PROVIDER, LLM_MODEL and GROQ_API_KEY, from the
 * environment or a .env file.
 */
const REPORT_IDS = Object.keys(FLAG_FOR_REPORT) as ReportId[];

async function main(): Promise<number> {
  const arg = (name: string): string[] =>
    process.argv
      .filter((value) => value.startsWith(`--${name}=`))
      .map((value) => value.slice(name.length + 3));

  const trials = Number(arg('trials')[0] ?? '1');
  if (!Number.isInteger(trials) || trials < 1 || trials > 20) {
    console.error('--trials must be a whole number from 1 to 20.');
    return 2;
  }
  const wanted = arg('bug');
  const unknown = wanted.filter((id) => !(REPORT_IDS as string[]).includes(id));
  if (unknown.length > 0) {
    console.error(`Unknown report: ${unknown.join(', ')}. Known: ${REPORT_IDS.join(', ')}`);
    return 2;
  }
  const reportIds = wanted.length === 0 ? REPORT_IDS : (wanted as ReportId[]);

  let provider;
  try {
    provider = providerFromEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Bad settings.');
    console.error('Set LLM_PROVIDER, LLM_MODEL and (for Groq) GROQ_API_KEY. See .env.example.');
    return 2;
  }

  const outFile = fileURLToPath(new URL('../../../../apps/web/public/benchmark.json', import.meta.url));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tracesDir = fileURLToPath(new URL(`../../.runs/benchmark-${stamp}`, import.meta.url));

  console.log(`Model:   ${provider.name} / ${provider.model}`);
  console.log(`Reports: ${reportIds.join(', ')}`);
  console.log(`Runs:    ${String(trials)} of each\n`);

  const mongod = await MongoMemoryServer.create();
  try {
    const file = await runBenchmark({
      reportIds,
      trials,
      provider,
      mongoUri: mongod.getUri(),
      outFile,
      tracesDir,
    });

    console.log('\nTotals so far (all runs in the file):');
    let total = 0;
    let correct = 0;
    for (const row of file.rows) {
      const summary = summarizeRow(row);
      total += summary.total;
      correct += summary.correct;
      console.log(
        `  ${row.bugId.padEnd(18)} ${String(summary.correct)} of ${String(summary.total)} right, ${String(summary.flaky)} flaky, ${String(summary.errors)} errors`,
      );
    }
    console.log(`  ${String(correct)} of ${String(total)} runs ended with the right answer.`);
    console.log(`\nWritten to ${outFile}`);
    return 0;
  } finally {
    await mongod.stop();
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'The benchmark failed.');
    process.exitCode = 1;
  });
