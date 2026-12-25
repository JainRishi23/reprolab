import type { TestOutcome } from '@reprolab/shared';

/**
 * The "proof grid": the six test runs that decide a verdict, drawn as two
 * rows of three cells. This file turns raw outcomes into what each cell shows
 * and into one sentence for people who cannot see the grid.
 */
export type ProofState = 'pass' | 'fail' | 'broken' | 'pending';

export interface ProofCell {
  state: ProofState;
  /** What happened in this run, in words. */
  label: string;
}

/** The verifier runs the test this many times in each mode. */
export const RUNS_PER_MODE = 3;

function cellFor(outcome: TestOutcome): ProofCell {
  switch (outcome) {
    case 'pass':
      return { state: 'pass', label: 'passed' };
    case 'assertion_fail':
      return { state: 'fail', label: 'failed on the assertion' };
    case 'setup_fail':
      return { state: 'broken', label: 'broke before the assertion' };
    case 'crash':
      return { state: 'broken', label: 'crashed' };
  }
}

/** Always returns `size` cells. Runs that have not happened are "pending". */
export function proofCells(outcomes: readonly TestOutcome[], size = RUNS_PER_MODE): ProofCell[] {
  const cells = outcomes.slice(0, size).map(cellFor);
  while (cells.length < size) cells.push({ state: 'pending', label: 'not run' });
  return cells;
}

function countSentence(prefix: string, outcomes: readonly TestOutcome[]): string {
  if (outcomes.length === 0) return `${prefix}: not run.`;
  const counts = new Map<string, number>();
  for (const outcome of outcomes) {
    const { label } = cellFor(outcome);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const parts = [...counts].map(([label, count]) => `${String(count)} ${label}`);
  return `${prefix}: ${parts.join(', ')}, of ${String(outcomes.length)}.`;
}

/** One row in a few words, shown next to its marks: "Failed 3 of 3". */
export function proofCount(outcomes: readonly TestOutcome[]): string {
  if (outcomes.length === 0) return 'Not run yet';
  const total = String(outcomes.length);
  const cells = outcomes.map(cellFor);
  const count = (state: ProofState): number => cells.filter((cell) => cell.state === state).length;
  // A broken run is never counted as a failure of the assertion.
  if (count('broken') > 0) return `Broke ${String(count('broken'))} of ${total}`;
  if (count('fail') > 0) return `Failed ${String(count('fail'))} of ${total}`;
  return `Passed ${String(count('pass'))} of ${total}`;
}

/**
 * The whole grid as text, for screen readers.
 * "With the bug on: 3 failed on the assertion, of 3. With the bug off: 3 passed, of 3."
 */
export function proofSentence(
  bugOn: readonly TestOutcome[],
  bugOff: readonly TestOutcome[],
): string {
  return `${countSentence('With the bug on', bugOn)} ${countSentence('With the bug off', bugOff)}`;
}

/**
 * True for the one pattern that proves a bug: every run with the bug on
 * failed on the assertion, and every run with it off passed.
 */
export function isCleanProof(
  bugOn: readonly TestOutcome[],
  bugOff: readonly TestOutcome[],
): boolean {
  return (
    bugOn.length === RUNS_PER_MODE &&
    bugOff.length === RUNS_PER_MODE &&
    bugOn.every((outcome) => outcome === 'assertion_fail') &&
    bugOff.every((outcome) => outcome === 'pass')
  );
}
