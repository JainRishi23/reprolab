/**
 * The shop's fixed data. Every fresh shop starts with exactly this.
 *
 * The shop is small on purpose. A small page gives the agent a small
 * accessibility tree to read, which saves LLM tokens.
 */

export interface SeedProduct {
  /** Used as the database id and in test ids. Never changes. */
  id: string;
  name: string;
  priceCents: number;
  stock: number;
}

export const SEED_PRODUCTS: readonly SeedProduct[] = [
  { id: 'blue-mug', name: 'Blue Mug', priceCents: 1200, stock: 10 },
  { id: 'travel-mug', name: 'Travel Mug', priceCents: 1800, stock: 10 },
  { id: 'notebook', name: 'Notebook', priceCents: 650, stock: 10 },
  // The one product that is out of stock. Bug 4 is about this one.
  { id: 'desk-lamp', name: 'Desk Lamp', priceCents: 3400, stock: 0 },
  { id: 'canvas-tote', name: 'Canvas Tote', priceCents: 1500, stock: 10 },
  { id: 'wireless-mouse', name: 'Wireless Mouse', priceCents: 2500, stock: 10 },
  { id: 'water-bottle', name: 'Water Bottle', priceCents: 2000, stock: 10 },
  { id: 'sticker-pack', name: 'Sticker Pack', priceCents: 300, stock: 10 },
];

/** Coupon code -> percent off. */
export const COUPONS: Readonly<Record<string, number>> = {
  SAVE10: 10,
};

export const SHIPPING_CENTS = 500;

/** Shipping is free when the subtotal is this much or more. */
export const FREE_SHIPPING_THRESHOLD_CENTS = 5000;

/** The most units of one product a cart may hold. */
export const MAX_QUANTITY = 10;
