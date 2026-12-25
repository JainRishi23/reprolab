import type { Page } from 'playwright';
import { describeLocator, type Locator, type TestStep } from '@reprolab/shared';
import type { AgentAction } from '../graph/schemas.js';
import type { PageSnapshot } from './snapshot.js';
import { stableLocatorFor } from './stableLocator.js';

/**
 * Carries out one action in the browser.
 *
 * An action that works is returned as a step in its stable form, ready to go
 * into a test. An action that fails changes nothing and is reported back to
 * the model in plain words, so it can try something else.
 */

export interface ExecuteContext {
  page: Page;
  /** The shop's address. The only site this browser can reach. */
  origin: string;
  /** The snapshot the model was looking at when it chose the action. */
  snapshot: PageSnapshot;
  /** Waits for the page to finish reacting. */
  settle: () => Promise<void>;
}

export type BrowserAction = Exclude<AgentAction, { type: 'finish' } | { type: 'give_up' }>;

export type ExecuteResult =
  | { ok: true; observation: string; step: TestStep }
  | { ok: false; observation: string };

const ACTION_TIMEOUT_MS = 5000;

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : 'unknown error';
  return (message.split('\n')[0] ?? '').slice(0, 160);
}

export function toPlaywright(page: Page, locator: Locator) {
  switch (locator.by) {
    case 'testId':
      return page.getByTestId(locator.value);
    case 'role':
      return page.getByRole(locator.role, { name: locator.name, exact: true });
    case 'label':
      return page.getByLabel(locator.text, { exact: true });
  }
}

export async function executeAction(ctx: ExecuteContext, action: BrowserAction): Promise<ExecuteResult> {
  const { page, origin, snapshot, settle } = ctx;

  if (action.type === 'goto') {
    try {
      // The path was checked by the schema: it starts with one slash, so
      // this can only ever be an address inside the shop.
      await page.goto(origin + action.path, { timeout: 10_000 });
      await settle();
    } catch (error) {
      return { ok: false, observation: `Opening ${action.path} failed: ${firstLine(error)}` };
    }
    return {
      ok: true,
      observation: `Opened ${action.path}.`,
      step: { type: 'goto', path: action.path },
    };
  }

  if (action.type === 'press') {
    try {
      await page.keyboard.press(action.key);
      await settle();
    } catch (error) {
      return { ok: false, observation: `Pressing ${action.key} failed: ${firstLine(error)}` };
    }
    return {
      ok: true,
      observation: `Pressed ${action.key}.`,
      step: { type: 'press', key: action.key },
    };
  }

  // click, fill and select all act on one element.
  const info = snapshot.refs.get(action.ref);
  if (!info) {
    return {
      ok: false,
      observation: `There is no element "${action.ref}" in the current snapshot. Use an id that appears in it.`,
    };
  }
  // Work out the stable locator first. After the action the element may be gone.
  const target = await stableLocatorFor(page, action.ref, info);
  if (!target) {
    return {
      ok: false,
      observation: `Element ${action.ref} (${info.role}) has no unique name, so it cannot be used in a test. Choose a named button, link or field instead.`,
    };
  }
  const name = describeLocator(target);
  const element = page.getByRef(action.ref);

  if (info.disabled || (await element.isDisabled({ timeout: 1000 }).catch(() => false))) {
    return { ok: false, observation: `The ${name} is disabled, so it cannot be used.` };
  }

  try {
    if (action.type === 'click') {
      await element.click({ timeout: ACTION_TIMEOUT_MS });
      await settle();
      return { ok: true, observation: `Clicked ${name}.`, step: { type: 'click', target } };
    }
    if (action.type === 'fill') {
      await element.fill(action.text, { timeout: ACTION_TIMEOUT_MS });
      await settle();
      return {
        ok: true,
        observation: `Typed ${JSON.stringify(action.text)} into ${name}.`,
        step: { type: 'fill', target, text: action.text },
      };
    }
    await element.selectOption(action.value, { timeout: ACTION_TIMEOUT_MS });
    await settle();
    return {
      ok: true,
      observation: `Chose ${JSON.stringify(action.value)} in ${name}.`,
      step: { type: 'select', target, value: action.value },
    };
  } catch (error) {
    return { ok: false, observation: `The ${action.type} on ${name} failed: ${firstLine(error)}` };
  }
}
