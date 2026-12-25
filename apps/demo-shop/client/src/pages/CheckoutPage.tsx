import { useEffect, useState } from 'react';
import { formatCents } from '../../../src/shared/money';
import { api, messageOf } from '../api';
import type { PageProps } from '../App';
import { OrderSummary } from '../components/OrderSummary';
import { Link, navigate } from '../router';

export function CheckoutPage({ cart, setCart }: PageProps) {
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Checkout - Demo Shop';
  }, []);

  const onPlaceOrder = async (): Promise<void> => {
    setPlacing(true);
    setError(null);
    try {
      const order = await api.placeOrder();
      setCart(await api.cart());
      navigate(`/orders/${order.id}`);
    } catch (problem) {
      setError(messageOf(problem));
      setPlacing(false);
    }
  };

  if (cart.items.length === 0) {
    return (
      <>
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
          Checkout
        </h1>
        <p className="mt-4">Your cart is empty, so there is nothing to check out.</p>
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
        Checkout
      </h1>

      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <section aria-labelledby="items-heading" className="rounded-lg border border-stone-200 bg-white p-4">
          <h2 id="items-heading" className="text-lg font-semibold">
            Your items
          </h2>
          <ul className="mt-3 space-y-2">
            {cart.items.map((item) => (
              <li key={item.productId} className="flex justify-between gap-4">
                <span>
                  {item.name} × {item.quantity}
                </span>
                <span className="tabular-nums">{formatCents(item.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3">
            <Link to="/cart" className="text-indigo-800 underline underline-offset-4">
              Change your cart
            </Link>
          </p>
        </section>

        <OrderSummary cart={cart} />
      </div>

      {error !== null && (
        <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">
          {error}
        </p>
      )}

      <p className="mt-6">
        <button
          type="button"
          onClick={() => void onPlaceOrder()}
          disabled={placing}
          className="rounded bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800 disabled:bg-stone-300 disabled:text-stone-600"
        >
          {placing ? 'Placing order…' : 'Place order'}
        </button>
      </p>
    </>
  );
}
