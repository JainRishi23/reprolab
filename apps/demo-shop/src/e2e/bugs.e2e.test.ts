import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { BUG_FLAGS, type BugFlag } from '../server/flags.js';
import { startShop, type RunningShop } from '../server/shop.js';

/**
 * Proves every planted bug through the real pages, in a real browser, with
 * its flag ON and OFF.
 *
 * This is what the agent will have to do in Stage 4, written by hand: act
 * out the bug report as a visitor and look at what the page shows. Elements
 * are found the way a person or a screen reader finds them, by role and
 * visible name. So these tests also prove the pages are accessible enough
 * for the agent to use.
 */

let browser: Browser;
const open: { shop: RunningShop; context: BrowserContext }[] = [];

beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(async () => {
  await browser.close();
});
afterEach(async () => {
  for (const { shop, context } of open.splice(0)) {
    await context.close();
    await shop.stop();
  }
});

/** A fresh shop with these flags, and a fresh browser profile looking at it. */
async function visit(flags: readonly BugFlag[], path = '/'): Promise<Page> {
  const shop = await startShop({ mongoUri: inject('shopMongoUri'), flags: new Set(flags) });
  const context = await browser.newContext({ baseURL: shop.origin });
  open.push({ shop, context });
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

// -- Small steps a visitor takes ---------------------------------------------

const cartCount = (page: Page) => page.getByRole('status', { name: 'Items in cart' });

async function addToCart(page: Page, productName: string): Promise<void> {
  const before = Number(await cartCount(page).innerText());
  await page.getByRole('button', { name: `Add ${productName} to cart` }).click();
  await expect.poll(() => cartCount(page).innerText()).toBe(String(before + 1));
}

async function goToCart(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Cart', exact: true }).click();
  await page.getByRole('heading', { name: 'Your cart', level: 1 }).waitFor();
}

const text = (page: Page, testId: string): Promise<string> => page.getByTestId(testId).innerText();

// -- One flow per report -----------------------------------------------------

interface Flow {
  report: string;
  flag: BugFlag | null;
  run: (page: Page) => Promise<unknown>;
  correct: unknown;
  buggy?: unknown;
}

const flows: Flow[] = [
  {
    report: 'Checkout total is wrong after I remove a coupon',
    flag: 'coupon-not-restored',
    run: async (page) => {
      await addToCart(page, 'Blue Mug'); // $12.00
      await addToCart(page, 'Travel Mug'); // $18.00
      await goToCart(page);

      await page.getByLabel('Coupon code').fill('SAVE10');
      await page.getByRole('button', { name: 'Apply coupon' }).click();
      await page.getByText('Coupon SAVE10 applied: 10% off.').waitFor();
      const totalWithCoupon = await text(page, 'summary-total');

      await page.getByRole('button', { name: 'Remove coupon' }).click();
      // The coupon form coming back is the sign that the removal has finished.
      await page.getByRole('button', { name: 'Apply coupon' }).waitFor();
      const cartTotal = await text(page, 'summary-total');
      const discountLineShown = (await page.getByTestId('summary-discount').count()) > 0;

      await page.getByRole('link', { name: 'Go to checkout' }).click();
      await page.getByRole('heading', { name: 'Checkout', level: 1 }).waitFor();
      return {
        totalWithCoupon,
        discountLineShown,
        cartTotal,
        checkoutTotal: await text(page, 'summary-total'),
      };
    },
    correct: {
      totalWithCoupon: '$32.00',
      discountLineShown: false,
      cartTotal: '$35.00',
      checkoutTotal: '$35.00',
    },
    buggy: {
      totalWithCoupon: '$32.00',
      discountLineShown: false,
      cartTotal: '$32.00',
      checkoutTotal: '$32.00',
    },
  },
  {
    report: 'Changing the quantity does not update the subtotal',
    flag: 'quantity-subtotal-stale',
    run: async (page) => {
      await addToCart(page, 'Blue Mug'); // $12.00
      await goToCart(page);
      await page.getByRole('combobox', { name: 'Quantity for Blue Mug' }).selectOption('3');
      // The line total changes in a healthy and in a buggy shop. It is the
      // sign that the page has finished updating.
      await expect.poll(() => text(page, 'line-total-blue-mug')).toBe('$36.00');
      return {
        quantity: await page.getByRole('combobox', { name: 'Quantity for Blue Mug' }).inputValue(),
        subtotal: await text(page, 'summary-subtotal'),
      };
    },
    correct: { quantity: '3', subtotal: '$36.00' },
    buggy: { quantity: '3', subtotal: '$12.00' },
  },
  {
    report: 'Search finds nothing when the text has a space at the end',
    flag: 'search-trailing-space',
    run: async (page) => {
      await page.getByLabel('Search products').fill('mug ');
      await page.getByRole('button', { name: 'Search' }).click();
      await expect.poll(() => text(page, 'result-count')).toContain('for "mug "');
      return {
        message: await text(page, 'result-count'),
        products: await page.getByTestId('product-card').getByRole('heading').allInnerTexts(),
      };
    },
    correct: { message: '2 products found for "mug ".', products: ['Blue Mug', 'Travel Mug'] },
    buggy: { message: 'No products found for "mug ".', products: [] },
  },
  {
    report: 'An out-of-stock item can still be added to the cart',
    flag: 'out-of-stock-addable',
    run: async (page) => {
      const card = page.getByTestId('product-card').filter({ hasText: 'Desk Lamp' });
      const button = page.getByRole('button', { name: 'Add Desk Lamp to cart' });
      const buttonEnabled = await button.isEnabled();
      if (buttonEnabled) {
        await button.click();
        await expect.poll(() => cartCount(page).innerText()).toBe('1');
      }
      return {
        label: await card.getByText('Out of stock').innerText(),
        buttonEnabled,
        itemsInCart: await cartCount(page).innerText(),
      };
    },
    correct: { label: 'Out of stock', buttonEnabled: false, itemsInCart: '0' },
    buggy: { label: 'Out of stock', buttonEnabled: true, itemsInCart: '1' },
  },
  {
    report: 'My cart is empty after I refresh the page',
    flag: 'cart-lost-on-refresh',
    run: async (page) => {
      await addToCart(page, 'Blue Mug');
      const before = await cartCount(page).innerText();
      await page.reload();
      // The heading appears only once the cart has been loaded again.
      await page.getByRole('heading', { name: 'Products', level: 1 }).waitFor();
      return { before, afterRefresh: await cartCount(page).innerText() };
    },
    correct: { before: '1', afterRefresh: '1' },
    buggy: { before: '1', afterRefresh: '0' },
  },
  {
    report: 'FALSE REPORT: I was charged for shipping on an order of $50',
    flag: null,
    run: async (page) => {
      await addToCart(page, 'Wireless Mouse'); // $25.00
      await addToCart(page, 'Wireless Mouse'); // $50.00
      await goToCart(page);
      return {
        subtotal: await text(page, 'summary-subtotal'),
        shipping: await text(page, 'summary-shipping'),
        total: await text(page, 'summary-total'),
      };
    },
    correct: { subtotal: '$50.00', shipping: 'Free', total: '$50.00' },
  },
];

describe.each(flows)('$report', (flow) => {
  it('bug OFF: the shop behaves correctly', async () => {
    expect(await flow.run(await visit([]))).toEqual(flow.correct);
  });

  if (flow.flag !== null) {
    const flag = flow.flag;
    it(`bug ON (${flag}): the page shows the wrong result`, async () => {
      expect(await flow.run(await visit([flag]))).toEqual(flow.buggy);
    });
  } else {
    // The false report must look correct whichever planted bug happens to be on.
    it.each(BUG_FLAGS)('still behaves correctly with %s on', async (flag) => {
      expect(await flow.run(await visit([flag]))).toEqual(flow.correct);
    });
  }
});

describe('the list of browser flows', () => {
  it('covers every planted bug exactly once, plus one false report', () => {
    const covered = flows.flatMap((flow) => (flow.flag === null ? [] : [flow.flag])).sort();
    expect(covered).toEqual([...BUG_FLAGS].sort());
    expect(flows.filter((flow) => flow.flag === null)).toHaveLength(1);
  });
});
