import {
  MATCHERS_ALLOWING_ABSENCE,
  TestSpecSchema,
  type Assertion,
  type Locator,
  type TestSpec,
  type TestStep,
} from '@reprolab/shared';

/**
 * Turns a test spec (data) into a Playwright test file (text).
 *
 * This is the only place where test code is written, and it is a fixed
 * template. The LLM never writes code. Its output can only fill three kinds
 * of holes:
 *   - which of the listed steps and matchers to use (closed lists)
 *   - text values, which always go through `lit()` below
 *   - numbers, which the schema has already checked
 *
 * `lit()` is JSON.stringify. It wraps a value in quotes and escapes every
 * quote, backslash and line break inside it. So a value can never end its
 * string and continue as code, whatever characters it contains.
 */

/** Step titles in the generated test. The verifier looks for these. */
export const STEP_TITLE = {
  setup: 'SETUP',
  target: 'TARGET',
  assertion: 'ASSERTION',
} as const;

function lit(value: string | number): string {
  return JSON.stringify(value);
}

function renderLocator(locator: Locator): string {
  switch (locator.by) {
    case 'testId':
      return `page.getByTestId(${lit(locator.value)})`;
    case 'role':
      return `page.getByRole(${lit(locator.role)}, { name: ${lit(locator.name)}, exact: true })`;
    case 'label':
      return `page.getByLabel(${lit(locator.text)}, { exact: true })`;
  }
}

function renderStep(step: TestStep): string {
  switch (step.type) {
    case 'goto':
      return `await page.goto(${lit(step.path)});`;
    case 'click':
      return `await ${renderLocator(step.target)}.click();`;
    case 'fill':
      return `await ${renderLocator(step.target)}.fill(${lit(step.text)});`;
    case 'select':
      return `await ${renderLocator(step.target)}.selectOption(${lit(step.value)});`;
    case 'press':
      return `await page.keyboard.press(${lit(step.key)});`;
  }
}

function renderAssertion(assertion: Assertion): string {
  const target = renderLocator(assertion.target);
  switch (assertion.matcher) {
    case 'toHaveText':
    case 'toContainText':
    case 'toHaveValue':
    case 'toHaveCount':
      return `await expect(${target}).${assertion.matcher}(${lit(assertion.expected)});`;
    case 'toBeVisible':
    case 'toBeHidden':
    case 'toBeEnabled':
    case 'toBeDisabled':
      return `await expect(${target}).${assertion.matcher}();`;
  }
}

/** One short line describing a step, for the step's title in the report. */
function describeStep(step: TestStep): string {
  switch (step.type) {
    case 'goto':
      return `open ${step.path}`;
    case 'click':
      return `click ${describeLocator(step.target)}`;
    case 'fill':
      return `type ${lit(step.text)} into ${describeLocator(step.target)}`;
    case 'select':
      return `choose ${lit(step.value)} in ${describeLocator(step.target)}`;
    case 'press':
      return `press ${step.key}`;
  }
}

function describeLocator(locator: Locator): string {
  switch (locator.by) {
    case 'testId':
      return `[${locator.value}]`;
    case 'role':
      return `${locator.role} ${lit(locator.name)}`;
    case 'label':
      return `field ${lit(locator.text)}`;
  }
}

// Fixed helper text. It is the same in every generated test.
const SETTLE_HELPER = `/**
 * Waits until the page has had no network request in flight for a moment.
 * A person waits to see the result of a click before the next one. This does
 * the same, so a step never runs ahead of the one before it.
 */
function trackRequests(page: Page): () => Promise<void> {
  let inFlight = 0;
  const done = (): void => {
    inFlight = Math.max(0, inFlight - 1);
  };
  page.on('request', () => {
    inFlight += 1;
  });
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return async () => {
    const deadline = Date.now() + 5000;
    let quietSince = Date.now();
    while (Date.now() < deadline) {
      if (inFlight > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= 150) return;
      await page.waitForTimeout(25);
    }
  };
}`;

/** The complete text of a Playwright test file for this spec. */
export function renderTest(input: TestSpec): string {
  // Check again here. This function must be safe even if a caller forgot to.
  const spec = TestSpecSchema.parse(input);

  const setup = spec.steps
    .map((step, index) => {
      const title = `${STEP_TITLE.setup} ${String(index + 1)}: ${describeStep(step)}`;
      return [
        `  await test.step(${lit(title)}, async () => {`,
        `    ${renderStep(step)}`,
        `    await settle();`,
        `  });`,
      ].join('\n');
    })
    .join('\n');

  const needsTarget = !MATCHERS_ALLOWING_ABSENCE.includes(spec.assertion.matcher);
  const target = needsTarget
    ? [
        ``,
        `  // The element must exist before it is judged. A missing element means the`,
        `  // test is broken. It does not mean the bug was reproduced.`,
        `  await test.step(${lit(STEP_TITLE.target)}, async () => {`,
        `    await expect(${renderLocator(spec.assertion.target)}).toHaveCount(1);`,
        `  });`,
      ].join('\n')
    : '';

  return `import { expect, test, type Page } from '@playwright/test';

// Generated by ReproLab from a structured test spec. Not written by hand and
// not written by an AI: a fixed template filled in the values below.

${SETTLE_HELPER}

test(${lit(spec.title)}, async ({ page }) => {
  const settle = trackRequests(page);

${setup}
${target}

  // The one assertion. It says what a healthy app shows, so it fails while
  // the bug is present.
  await test.step(${lit(STEP_TITLE.assertion)}, async () => {
    ${renderAssertion(spec.assertion)}
  });
});
`;
}

export interface PlaywrightConfigInput {
  /** The shop's address, e.g. "http://127.0.0.1:41233". */
  baseURL: string;
  /** Absolute path for the JSON report. */
  reportFile: string;
  /** Launch options that lock the browser to the shop. */
  launchOptions: object;
}

/** The fixed Playwright config used to run a generated test. */
export function renderPlaywrightConfig(input: PlaywrightConfigInput): string {
  return `import { defineConfig } from '@playwright/test';

// Generated by ReproLab. Fixed settings for running one generated test.
export default defineConfig({
  testDir: '.',
  testMatch: 'repro.spec.ts',
  // No retries: a test that only passes on a second try is flaky, and the
  // verifier has to see that.
  retries: 0,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [['json', { outputFile: ${lit(input.reportFile)} }]],
  outputDir: 'output',
  use: {
    baseURL: ${lit(input.baseURL)},
    actionTimeout: 5_000,
    navigationTimeout: 10_000,
    launchOptions: ${JSON.stringify(input.launchOptions)},
  },
});
`;
}
