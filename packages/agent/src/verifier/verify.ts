import { TestSpecSchema, type TestOutcome, type TestSpec } from '@reprolab/shared';
import { renderTest } from '../testgen/template.js';
import { decide, type Decision } from './decide.js';
import { runGeneratedTest, type RunTest } from './runTest.js';

/**
 * The verifier. It contains no AI and takes no opinion from the agent.
 *
 * It turns the spec into a test, runs that test several times against a shop
 * with the bug on and a shop with the bug off, and applies fixed rules to
 * what happened. A fresh shop is started for every single run, so no run can
 * be affected by the one before it.
 */

export interface ShopHandle {
  origin: string;
  stop(): Promise<void>;
}

export interface VerifyOptions {
  spec: TestSpec;
  /**
   * Starts a fresh shop. The verifier does not know which bug this is. It
   * only asks for "the bug on" or "the bug off".
   */
  startShop: (bugOn: boolean) => Promise<ShopHandle>;
  /** True when both modes are the same shop: the false report has no flag. */
  sameEnvironment?: boolean;
  runsPerMode?: number;
  /** How many test runs may go at the same time. */
  concurrency?: number;
  runTest?: RunTest;
  onProgress?: (done: number, total: number) => void;
}

export interface VerifyResult extends Decision {
  bugOn: TestOutcome[];
  bugOff: TestOutcome[];
  /** One line per run, for the logs. */
  details: string[];
  /** The exact test file that was run. */
  testCode: string;
}

interface Job {
  bugOn: boolean;
  index: number;
}

export async function verify(options: VerifyOptions): Promise<VerifyResult> {
  const spec = TestSpecSchema.parse(options.spec);
  const runsPerMode = options.runsPerMode ?? 3;
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const runTest = options.runTest ?? runGeneratedTest;
  const testCode = renderTest(spec);

  // on, off, on, off, ... so that both modes are spread over the same time.
  const jobs: Job[] = [];
  for (let index = 0; index < runsPerMode; index += 1) {
    jobs.push({ bugOn: true, index }, { bugOn: false, index });
  }

  const bugOn = new Array<TestOutcome>(runsPerMode).fill('crash');
  const bugOff = new Array<TestOutcome>(runsPerMode).fill('crash');
  const details = new Array<string>(jobs.length).fill('');
  let done = 0;

  const runJob = async (job: Job, position: number): Promise<void> => {
    let outcome: TestOutcome;
    let detail: string;
    try {
      const shop = await options.startShop(job.bugOn);
      try {
        const run = await runTest({ testCode, origin: shop.origin });
        outcome = run.outcome;
        detail = run.detail;
      } finally {
        await shop.stop();
      }
    } catch (error) {
      // The shop would not start, or the runner threw. Either way: a crash.
      outcome = 'crash';
      detail = error instanceof Error ? error.message.slice(0, 200) : 'Unknown error';
    }
    (job.bugOn ? bugOn : bugOff)[job.index] = outcome;
    details[position] =
      `bug ${job.bugOn ? 'on ' : 'off'} run ${String(job.index + 1)}: ${outcome} - ${detail}`;
    done += 1;
    options.onProgress?.(done, jobs.length);
  };

  // A small pool: `concurrency` workers take jobs from the list until it is empty.
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      const position = next;
      next += 1;
      const job = jobs[position];
      if (job) await runJob(job, position);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));

  return {
    ...decide({ bugOn, bugOff, sameEnvironment: options.sameEnvironment ?? false }),
    bugOn,
    bugOff,
    details,
    testCode,
  };
}
