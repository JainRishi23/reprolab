import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { TestSpec } from '@reprolab/shared';
import { couponSpec, searchSpec, stockSpec } from '../test/handwrittenSpecs.js';
import { classifyReport } from '../verifier/runTest.js';
import { renderPlaywrightConfig, renderTest } from './template.js';

describe('renderTest', () => {
  it('writes one Playwright call per step, in order', () => {
    const code = renderTest(couponSpec);
    const calls = [
      'await page.goto("/");',
      'await page.getByRole("button", { name: "Add Blue Mug to cart", exact: true }).click();',
      'await page.getByRole("button", { name: "Add Travel Mug to cart", exact: true }).click();',
      'await page.getByRole("link", { name: "Cart", exact: true }).click();',
      'await page.getByLabel("Coupon code", { exact: true }).fill("SAVE10");',
      'await page.getByRole("button", { name: "Apply coupon", exact: true }).click();',
      'await page.getByRole("button", { name: "Remove coupon", exact: true }).click();',
      'await expect(page.getByTestId("summary-total")).toHaveCount(1);',
      'await expect(page.getByTestId("summary-total")).toHaveText("$35.00");',
    ];
    let position = -1;
    for (const call of calls) {
      const found = code.indexOf(call, position + 1);
      expect(found, call).toBeGreaterThan(position);
      position = found;
    }
  });

  it('labels the steps so the verifier can tell setup from the assertion', () => {
    const code = renderTest(couponSpec);
    expect(code.match(/test\.step\("SETUP \d+:/g)).toHaveLength(7);
    expect(code.match(/test\.step\("TARGET"/g)).toHaveLength(1);
    expect(code.match(/test\.step\("ASSERTION"/g)).toHaveLength(1);
  });

  it('renders select, press and the matchers that take no value', () => {
    const spec: TestSpec = {
      title: 'Every step type',
      steps: [
        { type: 'goto', path: '/cart' },
        { type: 'select', target: { by: 'role', role: 'combobox', name: 'Quantity' }, value: '3' },
        { type: 'press', key: 'Enter' },
      ],
      assertion: { matcher: 'toBeDisabled', target: { by: 'testId', value: 'pay' } },
    };
    const code = renderTest(spec);
    expect(code).toContain(
      'await page.getByRole("combobox", { name: "Quantity", exact: true }).selectOption("3");',
    );
    expect(code).toContain('await page.keyboard.press("Enter");');
    expect(code).toContain('await expect(page.getByTestId("pay")).toBeDisabled();');
  });

  it('skips the "element must exist" check for matchers where absence is the point', () => {
    const count: TestSpec = {
      ...searchSpec,
      assertion: { matcher: 'toHaveCount', target: { by: 'testId', value: 'card' }, expected: 0 },
    };
    expect(renderTest(count)).not.toContain('test.step("TARGET"');
    expect(renderTest(count)).toContain('.toHaveCount(0);');

    const hidden: TestSpec = {
      ...searchSpec,
      assertion: { matcher: 'toBeHidden', target: { by: 'testId', value: 'card' } },
    };
    expect(renderTest(hidden)).not.toContain('test.step("TARGET"');
    // Every other matcher keeps the check.
    expect(renderTest(stockSpec)).toContain('test.step("TARGET"');
  });

  it('gives the same text for the same spec', () => {
    expect(renderTest(couponSpec)).toBe(renderTest(couponSpec));
  });

  it('refuses a spec that breaks the schema, even if a caller skipped the check', () => {
    const bad = { ...couponSpec, steps: [{ type: 'evaluate', script: 'process.exit(1)' }] };
    expect(() => renderTest(bad as never)).toThrow();
    const badUrl = { ...couponSpec, steps: [{ type: 'goto', path: 'https://evil.example' }] };
    expect(() => renderTest(badUrl as never)).toThrow();
  });
});

describe('renderTest: text from the LLM can never become code', () => {
  // Every string here tries to end its quotes and continue as JavaScript.
  const attacks = [
    '"); process.exit(1); //',
    "'); process.exit(1); //",
    '`); process.exit(1); //',
    '${process.exit(1)}',
    '\\"); process.exit(1); //',
    'line one\n}); process.exit(1); test("x", async () => {',
    '*/ process.exit(1); /*',
    '</script><script>alert(1)</script>',
    '\u2028process.exit(1)\u2029',
  ];

  it.each(attacks)('keeps %j inside a string', (attack) => {
    const spec: TestSpec = {
      title: attack,
      steps: [
        { type: 'goto', path: '/' },
        { type: 'fill', target: { by: 'label', text: attack }, text: attack },
        { type: 'click', target: { by: 'role', role: 'button', name: attack } },
        { type: 'select', target: { by: 'label', text: 'Quantity' }, value: attack },
      ],
      assertion: {
        matcher: 'toHaveText',
        target: { by: 'role', role: 'status', name: attack },
        expected: attack,
      },
    };
    const code = renderTest(spec);

    // Proof 1: the file is still valid code. The TypeScript parser finds no
    // syntax error, so no quote was left open or closed early.
    const parsed = ts.transpileModule(code, { reportDiagnostics: true });
    expect(parsed.diagnostics ?? []).toEqual([]);

    // Every place the attack was written holds that exact string.
    const literal = JSON.stringify(attack);
    expect(code.split(literal).length - 1).toBeGreaterThanOrEqual(6);

    // Proof 2: with the string literals removed, nothing of the attack is
    // left. If any part had escaped its quotes, "process.exit" would remain.
    const withoutStrings = code.replace(/"(?:[^"\\]|\\.)*"/g, '""');
    expect(withoutStrings).not.toContain('process.exit');
    expect(withoutStrings).not.toContain('alert(');

    // Proof 3: the code with strings removed is identical to that of a
    // harmless spec with the same shape. The attack changed no code at all.
    const harmless = renderTest({
      ...spec,
      title: 'x',
      steps: [
        { type: 'goto', path: '/' },
        { type: 'fill', target: { by: 'label', text: 'x' }, text: 'x' },
        { type: 'click', target: { by: 'role', role: 'button', name: 'x' } },
        { type: 'select', target: { by: 'label', text: 'Quantity' }, value: 'x' },
      ],
      assertion: {
        matcher: 'toHaveText',
        target: { by: 'role', role: 'status', name: 'x' },
        expected: 'x',
      },
    });
    expect(withoutStrings).toBe(harmless.replace(/"(?:[^"\\]|\\.)*"/g, '""'));
  });
});

describe('renderPlaywrightConfig', () => {
  const config = renderPlaywrightConfig({
    baseURL: 'http://127.0.0.1:41233',
    reportFile: 'C:\\work\\run 1\\report.json',
    launchOptions: { proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>,127.0.0.1:41233' } },
  });

  it('turns retries off, so a flaky test cannot hide', () => {
    expect(config).toContain('retries: 0');
  });

  it('points the browser at the shop and locks it there', () => {
    expect(config).toContain('baseURL: "http://127.0.0.1:41233"');
    expect(config).toContain('"bypass":"<-loopback>,127.0.0.1:41233"');
  });

  it('escapes a Windows path correctly', () => {
    expect(config).toContain('outputFile: "C:\\\\work\\\\run 1\\\\report.json"');
  });
});

describe('classifyReport: reading the test runner\u2019s report', () => {
  const report = (result: object): object => ({
    suites: [{ specs: [{ tests: [{ results: [result] }] }] }],
  });
  const step = (title: string, message?: string): object =>
    message === undefined ? { title } : { title, error: { message } };

  it('a passed test', () => {
    expect(classifyReport(report({ status: 'passed', steps: [] })).outcome).toBe('pass');
  });

  it('a failure in the ASSERTION step is an assertion failure', () => {
    const result = classifyReport(
      report({
        status: 'failed',
        steps: [
          step('SETUP 1: open /'),
          step('TARGET'),
          step('ASSERTION', 'Expected: "$35.00" Received: "$32.00"'),
        ],
      }),
    );
    expect(result.outcome).toBe('assertion_fail');
    expect(result.detail).toContain('$32.00');
  });

  it('a failure in a SETUP step is a setup failure', () => {
    const result = classifyReport(
      report({
        status: 'failed',
        steps: [step('SETUP 1: open /'), step('SETUP 2: click button "Nope"', 'Timeout 5000ms')],
      }),
    );
    expect(result.outcome).toBe('setup_fail');
    expect(result.detail).toContain('SETUP 2');
  });

  it('a missing assertion target is a setup failure, not a reproduction', () => {
    const result = classifyReport(
      report({
        status: 'failed',
        steps: [step('SETUP 1: open /'), step('TARGET', 'Expected: 1 Received: 0')],
      }),
    );
    expect(result.outcome).toBe('setup_fail');
  });

  it('a test that ran out of time is a setup failure', () => {
    expect(classifyReport(report({ status: 'timedOut', steps: [] })).outcome).toBe('setup_fail');
  });

  it('a failure outside the named steps is a setup failure', () => {
    expect(
      classifyReport(report({ status: 'failed', steps: [], error: { message: 'boom' } })).outcome,
    ).toBe('setup_fail');
  });

  it.each([
    ['not an object', 'garbage'],
    ['no tests at all', { suites: [] }],
    ['two tests', { suites: [{ specs: [{ tests: [{ results: [{ status: 'passed' }, { status: 'passed' }] }] }] }] }],
    ['an unknown status', { suites: [{ specs: [{ tests: [{ results: [{ status: 'interrupted' }] }] }] }] }],
  ])('%s is a crash', (_name, input) => {
    expect(classifyReport(input).outcome).toBe('crash');
  });

  it('finds the test inside nested suites', () => {
    const nested = { suites: [{ suites: [{ specs: [{ tests: [{ results: [{ status: 'passed' }] }] }] }] }] };
    expect(classifyReport(nested).outcome).toBe('pass');
  });

  it('strips terminal colour codes from the detail', () => {
    const result = classifyReport(
      report({ status: 'failed', steps: [step('ASSERTION', '\u001b[31mExpected\u001b[39m: 1')] }),
    );
    expect(result.detail).toBe('Expected: 1');
  });
});
