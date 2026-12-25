import type { TestOutcome } from '@reprolab/shared';

/**
 * The verdict. Plain rules, no AI.
 *
 * Input: what happened in each run of the generated test, with the bug
 * switched on and with it switched off. Output: one of four statuses and a
 * reason in plain English.
 */

export type Verdict = 'REPRODUCED' | 'NOT_REPRODUCED' | 'FLAKY' | 'ERROR';

export interface Decision {
  status: Verdict;
  reason: string;
}

export interface DecideInput {
  bugOn: readonly TestOutcome[];
  bugOff: readonly TestOutcome[];
  /**
   * True when "bug on" and "bug off" are the very same shop. That is the case
   * for the false report, which has no flag. Two identical shops cannot
   * honestly give different results, so a difference there means flaky.
   */
  sameEnvironment?: boolean;
}

const allAre = (outcomes: readonly TestOutcome[], wanted: TestOutcome): boolean =>
  outcomes.length > 0 && outcomes.every((outcome) => outcome === wanted);

const allSame = (outcomes: readonly TestOutcome[]): boolean =>
  outcomes.every((outcome) => outcome === outcomes[0]);

const list = (outcomes: readonly TestOutcome[]): string => outcomes.join(', ');

export function decide({ bugOn, bugOff, sameEnvironment = false }: DecideInput): Decision {
  if (bugOn.length === 0 || bugOff.length === 0) {
    return { status: 'ERROR', reason: 'The test was not run in both modes.' };
  }

  // 1. The runner itself broke. We know nothing about the bug.
  const crashes = [...bugOn, ...bugOff].filter((outcome) => outcome === 'crash').length;
  if (crashes > 0) {
    return {
      status: 'ERROR',
      reason: `The test runner broke on ${String(crashes)} of ${String(bugOn.length + bugOff.length)} runs.`,
    };
  }

  // 2. The same test on the same shop must give the same result every time.
  if (!allSame(bugOn) || !allSame(bugOff) || (sameEnvironment && bugOn[0] !== bugOff[0])) {
    return {
      status: 'FLAKY',
      reason: `The test gave different results on the same shop. Bug on: ${list(bugOn)}. Bug off: ${list(bugOff)}.`,
    };
  }

  // 3. The only way to "reproduced": fails on the assertion every time with
  //    the bug on, and passes every time with it off.
  if (allAre(bugOn, 'assertion_fail') && allAre(bugOff, 'pass')) {
    return {
      status: 'REPRODUCED',
      reason: `The test failed on its assertion ${String(bugOn.length)} of ${String(bugOn.length)} times with the bug on, and passed ${String(bugOff.length)} of ${String(bugOff.length)} times with the bug off.`,
    };
  }

  // 4. Everything else is "not reproduced". Say why.
  if (allAre(bugOn, 'pass')) {
    return {
      status: 'NOT_REPRODUCED',
      reason: 'The test passes even with the bug switched on, so it does not show the bug.',
    };
  }
  if (allAre(bugOn, 'setup_fail')) {
    return {
      status: 'NOT_REPRODUCED',
      reason:
        'The test broke before reaching its assertion (a missing element or a timeout). That does not count as reproducing the bug.',
    };
  }
  // The bug-on runs failed on the assertion, so the bug-off runs did not pass.
  return {
    status: 'NOT_REPRODUCED',
    reason: 'The test also fails on the healthy shop, so the test is wrong, not the app.',
  };
}
