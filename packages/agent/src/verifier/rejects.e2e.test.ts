import { describe, expect, inject, it } from 'vitest';
import { startShop, type BugFlag } from '@reprolab/demo-shop';
import type { TestSpec } from '@reprolab/shared';
import { couponSpec, searchSpec } from '../test/handwrittenSpecs.js';
import { verify, type ShopHandle } from './verify.js';

/**
 * The verifier on the real thing. Part 2 (this file): it REJECTS tests that
 * are wrong, broken or flaky. Every shop here has the coupon bug available,
 * so a correct test would be accepted. These tests are not correct.
 */

const FLAG: BugFlag = 'coupon-not-restored';

const couponShop = (bugOn: boolean): Promise<ShopHandle> =>
  startShop({ mongoUri: inject('shopMongoUri'), flags: new Set(bugOn ? [FLAG] : []) });

const total = { by: 'testId', value: 'summary-total' } as const;

describe('verifier rejects a wrong test', () => {
  it('a test that passes even with the bug on -> NOT_REPRODUCED', async () => {
    // It checks the subtotal, which the coupon bug does not touch.
    const spec: TestSpec = {
      ...couponSpec,
      title: 'The subtotal is $30.00',
      assertion: {
        matcher: 'toHaveText',
        target: { by: 'testId', value: 'summary-subtotal' },
        expected: '$30.00',
      },
    };
    const result = await verify({ spec, startShop: couponShop });
    expect(result.bugOn, result.details.join('\n')).toEqual(['pass', 'pass', 'pass']);
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('passes even with the bug switched on');
  });

  it('a test with a wrong expected value fails on the healthy shop too -> NOT_REPRODUCED', async () => {
    const spec: TestSpec = {
      ...couponSpec,
      assertion: { matcher: 'toHaveText', target: total, expected: '$99.99' },
    };
    const result = await verify({ spec, startShop: couponShop });
    expect(result.bugOff, result.details.join('\n')).toEqual([
      'assertion_fail',
      'assertion_fail',
      'assertion_fail',
    ]);
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('also fails on the healthy shop');
  });

  it('a step that clicks something that does not exist -> NOT_REPRODUCED, not a reproduction', async () => {
    const spec: TestSpec = {
      ...couponSpec,
      steps: [
        { type: 'goto', path: '/' },
        { type: 'click', target: { by: 'role', role: 'button', name: 'Add Unicorn to cart' } },
      ],
    };
    const result = await verify({ spec, startShop: couponShop });
    expect(result.bugOn, result.details.join('\n')).toEqual([
      'setup_fail',
      'setup_fail',
      'setup_fail',
    ]);
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('does not count as reproducing');
  });

  it('an assertion on an element that is missing -> NOT_REPRODUCED, not a reproduction', async () => {
    // With the search bug on, no product heading exists. "It should be
    // visible" then fails because the element is missing. A missing element
    // must never be taken as proof.
    const searchShop = (bugOn: boolean): Promise<ShopHandle> =>
      startShop({
        mongoUri: inject('shopMongoUri'),
        flags: new Set<BugFlag>(bugOn ? ['search-trailing-space'] : []),
      });
    const spec: TestSpec = {
      ...searchSpec,
      title: 'Blue Mug is shown',
      assertion: {
        matcher: 'toBeVisible',
        target: { by: 'role', role: 'heading', name: 'Blue Mug' },
      },
    };
    const result = await verify({ spec, startShop: searchShop });
    expect(result.bugOn, result.details.join('\n')).toEqual([
      'setup_fail',
      'setup_fail',
      'setup_fail',
    ]);
    expect(result.bugOff).toEqual(['pass', 'pass', 'pass']);
    expect(result.status).toBe('NOT_REPRODUCED');
  });
});

describe('verifier rejects a flaky result', () => {
  it('a shop that only sometimes has the bug -> FLAKY, never REPRODUCED', async () => {
    // The first "bug on" shop is secretly healthy. So the same test, in the
    // same mode, gives different results: pass once, fail twice.
    let bugOnShops = 0;
    const unreliable = (bugOn: boolean): Promise<ShopHandle> => {
      if (!bugOn) return couponShop(false);
      bugOnShops += 1;
      return couponShop(bugOnShops > 1);
    };
    const result = await verify({ spec: couponSpec, startShop: unreliable });

    expect([...result.bugOn].sort(), result.details.join('\n')).toEqual([
      'assertion_fail',
      'assertion_fail',
      'pass',
    ]);
    expect(result.status).toBe('FLAKY');
  });
});

describe('a generated test is safe to run whatever text it contains', () => {
  it('runs a spec full of code-like text as plain text', async () => {
    const attack = '"); process.exit(1); //';
    const spec: TestSpec = {
      title: attack,
      steps: [
        { type: 'goto', path: '/' },
        { type: 'fill', target: { by: 'label', text: 'Search products' }, text: attack },
        { type: 'click', target: { by: 'role', role: 'button', name: 'Search' } },
      ],
      // The shop echoes the search text back. It arrives as text, unchanged.
      assertion: {
        matcher: 'toHaveText',
        target: { by: 'testId', value: 'result-count' },
        expected: `No products found for "${attack}".`,
      },
    };
    const result = await verify({ spec, startShop: couponShop, runsPerMode: 1 });
    // The test ran to the end and passed. Nothing was executed as code.
    expect(result.bugOn, result.details.join('\n')).toEqual(['pass']);
    expect(result.bugOff).toEqual(['pass']);
  });
});
