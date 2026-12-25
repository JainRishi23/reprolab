import { useEffect, useRef, useState } from 'react';
import type { CartView } from '../../src/shared/apiTypes';
import { api, messageOf } from './api';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderPage } from './pages/OrderPage';
import { ProductsPage } from './pages/ProductsPage';
import { Link, useLocation } from './router';

export interface PageProps {
  cart: CartView;
  setCart: (cart: CartView) => void;
}

const NAV_LINK = 'rounded px-2 py-1 font-medium text-indigo-800 underline-offset-4 hover:underline';

export function App() {
  const { path, query } = useLocation();
  const [cart, setCart] = useState<CartView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Each page load: start (or continue) the session, then fetch the cart.
  useEffect(() => {
    let cancelled = false;
    api
      .startSession()
      .then(() => api.cart())
      .then((loaded) => {
        if (!cancelled) setCart(loaded);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(messageOf(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // After moving to another screen, put keyboard focus on its heading, so
  // screen-reader users hear where they are.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById('page-title')?.focus();
  }, [path]);

  let page;
  if (loadError !== null) {
    page = (
      <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-red-900">
        The shop could not be loaded. {loadError}
      </p>
    );
  } else if (cart === null) {
    page = <p role="status">Loading the shop…</p>;
  } else if (path === '/') {
    page = <ProductsPage cart={cart} setCart={setCart} query={query.get('q') ?? ''} />;
  } else if (path === '/cart') {
    page = <CartPage cart={cart} setCart={setCart} />;
  } else if (path === '/checkout') {
    page = <CheckoutPage cart={cart} setCart={setCart} />;
  } else if (path.startsWith('/orders/')) {
    page = <OrderPage orderId={path.slice('/orders/'.length)} />;
  } else {
    page = (
      <>
        <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
          Page not found
        </h1>
        <p className="mt-2">
          <Link to="/" className={NAV_LINK}>
            Back to the products
          </Link>
        </p>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <Link to="/" className="text-xl font-bold text-stone-900">
          Demo Shop
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2">
          <Link to="/" className={NAV_LINK}>
            Products
          </Link>
          <Link to="/cart" className={NAV_LINK}>
            Cart
          </Link>
          {/* A named status: assistive tech and tests can find the count. */}
          <span
            role="status"
            aria-label="Items in cart"
            data-testid="cart-count"
            className="min-w-7 rounded-full bg-indigo-700 px-2 py-0.5 text-center text-sm font-semibold text-white tabular-nums"
          >
            {cart?.itemCount ?? 0}
          </span>
        </nav>
      </header>
      <main>{page}</main>
    </div>
  );
}
