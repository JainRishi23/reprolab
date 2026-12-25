import { describe, expect, it } from 'vitest';
import { AssertionSchema, LocatorSchema, TestSpecSchema, TestStepSchema } from './testSpec.js';

const total = { by: 'testId', value: 'summary-total' } as const;
const validSpec = {
  title: 'Removing a coupon restores the total',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'click', target: { by: 'role', role: 'button', name: 'Add Blue Mug to cart' } },
    { type: 'fill', target: { by: 'label', text: 'Coupon code' }, text: 'SAVE10' },
    { type: 'select', target: { by: 'role', role: 'combobox', name: 'Quantity' }, value: '3' },
    { type: 'press', key: 'Enter' },
  ],
  assertion: { matcher: 'toHaveText', target: total, expected: '$35.00' },
};

describe('TestSpecSchema', () => {
  it('accepts a spec that uses every step type', () => {
    expect(TestSpecSchema.safeParse(validSpec).success).toBe(true);
  });

  it('rejects more than 20 steps', () => {
    const steps = Array.from({ length: 21 }, () => ({ type: 'goto', path: '/' }));
    expect(TestSpecSchema.safeParse({ ...validSpec, steps }).success).toBe(false);
  });

  it('rejects a spec with no steps or no assertion', () => {
    expect(TestSpecSchema.safeParse({ ...validSpec, steps: [] }).success).toBe(false);
    const { assertion: _assertion, ...withoutAssertion } = validSpec;
    expect(TestSpecSchema.safeParse(withoutAssertion).success).toBe(false);
  });

  it('rejects any extra field, such as raw code', () => {
    expect(TestSpecSchema.safeParse({ ...validSpec, code: 'process.exit(1)' }).success).toBe(false);
  });
});

describe('TestStepSchema: the closed menu of steps', () => {
  it.each([
    ['a step type that is not on the menu', { type: 'evaluate', script: 'alert(1)' }],
    ['goto with a full URL', { type: 'goto', path: 'https://evil.example/' }],
    ['goto with a protocol-relative URL', { type: 'goto', path: '//evil.example/' }],
    ['a key that is not on the list', { type: 'press', key: 'Control+Shift+I' }],
    ['a click with no target', { type: 'click' }],
    ['a click with an extra field', { type: 'click', target: total, force: true }],
    ['a fill with text that is too long', { type: 'fill', target: total, text: 'x'.repeat(201) }],
  ])('rejects %s', (_name, step) => {
    expect(TestStepSchema.safeParse(step).success).toBe(false);
  });
});

describe('LocatorSchema', () => {
  it.each([
    { by: 'testId', value: 'summary-total' },
    { by: 'role', role: 'button', name: 'Apply coupon' },
    { by: 'label', text: 'Coupon code' },
  ])('accepts %j', (locator) => {
    expect(LocatorSchema.safeParse(locator).success).toBe(true);
  });

  it.each([
    ['a CSS selector', { by: 'css', value: 'div > span' }],
    ['an XPath', { by: 'xpath', value: '//div' }],
    ['a role that is not on the list', { by: 'role', role: 'generic', name: 'x' }],
    ['a test id with selector characters', { by: 'testId', value: 'a"] , body' }],
    ['a role with no name', { by: 'role', role: 'button' }],
    ['an empty label', { by: 'label', text: '' }],
  ])('rejects %s', (_name, locator) => {
    expect(LocatorSchema.safeParse(locator).success).toBe(false);
  });
});

describe('AssertionSchema', () => {
  it.each([
    { matcher: 'toHaveText', target: total, expected: '$35.00' },
    { matcher: 'toContainText', target: total, expected: '35' },
    { matcher: 'toHaveValue', target: total, expected: '3' },
    { matcher: 'toHaveCount', target: total, expected: 2 },
    { matcher: 'toBeVisible', target: total },
    { matcher: 'toBeHidden', target: total },
    { matcher: 'toBeEnabled', target: total },
    { matcher: 'toBeDisabled', target: total },
  ])('accepts $matcher', (assertion) => {
    expect(AssertionSchema.safeParse(assertion).success).toBe(true);
  });

  it.each([
    ['a matcher that is not on the list', { matcher: 'toPass', target: total }],
    ['toHaveText without an expected value', { matcher: 'toHaveText', target: total }],
    ['toHaveCount with text', { matcher: 'toHaveCount', target: total, expected: 'two' }],
    ['toHaveCount with a negative number', { matcher: 'toHaveCount', target: total, expected: -1 }],
    ['toBeVisible with an extra value', { matcher: 'toBeVisible', target: total, expected: 'x' }],
  ])('rejects %s', (_name, assertion) => {
    expect(AssertionSchema.safeParse(assertion).success).toBe(false);
  });
});
