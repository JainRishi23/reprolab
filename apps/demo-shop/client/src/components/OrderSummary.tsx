import type { CartView } from '../../../src/shared/apiTypes';
import { formatCents } from '../../../src/shared/money';

/** The money lines, shown on both the cart and the checkout. */
export function OrderSummary({ cart }: { cart: CartView }) {
  return (
    <section aria-labelledby="summary-heading" className="rounded-lg border border-stone-200 bg-white p-4">
      <h2 id="summary-heading" className="text-lg font-semibold">
        Order summary
      </h2>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-2">
        <dt>Subtotal</dt>
        <dd data-testid="summary-subtotal" className="pl-6 text-right tabular-nums">
          {formatCents(cart.subtotalCents)}
        </dd>

        {/* The discount line is shown only while a coupon is applied. */}
        {cart.coupon && (
          <>
            <dt>
              Discount ({cart.coupon.code}, {cart.coupon.percentOff}% off)
            </dt>
            <dd data-testid="summary-discount" className="pl-6 text-right tabular-nums">
              {formatCents(-cart.discountCents)}
            </dd>
          </>
        )}

        <dt>Shipping</dt>
        <dd data-testid="summary-shipping" className="pl-6 text-right tabular-nums">
          {cart.shippingCents === 0 ? 'Free' : formatCents(cart.shippingCents)}
        </dd>

        <dt className="border-t border-stone-200 pt-2 font-semibold">Total</dt>
        <dd
          data-testid="summary-total"
          className="border-t border-stone-200 pt-2 pl-6 text-right font-semibold tabular-nums"
        >
          {formatCents(cart.totalCents)}
        </dd>
      </dl>
      <p className="mt-3 text-sm text-stone-600">
        Free shipping on orders of {formatCents(cart.freeShippingThresholdCents)} or more.
      </p>
    </section>
  );
}
