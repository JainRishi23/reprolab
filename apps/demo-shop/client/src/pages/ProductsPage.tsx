import { useEffect, useState, type SyntheticEvent } from 'react';
import type { ProductView } from '../../../src/shared/apiTypes';
import { formatCents } from '../../../src/shared/money';
import { api, messageOf } from '../api';
import type { PageProps } from '../App';
import { Link, navigate } from '../router';

interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

/** What was searched for and what came back. Kept together so they never mix. */
interface Results {
  forQuery: string;
  products: ProductView[] | null;
  error: string | null;
}

export function ProductsPage({ setCart, query }: PageProps & { query: string }) {
  const [text, setText] = useState(query);
  const [results, setResults] = useState<Results>({ forQuery: query, products: null, error: null });
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    document.title = 'Products - Demo Shop';
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .products(query)
      .then((products) => {
        if (!cancelled) setResults({ forQuery: query, products, error: null });
      })
      .catch((error: unknown) => {
        if (!cancelled) setResults({ forQuery: query, products: null, error: messageOf(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const onSearch = (event: SyntheticEvent): void => {
    event.preventDefault();
    setNotice(null);
    // The text goes into the address exactly as typed, spaces included.
    navigate(text === '' ? '/' : `/?q=${encodeURIComponent(text)}`);
  };

  const onAdd = async (product: ProductView): Promise<void> => {
    try {
      setCart(await api.addItem(product.id));
      setNotice({ kind: 'ok', text: `Added ${product.name} to your cart.` });
    } catch (error) {
      setNotice({ kind: 'error', text: messageOf(error) });
    }
  };

  // Only show results that belong to the search in the address bar.
  const current = results.forQuery === query ? results : null;
  const products = current?.products ?? null;

  return (
    <>
      <h1 id="page-title" tabIndex={-1} className="text-2xl font-semibold">
        Products
      </h1>

      <form onSubmit={onSearch} role="search" className="mt-4 flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="search" className="block text-sm font-medium">
            Search products
          </label>
          <input
            id="search"
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
            autoComplete="off"
            className="mt-1 w-64 rounded border border-stone-400 bg-white px-3 py-2"
          />
        </div>
        <button
          type="submit"
          className="rounded bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800"
        >
          Search
        </button>
        {query !== '' && (
          <Link to="/" className="px-2 py-2 text-indigo-800 underline underline-offset-4">
            Show all products
          </Link>
        )}
      </form>

      {notice && (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={
            notice.kind === 'error'
              ? 'mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900'
              : 'mt-4 rounded border border-emerald-300 bg-emerald-50 p-3 text-emerald-900'
          }
        >
          {notice.text}
        </p>
      )}

      {current?.error != null && (
        <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">
          {current.error}
        </p>
      )}

      {current === null || (products === null && current.error === null) ? (
        <p role="status" className="mt-6">
          Loading products…
        </p>
      ) : null}

      {products !== null && (
        <>
          <p data-testid="result-count" className="mt-6 text-stone-700">
            {products.length === 0
              ? query === ''
                ? 'No products.'
                : `No products found for "${query}".`
              : query === ''
                ? `${String(products.length)} products`
                : `${String(products.length)} ${products.length === 1 ? 'product' : 'products'} found for "${query}".`}
          </p>
          <ul aria-label="Product list" className="mt-4 grid gap-4 sm:grid-cols-2">
            {products.map((product) => (
              <li
                key={product.id}
                data-testid="product-card"
                className="flex items-center justify-between gap-4 rounded-lg border border-stone-200 bg-white p-4"
              >
                <div>
                  <h2 className="font-semibold">{product.name}</h2>
                  <p className="tabular-nums">{formatCents(product.priceCents)}</p>
                  <p className={product.inStock ? 'text-sm text-emerald-800' : 'text-sm text-red-800'}>
                    {product.inStock ? 'In stock' : 'Out of stock'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Add ${product.name} to cart`}
                  disabled={!product.canAddToCart}
                  onClick={() => void onAdd(product)}
                  className="shrink-0 rounded bg-indigo-700 px-3 py-2 font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-600"
                >
                  Add to cart
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
