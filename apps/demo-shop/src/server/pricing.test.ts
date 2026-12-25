import { describe, expect, it } from 'vitest';
import { formatCents } from '../shared/money.js';
import { computeTotals, subtotalOf } from './pricing.js';

describe('subtotalOf', () => {
  it('adds up price times quantity', () => {
    expect(
      subtotalOf([
        { unitPriceCents: 1200, quantity: 3 },
        { unitPriceCents: 650, quantity: 1 },
      ]),
    ).toBe(4250);
  });

  it('is zero for an empty cart', () => {
    expect(subtotalOf([])).toBe(0);
  });
});

describe('computeTotals', () => {
  const base = { couponPercent: null, lingeringDiscountCents: 0, itemCount: 1 };

  it('charges shipping below the free-shipping threshold', () => {
    expect(computeTotals({ ...base, subtotalCents: 3000 })).toEqual({
      discountCents: 0,
      shippingCents: 500,
      totalCents: 3500,
    });
  });

  it('gives free shipping at exactly the threshold', () => {
    expect(computeTotals({ ...base, subtotalCents: 5000 })).toMatchObject({
      shippingCents: 0,
      totalCents: 5000,
    });
  });

  it('charges shipping one cent below the threshold', () => {
    expect(computeTotals({ ...base, subtotalCents: 4999 }).shippingCents).toBe(500);
  });

  it('takes the coupon percent off the subtotal', () => {
    expect(computeTotals({ ...base, subtotalCents: 3000, couponPercent: 10 })).toEqual({
      discountCents: 300,
      shippingCents: 500,
      totalCents: 3200,
    });
  });

  it('rounds the discount to a whole cent', () => {
    // 10% of $6.55 is 65.5 cents.
    expect(computeTotals({ ...base, subtotalCents: 655, couponPercent: 10 }).discountCents).toBe(66);
  });

  it('decides free shipping from the subtotal before the discount', () => {
    // $50.00 with 10% off pays $45.00, and shipping stays free.
    expect(computeTotals({ ...base, subtotalCents: 5000, couponPercent: 10 })).toEqual({
      discountCents: 500,
      shippingCents: 0,
      totalCents: 4500,
    });
  });

  it('charges nothing at all for an empty cart', () => {
    expect(computeTotals({ ...base, subtotalCents: 0, itemCount: 0 })).toEqual({
      discountCents: 0,
      shippingCents: 0,
      totalCents: 0,
    });
  });

  it('never lets a discount exceed the subtotal', () => {
    const totals = computeTotals({ ...base, subtotalCents: 300, lingeringDiscountCents: 900 });
    expect(totals.discountCents).toBe(300);
    expect(totals.totalCents).toBe(500);
  });

  it('uses the coupon, not a leftover discount, when a coupon is applied', () => {
    const totals = computeTotals({
      ...base,
      subtotalCents: 3000,
      couponPercent: 10,
      lingeringDiscountCents: 999,
    });
    expect(totals.discountCents).toBe(300);
  });
});

describe('formatCents', () => {
  it.each([
    [0, '$0.00'],
    [5, '$0.05'],
    [650, '$6.50'],
    [1200, '$12.00'],
    [123456, '$1234.56'],
    [-300, '-$3.00'],
  ])('formats %s cents as %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });
});
