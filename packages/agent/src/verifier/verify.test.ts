import { describe, expect, it } from 'vitest';
import type { TestOutcome } from '@reprolab/shared';
import { couponSpec } from '../test/handwrittenSpecs.js';
import type { RunTest } from './runTest.js';
import { verify, type ShopHandle } from './verify.js';

// These tests use a fake shop and a fake test runner, so they are instant.
// They check how the verifier organises its runs. The real thing is tested
// in verify.e2e.test.ts.

function fakeShops() {
  const started: boolean[] = [];
  let open = 0;
  let maxOpen = 0;
  let stopped = 0;
  const startShop = (bugOn: boolean): Promise<ShopHandle> => {
    started.push(bugOn);
    open += 1;
    maxOpen = Math.max(maxOpen, open);
    return Promise.resolve({
      // The address tells the fake runner which kind of shop it got.
      origin: `http://shop-${bugOn ? 'on' : 'off'}-${String(started.length)}`,
      stop: () => {
        open -= 1;
        stopped += 1;
        return Promise.resolve();
      },
    });
  };
  return {
    startShop,
    started,
    stats: () => ({ open, maxOpen, stopped }),
  };
}

/** A runner that answers by shop kind. */
const runnerWith =
  (onOutcome: TestOutcome, offOutcome: TestOutcome): RunTest =>
  ({ origin }) =>
    Promise.resolve({
      outcome: origin.includes('-on-') ? onOutcome : offOutcome,
      detail: 'fake',
      durationMs: 1,
    });

describe('verify (organisation)', () => {
  it('runs the test 3 times with the bug on and 3 times with it off', async () => {
    const shops = fakeShops();
    const result = await verify({
      spec: couponSpec,
      startShop: shops.startShop,
      runTest: runnerWith('assertion_fail', 'pass'),
    });

    expect(result.status).toBe('REPRODUCED');
    expect(result.bugOn).toEqual(['assertion_fail', 'assertion_fail', 'assertion_fail']);
    expect(result.bugOff).toEqual(['pass', 'pass', 'pass']);
    expect(shops.started.filter((bugOn) => bugOn)).toHaveLength(3);
    expect(shops.started.filter((bugOn) => !bugOn)).toHaveLength(3);
  });

  it('starts a fresh shop for every run and stops every one of them', async () => {
    const shops = fakeShops();
    await verify({
      spec: couponSpec,
      startShop: shops.startShop,
      runTest: runnerWith('pass', 'pass'),
    });
    expect(shops.started).toHaveLength(6);
    expect(shops.stats()).toMatchObject({ open: 0, stopped: 6 });
  });

  it('never runs more tests at once than the limit', async () => {
    const shops = fakeShops();
    const slow: RunTest = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { outcome: 'pass', detail: 'fake', durationMs: 5 };
    };
    await verify({ spec: couponSpec, startShop: shops.startShop, runTest: slow, concurrency: 2 });
    expect(shops.stats().maxOpen).toBe(2);
  });

  it('returns the exact test file it ran', async () => {
    const shops = fakeShops();
    const seen = new Set<string>();
    const runTest: RunTest = ({ testCode }) => {
      seen.add(testCode);
      return Promise.resolve({ outcome: 'pass', detail: 'fake', durationMs: 1 });
    };
    const result = await verify({ spec: couponSpec, startShop: shops.startShop, runTest });
    expect([...seen]).toEqual([result.testCode]);
    expect(result.testCode).toContain('Removing a coupon restores the full total');
  });

  it('reports ERROR when the test runner throws, and still stops the shop', async () => {
    const shops = fakeShops();
    const result = await verify({
      spec: couponSpec,
      startShop: shops.startShop,
      runTest: () => Promise.reject(new Error('browser would not start')),
    });
    expect(result.status).toBe('ERROR');
    expect(result.details.join('\n')).toContain('browser would not start');
    expect(shops.stats()).toMatchObject({ open: 0, stopped: 6 });
  });

  it('reports ERROR when a shop will not start', async () => {
    const result = await verify({
      spec: couponSpec,
      startShop: () => Promise.reject(new Error('port in use')),
      runTest: runnerWith('pass', 'pass'),
    });
    expect(result.status).toBe('ERROR');
    expect(result.bugOn).toEqual(['crash', 'crash', 'crash']);
  });

  it('reports FLAKY when one of the runs disagrees', async () => {
    const shops = fakeShops();
    let calls = 0;
    const runTest: RunTest = ({ origin }) => {
      calls += 1;
      const bugOn = origin.includes('-on-');
      // The third bug-on run passes instead of failing.
      const outcome: TestOutcome = !bugOn ? 'pass' : calls >= 5 ? 'pass' : 'assertion_fail';
      return Promise.resolve({ outcome, detail: 'fake', durationMs: 1 });
    };
    const result = await verify({
      spec: couponSpec,
      startShop: shops.startShop,
      runTest,
      concurrency: 1,
    });
    expect(result.status).toBe('FLAKY');
  });

  it('reports progress after every run', async () => {
    const shops = fakeShops();
    const progress: string[] = [];
    await verify({
      spec: couponSpec,
      startShop: shops.startShop,
      runTest: runnerWith('pass', 'pass'),
      onProgress: (done, total) => progress.push(`${String(done)}/${String(total)}`),
    });
    expect(progress).toEqual(['1/6', '2/6', '3/6', '4/6', '5/6', '6/6']);
  });

  it('refuses a spec that breaks the schema, before running anything', async () => {
    const shops = fakeShops();
    const bad = { ...couponSpec, steps: [{ type: 'goto', path: 'https://evil.example/' }] };
    await expect(
      verify({
        spec: bad as never,
        startShop: shops.startShop,
        runTest: runnerWith('pass', 'pass'),
      }),
    ).rejects.toThrow();
    expect(shops.started).toHaveLength(0);
  });
});
