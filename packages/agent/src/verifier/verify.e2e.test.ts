import { describe, expect, inject, it } from 'vitest';
import { startShop, type BugFlag } from '@reprolab/demo-shop';
import type { TestSpec } from '@reprolab/shared';
import {
  couponSpec,
  freeShippingSpec,
  quantitySpec,
  refreshSpec,
  searchSpec,
  stockSpec,
} from '../test/handwrittenSpecs.js';
import { verify, type ShopHandle } from './verify.js';

/**
 * The verifier on the real thing: a real shop, the real Playwright test
 * runner, a real Chromium. Nothing is faked.
 *
 * Part 1 (this file): it ACCEPTS a correct test for each planted bug.
 */

const shopFor =
  (flag: BugFlag | null) =>
  (bugOn: boolean): Promise<ShopHandle> =>
    startShop({
      mongoUri: inject('shopMongoUri'),
      flags: new Set(bugOn && flag !== null ? [flag] : []),
    });

const correctTests: [string, BugFlag, TestSpec][] = [
  ['Removing a coupon does not restore the total', 'coupon-not-restored', couponSpec],
  ['Changing quantity does not update the subtotal', 'quantity-subtotal-stale', quantitySpec],
  ['Search fails when the text has trailing spaces', 'search-trailing-space', searchSpec],
  ['An out-of-stock item can still be added', 'out-of-stock-addable', stockSpec],
  ['Cart is lost after a page refresh', 'cart-lost-on-refresh', refreshSpec],
];

describe('verifier accepts a correct test', () => {
  it.each(correctTests)('%s -> REPRODUCED', async (_report, flag, spec) => {
    const result = await verify({ spec, startShop: shopFor(flag) });

    expect(result.details.join('\n')).not.toBe('');
    expect(result.bugOn, result.details.join('\n')).toEqual([
      'assertion_fail',
      'assertion_fail',
      'assertion_fail',
    ]);
    expect(result.bugOff, result.details.join('\n')).toEqual(['pass', 'pass', 'pass']);
    expect(result.status).toBe('REPRODUCED');
    expect(result.testCode).toContain("from '@playwright/test'");
  });

  it('a correct test for one bug does NOT reproduce a different bug', async () => {
    // The coupon test against a shop whose only bug is in search.
    const result = await verify({ spec: couponSpec, startShop: shopFor('search-trailing-space') });
    expect(result.bugOn).toEqual(['pass', 'pass', 'pass']);
    expect(result.status).toBe('NOT_REPRODUCED');
  });
});

describe('the false report', () => {
  it('a correct test passes on the healthy shop -> NOT_REPRODUCED', async () => {
    const result = await verify({
      spec: freeShippingSpec,
      startShop: shopFor(null),
      sameEnvironment: true,
    });
    expect(result.bugOn, result.details.join('\n')).toEqual(['pass', 'pass', 'pass']);
    expect(result.bugOff).toEqual(['pass', 'pass', 'pass']);
    expect(result.status).toBe('NOT_REPRODUCED');
  });

  it('a test that claims the false bug fails on both shops -> NOT_REPRODUCED', async () => {
    // "Shipping should not be free" is simply wrong about the shop.
    const wrongClaim: TestSpec = {
      ...freeShippingSpec,
      title: 'Shipping is charged for an order of $50.00',
      assertion: {
        matcher: 'toHaveText',
        target: { by: 'testId', value: 'summary-shipping' },
        expected: '$5.00',
      },
    };
    const result = await verify({
      spec: wrongClaim,
      startShop: shopFor(null),
      sameEnvironment: true,
    });
    expect(result.bugOn, result.details.join('\n')).toEqual([
      'assertion_fail',
      'assertion_fail',
      'assertion_fail',
    ]);
    expect(result.status).toBe('NOT_REPRODUCED');
    expect(result.reason).toContain('also fails on the healthy shop');
  });
});
