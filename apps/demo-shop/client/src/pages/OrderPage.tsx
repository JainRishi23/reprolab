import { useEffect, useState } from 'react';
import type { OrderView } from '../../../src/shared/apiTypes';
import { formatCents } from '../../../src/shared/money';
import { api } from '../api';
import { Link } from '../router';

type State = { status: 'loading' } | { status: 'found'; order: OrderView } | { status: 'missing' };

export function OrderPage({ orderId }: { orderId: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    document.title = 'Order placed - Demo Shop';
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .order(orderId)
      .then((order) => {
        if (!cancelled) setState({ status: 'found', order });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'missing' });
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  return (
    <>
      <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
        {state.status === 'missing' ? 'Order not found' : 'Order placed'}
      </h1>
      {state.status === 'loading' && (
        <p role="status" className="mt-4">
          Loading your order…
        </p>
      )}
      {state.status === 'found' && (
        <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          <p>Thank you. Your order has been placed.</p>
          <p className="mt-2">
            Items: <span data-testid="order-items">{state.order.itemCount}</span>
          </p>
          <p className="mt-1 font-semibold">
            Total paid:{' '}
            <span data-testid="order-total" className="tabular-nums">
              {formatCents(state.order.totalCents)}
            </span>
          </p>
        </div>
      )}
      {state.status === 'missing' && <p className="mt-4">We could not find that order.</p>}
      <p className="mt-4">
        <Link to="/" className="text-indigo-800 underline underline-offset-4">
          Back to the products
        </Link>
      </p>
    </>
  );
}
