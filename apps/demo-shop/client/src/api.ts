import type { CartView, OrderView, ProductView } from '../../src/shared/apiTypes';

/** An error message from the shop server that is safe to show to the visitor. */
export class ShopApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ShopApiError';
  }
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ShopApiError('The shop could not be reached. Please try again.');
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string'
        ? data.message
        : 'Something went wrong. Please try again.';
    throw new ShopApiError(message);
  }
  return data as T;
}

export const api = {
  /** Called once each time the pages load. */
  startSession: () => call<{ ok: boolean }>('/session', 'POST'),
  // The search text is sent exactly as typed. Tidying it up is the server's job.
  products: (query: string) => call<ProductView[]>(`/products?q=${encodeURIComponent(query)}`),
  cart: () => call<CartView>('/cart'),
  addItem: (productId: string) => call<CartView>('/cart/items', 'POST', { productId }),
  setQuantity: (productId: string, quantity: number) =>
    call<CartView>(`/cart/items/${productId}`, 'PATCH', { quantity }),
  removeItem: (productId: string) => call<CartView>(`/cart/items/${productId}`, 'DELETE'),
  applyCoupon: (code: string) => call<CartView>('/cart/coupon', 'POST', { code }),
  removeCoupon: () => call<CartView>('/cart/coupon', 'DELETE'),
  placeOrder: () => call<OrderView>('/orders', 'POST'),
  order: (id: string) => call<OrderView>(`/orders/${id}`),
};

export function messageOf(error: unknown): string {
  return error instanceof ShopApiError ? error.message : 'Something went wrong. Please try again.';
}
