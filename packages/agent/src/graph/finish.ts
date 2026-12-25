import { expect } from '@playwright/test';
import type { Page } from 'playwright';
import { AssertionSchema, type Assertion } from '@reprolab/shared';
import { toPlaywright } from '../browser/executor.js';
import type { PageSnapshot } from '../browser/snapshot.js';
import { stableLocatorFor } from '../browser/stableLocator.js';
import type { AgentAssertion } from './schemas.js';

/**
 * Turns the model's final assertion into its stable form, and checks that it
 * could be worth verifying at all.
 *
 * The check is mechanical: is the assertion true on the page right now? The
 * assertion is meant to describe a healthy shop, and the agent is looking at
 * the bug. So if it is already true, a test built on it would pass and prove
 * nothing. This does not decide the result. The verifier still does that.
 */

export type FinishResult =
  { ok: true; assertion: Assertion } | { ok: false; observation: string };

/** True when the assertion holds on the page now, by Playwright's own rules. */
export async function holdsNow(page: Page, assertion: Assertion, timeoutMs = 1500): Promise<boolean> {
  const target = toPlaywright(page, assertion.target);
  const options = { timeout: timeoutMs };
  try {
    switch (assertion.matcher) {
      case 'toHaveText':
        await expect(target).toHaveText(assertion.expected, options);
        break;
      case 'toContainText':
        await expect(target).toContainText(assertion.expected, options);
        break;
      case 'toHaveValue':
        await expect(target).toHaveValue(assertion.expected, options);
        break;
      case 'toHaveCount':
        await expect(target).toHaveCount(assertion.expected, options);
        break;
      case 'toBeVisible':
        await expect(target).toBeVisible(options);
        break;
      case 'toBeHidden':
        await expect(target).toBeHidden(options);
        break;
      case 'toBeEnabled':
        await expect(target).toBeEnabled(options);
        break;
      case 'toBeDisabled':
        await expect(target).toBeDisabled(options);
        break;
    }
    return true;
  } catch {
    return false;
  }
}

export async function buildAssertion(
  page: Page,
  snapshot: PageSnapshot,
  proposed: AgentAssertion,
): Promise<FinishResult> {
  const info = snapshot.refs.get(proposed.ref);
  if (!info) {
    return {
      ok: false,
      observation: `There is no element "${proposed.ref}" in the current snapshot. Use an id that appears in it.`,
    };
  }

  const purpose =
    proposed.matcher === 'toHaveCount'
      ? 'count'
      : proposed.matcher === 'toHaveText' ||
          proposed.matcher === 'toContainText' ||
          proposed.matcher === 'toHaveValue'
        ? 'text'
        : 'state';
  const target = await stableLocatorFor(page, proposed.ref, info, { purpose });
  if (!target) {
    return {
      ok: false,
      observation: `Element ${proposed.ref} (${info.role}) cannot be named in a test. Assert on a different element that shows the result.`,
    };
  }

  // Put the pieces together and let the shared schema judge them. It knows
  // which matchers need an expected value and of what type.
  const expected =
    proposed.matcher === 'toHaveCount' && typeof proposed.expected === 'string'
      ? Number(proposed.expected)
      : typeof proposed.expected === 'number' && proposed.matcher !== 'toHaveCount'
        ? String(proposed.expected)
        : proposed.expected;
  const parsed = AssertionSchema.safeParse({
    matcher: proposed.matcher,
    target,
    ...(expected === null || expected === undefined ? {} : { expected }),
  });
  if (!parsed.success) {
    return {
      ok: false,
      observation: `The assertion is not valid: "${proposed.matcher}" ${
        ['toHaveText', 'toContainText', 'toHaveValue', 'toHaveCount'].includes(proposed.matcher)
          ? 'needs an "expected" value of the right type'
          : 'takes no "expected" value'
      }.`,
    };
  }

  if (await holdsNow(page, parsed.data)) {
    return {
      ok: false,
      observation:
        'That assertion is already true on this page, so a test with it would pass and show nothing. The assertion must say what a correct shop shows, and that must differ from what the page shows now. If the shop is in fact behaving correctly, use give_up.',
    };
  }

  return { ok: true, assertion: parsed.data };
}
