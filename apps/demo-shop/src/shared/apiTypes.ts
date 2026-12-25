// The shapes the shop server sends to the shop pages.
// Types only, so both the server and the browser code can import this file.

export interface ProductView {
  id: string;
  name: string;
  priceCents: number;
  stock: number;
  /** The truth about stock. */
  inStock: boolean;
  /** The server's decision on whether the "Add to cart" button is enabled. */
  canAddToCart: boolean;
}

export interface CartItemView {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  /** The highest quantity the page should offer for this item. */
  maxQuantity: number;
}

export interface CartView {
  items: CartItemView[];
  /** Total number of units, for the "Cart (3)" link. */
  itemCount: number;
  coupon: { code: string; percentOff: number } | null;
  subtotalCents: number;
  discountCents: number;
  shippingCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
}

export interface OrderView {
  id: string;
  itemCount: number;
  totalCents: number;
}

export interface ShopError {
  error: string;
  message: string;
}
