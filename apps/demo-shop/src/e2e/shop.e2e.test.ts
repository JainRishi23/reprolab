import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { startShop, type RunningShop } from '../server/shop.js';

// The healthy shop, used the way a visitor uses it.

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

async function visit(path = '/'): Promise<Page> {
  const shop = await startShop({ mongoUri: inject('shopMongoUri') });
  const context = await browser.newContext({ baseURL: shop.origin });
  open.push({ shop, context });
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

const cartCount = (page: Page) => page.getByRole('status', { name: 'Items in cart' });

describe('the healthy shop', () => {
  it('lets a visitor buy something from start to finish', async () => {
    const page = await visit();
    await page.getByRole('button', { name: 'Add Blue Mug to cart' }).click();
    await page.getByText('Added Blue Mug to your cart.').waitFor();
    await page.getByRole('button', { name: 'Add Travel Mug to cart' }).click();
    await expect.poll(() => cartCount(page).innerText()).toBe('2');

    await page.getByRole('link', { name: 'Cart', exact: true }).click();
    await page.getByRole('link', { name: 'Go to checkout' }).click();
    await page.getByRole('button', { name: 'Place order' }).click();

    await page.getByRole('heading', { name: 'Order placed', level: 1 }).waitFor();
    expect(await page.getByTestId('order-total').innerText()).toBe('$35.00');
    expect(await page.getByTestId('order-items').innerText()).toBe('2');
    await expect.poll(() => cartCount(page).innerText()).toBe('0');
  });

  it('removes an item from the cart and shows the empty state', async () => {
    const page = await visit();
    await page.getByRole('button', { name: 'Add Notebook to cart' }).click();
    await expect.poll(() => cartCount(page).innerText()).toBe('1');
    await page.getByRole('link', { name: 'Cart', exact: true }).click();
    await page.getByRole('button', { name: 'Remove Notebook from cart' }).click();
    await page.getByText('Your cart is empty.').waitFor();
    expect(await cartCount(page).innerText()).toBe('0');
  });

  it('tells the visitor when a coupon code is not valid', async () => {
    const page = await visit();
    await page.getByRole('button', { name: 'Add Notebook to cart' }).click();
    await page.getByRole('link', { name: 'Cart', exact: true }).click();
    await page.getByLabel('Coupon code').fill('FREE100');
    await page.getByRole('button', { name: 'Apply coupon' }).click();
    await page.getByRole('alert').filter({ hasText: 'That coupon code is not valid.' }).waitFor();
    expect(await page.getByTestId('summary-total').innerText()).toBe('$11.50');
  });

  it('keeps the search in the address, so a search can be opened directly', async () => {
    const page = await visit('/?q=note');
    await page.getByTestId('result-count').waitFor();
    expect(await page.getByTestId('result-count').innerText()).toBe('1 product found for "note".');
    expect(await page.getByLabel('Search products').inputValue()).toBe('note');
  });

  it.each(['/cart', '/checkout'])('opens %s directly', async (path) => {
    const page = await visit(path);
    await page.getByRole('heading', { level: 1 }).waitFor();
    expect(await page.getByRole('heading', { level: 1 }).innerText()).toMatch(/Your cart|Checkout/);
  });

  it('shows a not-found page for an unknown address', async () => {
    const page = await visit('/no-such-page');
    await page.getByRole('heading', { name: 'Page not found' }).waitFor();
  });
});

describe('what the agent will read: the accessibility tree', () => {
  it('names every control on the products page', async () => {
    const page = await visit();
    await page.getByTestId('result-count').waitFor();
    const tree = await page.locator('body').ariaSnapshot();

    expect(tree).toContain('heading "Products" [level=1]');
    expect(tree).toContain('textbox "Search products"');
    expect(tree).toContain('button "Search"');
    expect(tree).toContain('link "Cart"');
    expect(tree).toContain('status "Items in cart"');
    expect(tree).toContain('button "Add Blue Mug to cart"');
    // The sold-out product's button is there and marked as disabled.
    expect(tree).toContain('button "Add Desk Lamp to cart" [disabled]');
  });

  it('names every control on the cart page', async () => {
    const page = await visit();
    await page.getByRole('button', { name: 'Add Blue Mug to cart' }).click();
    await expect.poll(() => cartCount(page).innerText()).toBe('1');
    await page.getByRole('link', { name: 'Cart', exact: true }).click();
    await page.getByRole('heading', { name: 'Your cart' }).waitFor();
    const tree = await page.locator('body').ariaSnapshot();

    expect(tree).toContain('combobox "Quantity for Blue Mug"');
    expect(tree).toContain('button "Remove Blue Mug from cart"');
    expect(tree).toContain('textbox "Coupon code"');
    expect(tree).toContain('button "Apply coupon"');
    expect(tree).toContain('link "Go to checkout"');
    // The money lines are readable as label and value.
    expect(tree).toMatch(/term: Subtotal\s+- definition: \$12\.00/);
    expect(tree).toMatch(/term: Total\s+- definition: \$17\.00/);
  });

  it('stays small, because every extra line costs LLM tokens', async () => {
    const page = await visit();
    await page.getByTestId('result-count').waitFor();
    const tree = await page.locator('body').ariaSnapshot();
    // About 4 characters per token: under 4,000 characters is under 1,000 tokens.
    expect(tree.length).toBeLessThan(4000);
  });
});
