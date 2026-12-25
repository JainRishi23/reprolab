import { FREE_SHIPPING_THRESHOLD_CENTS, SHIPPING_CENTS } from './catalog.js';

/** The correct price rules. No bug flag is ever read in this file. */

export function subtotalOf(items: readonly { unitPriceCents: number; quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.unitPriceCents * item.quantity, 0);
}

export interface TotalsInput {
  subtotalCents: number;
  /** Percent off from the applied coupon, or null when there is none. */
  couponPercent: number | null;
  /**
   * A discount stored on the cart with no coupon behind it. In a healthy shop
   * this is always 0. Bug 1 is what leaves a value here.
   */
  lingeringDiscountCents: number;
  itemCount: number;
}

export interface Totals {
  discountCents: number;
  shippingCents: number;
  totalCents: number;
}

export function computeTotals(input: TotalsInput): Totals {
  const { subtotalCents, couponPercent, lingeringDiscountCents, itemCount } = input;

  const wanted =
    couponPercent === null
      ? lingeringDiscountCents
      : Math.round((subtotalCents * couponPercent) / 100);
  const discountCents = Math.min(Math.max(wanted, 0), subtotalCents);

  // Free shipping looks at the subtotal before any discount. An empty cart
  // ships nothing, so it costs nothing.
  const shippingCents =
    itemCount === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : SHIPPING_CENTS;

  return {
    discountCents,
    shippingCents,
    totalCents: subtotalCents - discountCents + shippingCents,
  };
}
