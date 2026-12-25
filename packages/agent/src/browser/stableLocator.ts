import type { Page } from 'playwright';
import { LOCATOR_ROLES, type Locator, type LocatorRole } from '@reprolab/shared';
import type { RefInfo } from './snapshot.js';

/**
 * Swaps a short-lived element id for a locator that stays valid.
 *
 * While exploring, the model points at elements by ids like "e24". Those ids
 * are gone on the next page load, so a test cannot use them. Before a step
 * is saved, the id is replaced by one of:
 *   1. the element's role and exact name, when that finds exactly one element
 *   2. its data-testid, when that finds exactly one element
 * If neither works, the element cannot be used in a test, and the model is
 * told to pick another.
 */

const TEST_ID = /^[A-Za-z0-9_-]{1,80}$/;

function isLocatorRole(role: string): role is LocatorRole {
  return (LOCATOR_ROLES as readonly string[]).includes(role);
}

/**
 * Roles whose name IS their content: a table cell showing "$12.00" is named
 * "$12.00". Finding such an element by name and then checking its text would
 * be circular: once the text changes, the element is no longer found. So for
 * a text check these roles are only usable through a test id.
 */
const NAMED_BY_CONTENT: readonly string[] = [
  'cell',
  'columnheader',
  'heading',
  'listitem',
  'option',
  'row',
  'rowheader',
];

export interface StableLocatorOptions {
  /**
   * What the locator is for:
   * - 'action' (default): something to click, fill or select
   * - 'text': the target of a check on text or value
   * - 'state': the target of a visible, hidden, enabled or disabled check
   * - 'count': a count ("there are 2 product cards"), where a locator that
   *   matches many elements is exactly what is wanted
   */
  purpose?: 'action' | 'text' | 'state' | 'count';
}

export async function stableLocatorFor(
  page: Page,
  ref: string,
  info: RefInfo,
  options: StableLocatorOptions = {},
): Promise<Locator | null> {
  const purpose = options.purpose ?? 'action';

  const byTestId = async (): Promise<Locator | null> => {
    const testId = await page
      .getByRef(ref)
      .getAttribute('data-testid', { timeout: 2000 })
      .catch(() => null);
    if (testId === null || !TEST_ID.test(testId)) return null;
    const count = await page.getByTestId(testId).count();
    return count === 1 || (purpose === 'count' && count > 1) ? { by: 'testId', value: testId } : null;
  };

  const byRole = async (): Promise<Locator | null> => {
    const { role, name } = info;
    if (!isLocatorRole(role) || name === null || name === '' || name.length > 120) return null;
    if (purpose === 'text' && NAMED_BY_CONTENT.includes(role)) return null;
    const count = await page.getByRole(role, { name, exact: true }).count();
    return count === 1 ? { by: 'role', role, name } : null;
  };

  switch (purpose) {
    case 'count':
      // Only a shared test id can name "all the product cards".
      return byTestId();
    case 'text':
      // A test id does not depend on what the element currently shows.
      return (await byTestId()) ?? (await byRole());
    default:
      // Role and name read best in the final test.
      return (await byRole()) ?? (await byTestId());
  }
}
