import { z } from 'zod';
import { MAX_ACTIONS, SHOP_PATH_PATTERN } from './limits.js';

/**
 * A test, described as data.
 *
 * This is the only thing the agent is allowed to produce at the end of a run.
 * It is not code. A fixed template turns it into a Playwright test, and the
 * template can only write the few Playwright calls listed here. So whatever
 * the LLM outputs, the generated test cannot run arbitrary code.
 */

// ---------------------------------------------------------------------------
// How an element is found
// ---------------------------------------------------------------------------

/** ARIA roles a locator may use. A closed list, like everything else here. */
export const LOCATOR_ROLES = [
  'alert',
  'button',
  'cell',
  'checkbox',
  'columnheader',
  'combobox',
  'heading',
  'img',
  'link',
  'listitem',
  'option',
  'radio',
  'row',
  'rowheader',
  'searchbox',
  'spinbutton',
  'status',
  'switch',
  'tab',
  'textbox',
] as const;
export const LocatorRoleSchema = z.enum(LOCATOR_ROLES);
export type LocatorRole = z.infer<typeof LocatorRoleSchema>;

/**
 * Locators that stay valid across page loads. (While exploring, the agent
 * points at elements with short-lived references. Those are swapped for one
 * of these before a step is saved.)
 */
export const LocatorSchema = z.discriminatedUnion('by', [
  // data-testid="summary-total"
  z.strictObject({
    by: z.literal('testId'),
    value: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/),
  }),
  // A role and the exact accessible name, e.g. button "Apply coupon".
  z.strictObject({
    by: z.literal('role'),
    role: LocatorRoleSchema,
    name: z.string().min(1).max(120),
  }),
  // A form field, by its exact label, e.g. "Coupon code".
  z.strictObject({
    by: z.literal('label'),
    text: z.string().min(1).max(120),
  }),
]);
export type Locator = z.infer<typeof LocatorSchema>;

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

/** Keys the `press` step may send. */
export const PRESS_KEYS = [
  'Enter',
  'Tab',
  'Escape',
  'Space',
  'Backspace',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
] as const;
export const PressKeySchema = z.enum(PRESS_KEYS);

export const TestStepSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('goto'), path: z.string().max(200).regex(SHOP_PATH_PATTERN) }),
  z.strictObject({ type: z.literal('click'), target: LocatorSchema }),
  z.strictObject({ type: z.literal('fill'), target: LocatorSchema, text: z.string().max(200) }),
  z.strictObject({
    type: z.literal('select'),
    target: LocatorSchema,
    value: z.string().min(1).max(100),
  }),
  z.strictObject({ type: z.literal('press'), key: PressKeySchema }),
]);
export type TestStep = z.infer<typeof TestStepSchema>;

// ---------------------------------------------------------------------------
// The one assertion
// ---------------------------------------------------------------------------

/**
 * What must be true in a healthy app. The test fails when the bug is there.
 * Each matcher is a Playwright "web-first" assertion: it retries for a few
 * seconds, so a page that is still updating does not cause a false failure.
 */
export const AssertionSchema = z.discriminatedUnion('matcher', [
  z.strictObject({
    matcher: z.literal('toHaveText'),
    target: LocatorSchema,
    expected: z.string().max(200),
  }),
  z.strictObject({
    matcher: z.literal('toContainText'),
    target: LocatorSchema,
    expected: z.string().min(1).max(200),
  }),
  z.strictObject({
    matcher: z.literal('toHaveValue'),
    target: LocatorSchema,
    expected: z.string().max(200),
  }),
  z.strictObject({
    matcher: z.literal('toHaveCount'),
    target: LocatorSchema,
    expected: z.int().min(0).max(100),
  }),
  z.strictObject({ matcher: z.literal('toBeVisible'), target: LocatorSchema }),
  z.strictObject({ matcher: z.literal('toBeHidden'), target: LocatorSchema }),
  z.strictObject({ matcher: z.literal('toBeEnabled'), target: LocatorSchema }),
  z.strictObject({ matcher: z.literal('toBeDisabled'), target: LocatorSchema }),
]);
export type Assertion = z.infer<typeof AssertionSchema>;

/**
 * Matchers for which "the element is not on the page" is a meaningful answer.
 * For every other matcher the element must exist first: a missing element is
 * a broken test, not a reproduced bug.
 */
export const MATCHERS_ALLOWING_ABSENCE: readonly Assertion['matcher'][] = ['toHaveCount', 'toBeHidden'];

// ---------------------------------------------------------------------------
// The whole test
// ---------------------------------------------------------------------------

export const TestSpecSchema = z.strictObject({
  /** One line saying what the test checks. Shown as the test's name. */
  title: z.string().min(1).max(120),
  steps: z.array(TestStepSchema).min(1).max(MAX_ACTIONS),
  assertion: AssertionSchema,
});
export type TestSpec = z.infer<typeof TestSpecSchema>;

// ---------------------------------------------------------------------------
// Verification result
// ---------------------------------------------------------------------------

/**
 * What happened in one run of the generated test.
 * - pass: the test passed
 * - assertion_fail: it failed on the one labelled assertion
 * - setup_fail: it failed anywhere else (missing element, timeout, bad step)
 * - crash: the test runner itself broke
 */
export const TEST_OUTCOMES = ['pass', 'assertion_fail', 'setup_fail', 'crash'] as const;
export const TestOutcomeSchema = z.enum(TEST_OUTCOMES);
export type TestOutcome = z.infer<typeof TestOutcomeSchema>;

// ---------------------------------------------------------------------------
// Plain-English descriptions, for step titles and the timeline
// ---------------------------------------------------------------------------

const quote = (text: string): string => JSON.stringify(text);

export function describeLocator(locator: Locator): string {
  switch (locator.by) {
    case 'testId':
      return `[${locator.value}]`;
    case 'role':
      return `${locator.role} ${quote(locator.name)}`;
    case 'label':
      return `field ${quote(locator.text)}`;
  }
}

export function describeStep(step: TestStep): string {
  switch (step.type) {
    case 'goto':
      return `open ${step.path}`;
    case 'click':
      return `click ${describeLocator(step.target)}`;
    case 'fill':
      return `type ${quote(step.text)} into ${describeLocator(step.target)}`;
    case 'select':
      return `choose ${quote(step.value)} in ${describeLocator(step.target)}`;
    case 'press':
      return `press ${step.key}`;
  }
}

export function describeAssertion(assertion: Assertion): string {
  const target = describeLocator(assertion.target);
  switch (assertion.matcher) {
    case 'toHaveText':
      return `${target} shows exactly ${quote(assertion.expected)}`;
    case 'toContainText':
      return `${target} contains ${quote(assertion.expected)}`;
    case 'toHaveValue':
      return `${target} has the value ${quote(assertion.expected)}`;
    case 'toHaveCount':
      return `there are ${String(assertion.expected)} of ${target}`;
    case 'toBeVisible':
      return `${target} is visible`;
    case 'toBeHidden':
      return `${target} is hidden`;
    case 'toBeEnabled':
      return `${target} is enabled`;
    case 'toBeDisabled':
      return `${target} is disabled`;
  }
}
