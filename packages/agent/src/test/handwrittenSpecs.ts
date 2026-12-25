import type { TestSpec } from '@reprolab/shared';

/**
 * Test specs written by hand, one per planted bug.
 *
 * They are the "known good" answers used to test the verifier. They live in a
 * test folder on purpose: the agent must never be shown them.
 */

const button = (name: string) => ({ by: 'role', role: 'button', name }) as const;
const link = (name: string) => ({ by: 'role', role: 'link', name }) as const;
const testId = (value: string) => ({ by: 'testId', value }) as const;

export const couponSpec: TestSpec = {
  title: 'Removing a coupon restores the full total',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'click', target: button('Add Blue Mug to cart') },
    { type: 'click', target: button('Add Travel Mug to cart') },
    { type: 'click', target: link('Cart') },
    { type: 'fill', target: { by: 'label', text: 'Coupon code' }, text: 'SAVE10' },
    { type: 'click', target: button('Apply coupon') },
    { type: 'click', target: button('Remove coupon') },
  ],
  // $12.00 + $18.00 + $5.00 shipping.
  assertion: { matcher: 'toHaveText', target: testId('summary-total'), expected: '$35.00' },
};

export const quantitySpec: TestSpec = {
  title: 'Changing the quantity updates the subtotal',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'click', target: button('Add Blue Mug to cart') },
    { type: 'click', target: link('Cart') },
    {
      type: 'select',
      target: { by: 'role', role: 'combobox', name: 'Quantity for Blue Mug' },
      value: '3',
    },
  ],
  assertion: { matcher: 'toHaveText', target: testId('summary-subtotal'), expected: '$36.00' },
};

export const searchSpec: TestSpec = {
  title: 'Search works when the text has a space at the end',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'fill', target: { by: 'label', text: 'Search products' }, text: 'mug ' },
    { type: 'click', target: button('Search') },
  ],
  assertion: {
    matcher: 'toHaveText',
    target: testId('result-count'),
    expected: '2 products found for "mug ".',
  },
};

export const stockSpec: TestSpec = {
  title: 'An out-of-stock product cannot be added to the cart',
  steps: [{ type: 'goto', path: '/' }],
  assertion: { matcher: 'toBeDisabled', target: button('Add Desk Lamp to cart') },
};

export const refreshSpec: TestSpec = {
  title: 'The cart is kept after a page refresh',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'click', target: button('Add Blue Mug to cart') },
    // Opening the same address again is a page refresh.
    { type: 'goto', path: '/' },
  ],
  assertion: {
    matcher: 'toHaveText',
    target: { by: 'role', role: 'status', name: 'Items in cart' },
    expected: '1',
  },
};

/** The false report. A correct test for it passes on the healthy shop. */
export const freeShippingSpec: TestSpec = {
  title: 'Shipping is free for an order of $50.00',
  steps: [
    { type: 'goto', path: '/' },
    { type: 'click', target: button('Add Wireless Mouse to cart') },
    { type: 'click', target: button('Add Wireless Mouse to cart') },
    { type: 'click', target: link('Cart') },
  ],
  assertion: { matcher: 'toHaveText', target: testId('summary-shipping'), expected: 'Free' },
};
