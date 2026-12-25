import { useEffect, useState, type SyntheticEvent } from 'react';
import type { CartView } from '../../../src/shared/apiTypes';
import { formatCents } from '../../../src/shared/money';
import { api, messageOf } from '../api';
import type { PageProps } from '../App';
import { OrderSummary } from '../components/OrderSummary';
import { Link } from '../router';

const BUTTON =
  'rounded bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800 disabled:bg-stone-300 disabled:text-stone-600';
const QUIET_BUTTON = 'rounded border border-stone-400 bg-white px-3 py-1.5 font-medium hover:bg-stone-100';

export function CartPage({ cart, setCart }: PageProps) {
  const [couponText, setCouponText] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Your cart - Demo Shop';
  }, []);

  /** Runs one change to the cart and shows the server's answer. */
  const change = async (action: () => Promise<CartView>): Promise<void> => {
    setCartError(null);
    try {
      setCart(await action());
    } catch (error) {
      setCartError(messageOf(error));
    }
  };

  const onApplyCoupon = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setCouponError(null);
    try {
      setCart(await api.applyCoupon(couponText));
      setCouponText('');
    } catch (error) {
      setCouponError(messageOf(error));
    }
  };

  const onRemoveCoupon = async (): Promise<void> => {
    setCouponError(null);
    await change(() => api.removeCoupon());
  };

  if (cart.items.length === 0) {
    return (
      <>
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
          Your cart
        </h1>
        <p className="mt-4">Your cart is empty.</p>
        <p className="mt-2">
          <Link to="/" className="text-indigo-800 underline underline-offset-4">
            Browse products
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
        Your cart
      </h1>

      {cartError !== null && (
        <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">
          {cartError}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-lg border border-stone-200 bg-white">
        <table className="w-full text-left">
          <caption className="sr-only">Items in your cart</caption>
          <thead className="border-b border-stone-200 text-sm text-stone-600">
            <tr>
              <th scope="col" className="p-3 font-medium">
                Product
              </th>
              <th scope="col" className="p-3 font-medium">
                Price
              </th>
              <th scope="col" className="p-3 font-medium">
                Quantity
              </th>
              <th scope="col" className="p-3 text-right font-medium">
                Line total
              </th>
              <th scope="col" className="p-3">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cart.items.map((item) => (
              <tr key={item.productId} className="border-b border-stone-100 last:border-0">
                <th scope="row" className="p-3 font-semibold">
                  {item.name}
                </th>
                <td className="p-3 tabular-nums">{formatCents(item.unitPriceCents)}</td>
                <td className="p-3">
                  <select
                    aria-label={`Quantity for ${item.name}`}
                    value={item.quantity}
                    onChange={(event) =>
                      void change(() => api.setQuantity(item.productId, Number(event.target.value)))
                    }
                    className="rounded border border-stone-400 bg-white px-2 py-1"
                  >
                    {Array.from({ length: item.maxQuantity }, (_, index) => index + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </td>
                <td
                  data-testid={`line-total-${item.productId}`}
                  className="p-3 text-right tabular-nums"
                >
                  {formatCents(item.lineTotalCents)}
                </td>
                <td className="p-3 text-right">
                  <button
                    type="button"
                    aria-label={`Remove ${item.name} from cart`}
                    onClick={() => void change(() => api.removeItem(item.productId))}
                    className={QUIET_BUTTON}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section aria-labelledby="coupon-heading" className="rounded-lg border border-stone-200 bg-white p-4">
          <h2 id="coupon-heading" className="text-lg font-semibold">
            Coupon
          </h2>
          {cart.coupon ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p data-testid="coupon-applied">
                Coupon {cart.coupon.code} applied: {cart.coupon.percentOff}% off.
              </p>
              <button type="button" onClick={() => void onRemoveCoupon()} className={QUIET_BUTTON}>
                Remove coupon
              </button>
            </div>
          ) : (
            <form onSubmit={(event) => void onApplyCoupon(event)} className="mt-3">
              <p className="text-sm text-stone-600">Use code SAVE10 for 10% off.</p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="coupon" className="block text-sm font-medium">
                    Coupon code
                  </label>
                  <input
                    id="coupon"
                    type="text"
                    value={couponText}
                    onChange={(event) => {
                      setCouponText(event.target.value);
                    }}
                    autoComplete="off"
                    className="mt-1 w-40 rounded border border-stone-400 bg-white px-3 py-2"
                  />
                </div>
                <button type="submit" className={BUTTON}>
                  Apply coupon
                </button>
              </div>
            </form>
          )}
          {couponError !== null && (
            <p role="alert" className="mt-3 text-red-800">
              {couponError}
            </p>
          )}
        </section>

        <OrderSummary cart={cart} />
      </div>

      <p className="mt-6">
        <Link to="/checkout" className={`inline-block ${BUTTON}`}>
          Go to checkout
        </Link>
      </p>
    </>
  );
}
