import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { TestOutcome } from '@reprolab/shared';
import { guardedLaunchOptions } from '../browser/originGuard.js';
import { STEP_TITLE, renderPlaywrightConfig } from '../testgen/template.js';

/**
 * Runs one generated test, once, with the real Playwright test runner, and
 * says what happened. No AI is involved anywhere in this file.
 */

export interface TestRun {
  outcome: TestOutcome;
  /** A short explanation, for the logs and the UI. */
  detail: string;
  durationMs: number;
}

export interface RunTestInput {
  /** The text of the generated test file. */
  testCode: string;
  /** The shop to run against. */
  origin: string;
  timeoutMs?: number;
}

export type RunTest = (input: RunTestInput) => Promise<TestRun>;

/**
 * Work folders live inside the package, so the generated test can find
 * `@playwright/test` in the repo's node_modules. The folder is in .gitignore.
 */
const RUNS_DIR = fileURLToPath(new URL('../../.runs', import.meta.url));

const playwrightCli = createRequire(import.meta.url).resolve('@playwright/test/cli');

/**
 * The test process gets only the environment it needs to find a browser.
 * The callback secret and the LLM key are never passed to it.
 */
const ENV_ALLOWLIST = [
  'PATH',
  'Path',
  'HOME',
  'USERPROFILE',
  'LOCALAPPDATA',
  'APPDATA',
  'SystemRoot',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'PLAYWRIGHT_BROWSERS_PATH',
  'CI',
];

function minimalEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ENV_ALLOWLIST) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

// Only the parts of Playwright's JSON report that are read here.
const StepSchema = z.object({
  title: z.string(),
  error: z.object({ message: z.string().optional() }).optional(),
});
const ResultSchema = z.object({
  status: z.string(),
  error: z.object({ message: z.string().optional() }).optional(),
  steps: z.array(StepSchema).optional(),
});
interface Suite {
  specs?: { tests?: { results?: unknown[] }[] }[];
  suites?: Suite[];
}
const ReportSchema = z.object({
  suites: z.array(z.unknown()).optional(),
  errors: z.array(z.unknown()).optional(),
});

function collectResults(suite: Suite, into: unknown[]): void {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      into.push(...(test.results ?? []));
    }
  }
  for (const child of suite.suites ?? []) collectResults(child, into);
}

/** Colour codes and long stack traces make error text unreadable. */
function tidy(message: string | undefined): string {
  // eslint-disable-next-line no-control-regex -- removing terminal colour codes
  const plain = (message ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  return plain.split('\n').slice(0, 6).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

/**
 * Reads Playwright's JSON report and decides the outcome.
 *
 * The generated test has named steps. A failure counts as "the assertion
 * failed" only when the step that failed is the one named ASSERTION. A
 * failure in any other step, or a timeout, is a setup failure.
 */
export function classifyReport(report: unknown): Pick<TestRun, 'outcome' | 'detail'> {
  const parsed = ReportSchema.safeParse(report);
  if (!parsed.success) return { outcome: 'crash', detail: 'The test report could not be read.' };

  const rawResults: unknown[] = [];
  for (const suite of parsed.data.suites ?? []) collectResults(suite as Suite, rawResults);
  if (rawResults.length !== 1) {
    return {
      outcome: 'crash',
      detail: `Expected exactly one test result, found ${String(rawResults.length)}.`,
    };
  }
  const result = ResultSchema.safeParse(rawResults[0]);
  if (!result.success) return { outcome: 'crash', detail: 'The test result could not be read.' };

  const { status, steps = [], error } = result.data;
  if (status === 'passed') return { outcome: 'pass', detail: 'The test passed.' };
  if (status === 'timedOut') {
    return { outcome: 'setup_fail', detail: 'The test ran out of time.' };
  }
  if (status !== 'failed') {
    return { outcome: 'crash', detail: `Unexpected test status "${status}".` };
  }

  const failedStep = steps.find((step) => step.error !== undefined);
  if (failedStep?.title === STEP_TITLE.assertion) {
    return { outcome: 'assertion_fail', detail: tidy(failedStep.error?.message) };
  }
  const where = failedStep ? `at "${failedStep.title}"` : 'outside the named steps';
  return {
    outcome: 'setup_fail',
    detail: `Failed ${where}: ${tidy(failedStep?.error?.message ?? error?.message)}`,
  };
}

function runProcess(args: string[], cwd: string, timeoutMs: number): Promise<'exited' | 'timeout'> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env: minimalEnv(), stdio: 'ignore' });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve('timeout');
    }, timeoutMs);
    const finish = (): void => {
      clearTimeout(timer);
      resolve('exited');
    };
    child.once('exit', finish);
    child.once('error', finish);
  });
}

export const runGeneratedTest: RunTest = async ({ testCode, origin, timeoutMs = 90_000 }) => {
  const started = Date.now();
  const workDir = path.join(RUNS_DIR, randomUUID());
  const reportFile = path.join(workDir, 'report.json');
  await mkdir(workDir, { recursive: true });

  try {
    await writeFile(path.join(workDir, 'repro.spec.ts'), testCode, 'utf8');
    await writeFile(
      path.join(workDir, 'playwright.config.ts'),
      renderPlaywrightConfig({
        baseURL: origin,
        reportFile,
        // The same lock as the agent's browser: this one shop and nothing else.
        launchOptions: guardedLaunchOptions(origin),
      }),
      'utf8',
    );

    const ended = await runProcess(
      [playwrightCli, 'test', '--config', path.join(workDir, 'playwright.config.ts')],
      workDir,
      timeoutMs,
    );
    if (ended === 'timeout') {
      return {
        outcome: 'crash',
        detail: 'The test runner did not finish in time.',
        durationMs: Date.now() - started,
      };
    }

    let report: unknown;
    try {
      report = JSON.parse(await readFile(reportFile, 'utf8'));
    } catch {
      return {
        outcome: 'crash',
        detail: 'The test runner produced no report.',
        durationMs: Date.now() - started,
      };
    }
    return { ...classifyReport(report), durationMs: Date.now() - started };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
};
