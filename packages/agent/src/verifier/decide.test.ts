import { describe, expect, it } from 'vitest';
import type { TestOutcome } from '@reprolab/shared';
import { decide } from './decide.js';

const three = (outcome: TestOutcome): TestOutcome[] => [outcome, outcome, outcome];

describe('decide: the rules that turn test runs into a verdict', () => {
  it('REPRODUCED: fails on the assertion 3/3 with the bug on, passes 3/3 with it off', () => {
    const decision = decide({ bugOn: three('assertion_fail'), bugOff: three('pass') });
    expect(decision.status).toBe('REPRODUCED');
    expect(decision.reason).toContain('3 of 3');
  });

  it('that is the ONLY combination that gives REPRODUCED', () => {
    const outcomes: TestOutcome[] = ['pass', 'assertion_fail', 'setup_fail', 'crash'];
    const reproduced: string[] = [];
    // Every possible set of three runs, both modes: 4^6 = 4096 combinations.
    const triples = outcomes.flatMap((a) => outcomes.flatMap((b) => outcomes.map((c) => [a, b, c])));
    for (const bugOn of triples) {
      for (const bugOff of triples) {
        if (decide({ bugOn, bugOff }).status === 'REPRODUCED') {
          reproduced.push(`${bugOn.join()}|${bugOff.join()}`);
        }
      }
    }
    expect(reproduced).toEqual(['assertion_fail,assertion_fail,assertion_fail|pass,pass,pass']);
  });

  describe('NOT_REPRODUCED', () => {
    it('the test passes even with the bug on', () => {
      const decision = decide({ bugOn: three('pass'), bugOff: three('pass') });
      expect(decision.status).toBe('NOT_REPRODUCED');
      expect(decision.reason).toContain('passes even with the bug switched on');
    });

    it('the test fails on the healthy shop too, so the test is wrong', () => {
      const decision = decide({ bugOn: three('assertion_fail'), bugOff: three('assertion_fail') });
      expect(decision.status).toBe('NOT_REPRODUCED');
      expect(decision.reason).toContain('also fails on the healthy shop');
    });

    it('a missing element or timeout with the bug on does not count', () => {
      const decision = decide({ bugOn: three('setup_fail'), bugOff: three('pass') });
      expect(decision.status).toBe('NOT_REPRODUCED');
      expect(decision.reason).toContain('does not count as reproducing');
    });

    it('a test that breaks in setup everywhere', () => {
      expect(decide({ bugOn: three('setup_fail'), bugOff: three('setup_fail') }).status).toBe(
        'NOT_REPRODUCED',
      );
    });

    it('fails on the assertion with the bug on, but breaks in setup with it off', () => {
      expect(decide({ bugOn: three('assertion_fail'), bugOff: three('setup_fail') }).status).toBe(
        'NOT_REPRODUCED',
      );
    });
  });

  describe('FLAKY', () => {
    it.each<[TestOutcome[], TestOutcome[]]>([
      [['assertion_fail', 'assertion_fail', 'pass'], three('pass')],
      [['assertion_fail', 'pass', 'assertion_fail'], three('pass')],
      [three('assertion_fail'), ['pass', 'pass', 'assertion_fail']],
      [three('assertion_fail'), ['pass', 'setup_fail', 'pass']],
      [['setup_fail', 'assertion_fail', 'assertion_fail'], three('pass')],
    ])('bug on %j, bug off %j', (bugOn, bugOff) => {
      const decision = decide({ bugOn, bugOff });
      expect(decision.status).toBe('FLAKY');
      expect(decision.reason).toContain('different results');
    });

    it('2 fails out of 3 is flaky, never "reproduced"', () => {
      expect(
        decide({ bugOn: ['assertion_fail', 'assertion_fail', 'pass'], bugOff: three('pass') }).status,
      ).not.toBe('REPRODUCED');
    });
  });

  describe('ERROR', () => {
    it('any crash of the test runner', () => {
      const decision = decide({
        bugOn: ['assertion_fail', 'crash', 'assertion_fail'],
        bugOff: three('pass'),
      });
      expect(decision.status).toBe('ERROR');
      expect(decision.reason).toContain('1 of 6');
    });

    it('a crash wins over everything else', () => {
      expect(decide({ bugOn: three('assertion_fail'), bugOff: ['pass', 'pass', 'crash'] }).status).toBe(
        'ERROR',
      );
    });

    it('no runs at all', () => {
      expect(decide({ bugOn: [], bugOff: [] }).status).toBe('ERROR');
      expect(decide({ bugOn: three('assertion_fail'), bugOff: [] }).status).toBe('ERROR');
    });
  });

  describe('the false report: bug on and bug off are the same shop', () => {
    it('a passing test is NOT_REPRODUCED', () => {
      expect(
        decide({ bugOn: three('pass'), bugOff: three('pass'), sameEnvironment: true }).status,
      ).toBe('NOT_REPRODUCED');
    });

    it('a failing test is NOT_REPRODUCED: it fails on a healthy shop', () => {
      const decision = decide({
        bugOn: three('assertion_fail'),
        bugOff: three('assertion_fail'),
        sameEnvironment: true,
      });
      expect(decision.status).toBe('NOT_REPRODUCED');
    });

    it('can never be REPRODUCED: identical shops giving different results is flaky', () => {
      const decision = decide({
        bugOn: three('assertion_fail'),
        bugOff: three('pass'),
        sameEnvironment: true,
      });
      expect(decision.status).toBe('FLAKY');
    });
  });
});
