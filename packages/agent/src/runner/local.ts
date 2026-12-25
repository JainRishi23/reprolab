import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { BUG_CATALOG, findBug } from '@reprolab/shared';
import { providerFromEnv } from '../llm/fromEnv.js';
import { createFileTrace } from '../trace/trace.js';
import { FLAG_FOR_REPORT, type ReportId } from './bugs.js';
import { reproduce } from './reproduce.js';

/**
 * Runs the agent on one bug report, on this computer, with a real model.
 *
 *   npm run agent -- --bug=coupon-total
 *
 * Settings come from the environment or from a .env file in the repo root:
 *   LLM_PROVIDER=groq            (or "ollama")
 *   LLM_MODEL=openai/gpt-oss-120b
 *   GROQ_API_KEY=...             (Groq only. Never commit it.)
 *
 * Everything is saved under packages/agent/.runs/: the full trace, a
 * screenshot per step, and the generated test.
 */
const REPORT_IDS = Object.keys(FLAG_FOR_REPORT) as ReportId[];

function isReportId(value: string): value is ReportId {
  return (REPORT_IDS as string[]).includes(value);
}

async function main(): Promise<number> {
  const arg = process.argv.find((value) => value.startsWith('--bug='))?.slice('--bug='.length);
  if (arg === undefined || !isReportId(arg)) {
    console.error('Usage: npm run agent -- --bug=<id>\n\nBug reports:');
    for (const bug of BUG_CATALOG) {
      if (bug.kind === 'report') console.error(`  ${bug.id.padEnd(18)} ${bug.title}`);
    }
    return 2;
  }

  let provider;
  try {
    provider = providerFromEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Bad settings.');
    console.error('Set LLM_PROVIDER, LLM_MODEL and (for Groq) GROQ_API_KEY. See .env.example.');
    return 2;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = fileURLToPath(new URL(`../../.runs/local-${stamp}-${arg}`, import.meta.url));
  const trace = createFileTrace(runDir);
  const bug = findBug(arg);

  console.log(`Report:  ${bug.title}`);
  console.log(`Model:   ${provider.name} / ${provider.model}`);
  console.log(`Saving:  ${runDir}\n`);

  const mongod = await MongoMemoryServer.create();
  const started = Date.now();
  try {
    const result = await reproduce({
      reportId: arg,
      provider,
      mongoUri: mongod.getUri(),
      trace,
      onStage: (stage) => {
        console.log(`\n== ${stage} ==`);
      },
      onPlan: (plan) => {
        plan.steps.forEach((step, index) => {
          console.log(`  plan ${String(index + 1)}. ${step}`);
        });
        console.log(`  expected: ${plan.expected}`);
        console.log(`  reported: ${plan.reported}`);
      },
      onStep: async (step) => {
        console.log(`  ${String(step.number).padStart(2)}. ${step.ok ? ' ' : 'x'} ${step.summary}`);
        if (step.reason !== '') console.log(`        why: ${step.reason}`);
        console.log(`        saw: ${step.observation}`);
        if (step.screenshot) {
          const file = path.join(runDir, `step-${String(step.number).padStart(2, '0')}.jpg`);
          await writeFile(file, step.screenshot).catch(() => undefined);
        }
      },
    });

    if (result.testCode !== null) {
      await writeFile(path.join(runDir, 'repro.spec.ts'), result.testCode, 'utf8');
    }
    console.log(`\n== result ==`);
    console.log(`  ${result.status}`);
    console.log(`  ${result.reason}`);
    if (result.bugOn.length > 0) {
      console.log(`  bug on:  ${result.bugOn.join(', ')}`);
      console.log(`  bug off: ${result.bugOff.join(', ')}`);
    }
    console.log(`  actions: ${String(result.actionCount)}, time: ${String(Math.round((Date.now() - started) / 1000))} s`);
    console.log(`  trace:   ${trace.file}`);
    return result.status === 'ERROR' ? 1 : 0;
  } finally {
    await trace.flush();
    await mongod.stop();
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'The run failed.');
    process.exitCode = 1;
  });
