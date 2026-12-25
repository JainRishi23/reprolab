import { describe, expect, it } from 'vitest';
import { isCleanProof, proofCells, proofCount, proofSentence } from './proof';

describe('proofCells', () => {
  it('gives three pending cells before anything has run', () => {
    expect(proofCells([]).map((cell) => cell.state)).toEqual(['pending', 'pending', 'pending']);
  });

  it('shows what each run did and pads the rest', () => {
    expect(proofCells(['assertion_fail', 'pass']).map((cell) => cell.state)).toEqual([
      'fail',
      'pass',
      'pending',
    ]);
  });

  it('never calls a broken run a failure of the assertion', () => {
    // A missing element or a crash is not evidence of the bug.
    expect(proofCells(['setup_fail', 'crash', 'assertion_fail']).map((cell) => cell.state)).toEqual([
      'broken',
      'broken',
      'fail',
    ]);
  });

  it('never returns more cells than asked for', () => {
    expect(proofCells(['pass', 'pass', 'pass', 'pass'])).toHaveLength(3);
  });
});

describe('proofSentence', () => {
  it('describes a clean reproduction', () => {
    expect(
      proofSentence(['assertion_fail', 'assertion_fail', 'assertion_fail'], ['pass', 'pass', 'pass']),
    ).toBe(
      'With the bug on: 3 failed on the assertion, of 3. With the bug off: 3 passed, of 3.',
    );
  });

  it('describes a mixed result without hiding any run', () => {
    expect(proofSentence(['assertion_fail', 'pass', 'crash'], [])).toBe(
      'With the bug on: 1 failed on the assertion, 1 passed, 1 crashed, of 3. With the bug off: not run.',
    );
  });
});

describe('isCleanProof', () => {
  const fails = ['assertion_fail', 'assertion_fail', 'assertion_fail'] as const;
  const passes = ['pass', 'pass', 'pass'] as const;

  it('is true only for three assertion failures and three passes', () => {
    expect(isCleanProof(fails, passes)).toBe(true);
  });

  it('is false when a run broke, passed with the bug on, or is missing', () => {
    expect(isCleanProof(['assertion_fail', 'assertion_fail', 'setup_fail'], passes)).toBe(false);
    expect(isCleanProof(['assertion_fail', 'pass', 'assertion_fail'], passes)).toBe(false);
    expect(isCleanProof(fails, ['pass', 'pass', 'assertion_fail'])).toBe(false);
    expect(isCleanProof(['assertion_fail', 'assertion_fail'], passes)).toBe(false);
    expect(isCleanProof(fails, [])).toBe(false);
  });
});

describe('proofCount', () => {
  it('says how a row went', () => {
    expect(proofCount(['assertion_fail', 'assertion_fail', 'assertion_fail'])).toBe('Failed 3 of 3');
    expect(proofCount(['pass', 'pass', 'pass'])).toBe('Passed 3 of 3');
    expect(proofCount(['assertion_fail', 'pass', 'assertion_fail'])).toBe('Failed 2 of 3');
    expect(proofCount([])).toBe('Not run yet');
  });

  it('never counts a broken run as a failure', () => {
    expect(proofCount(['assertion_fail', 'crash', 'assertion_fail'])).toBe('Broke 1 of 3');
    expect(proofCount(['setup_fail', 'setup_fail', 'setup_fail'])).toBe('Broke 3 of 3');
  });
});
