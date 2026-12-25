import { Schema, type Connection, type Model, type Types } from 'mongoose';
import { SEED_PRODUCTS } from './catalog.js';

export interface ProductDoc {
  /** A readable id such as "blue-mug". */
  _id: string;
  name: string;
  priceCents: number;
  stock: number;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface CartDoc {
  _id: Types.ObjectId;
  /** The visitor's session cookie. One cart per session. */
  sessionId: string;
  items: CartItem[];
  couponCode: string | null;
  /**
   * The subtotal, stored with the cart and refreshed whenever the items
   * change. Bug 2 is a missed refresh of this value.
   */
  subtotalCents: number;
  /** A discount with no coupon behind it. Always 0 unless bug 1 is on. */
  lingeringDiscountCents: number;
}

export interface OrderDoc {
  _id: Types.ObjectId;
  sessionId: string;
  itemCount: number;
  totalCents: number;
  createdAt: Date;
}

export interface ShopDb {
  Product: Model<ProductDoc>;
  Cart: Model<CartDoc>;
  Order: Model<OrderDoc>;
}

const productSchema = new Schema<ProductDoc>({
  _id: { type: String, required: true },
  name: { type: String, required: true },
  priceCents: { type: Number, required: true },
  stock: { type: Number, required: true },
});

const cartSchema = new Schema<CartDoc>({
  sessionId: { type: String, required: true, unique: true },
  items: [
    {
      _id: false,
      productId: { type: String, required: true },
      quantity: { type: Number, required: true },
    },
  ],
  couponCode: { type: String, default: null },
  subtotalCents: { type: Number, default: 0 },
  lingeringDiscountCents: { type: Number, default: 0 },
});

const orderSchema = new Schema<OrderDoc>(
  {
    sessionId: { type: String, required: true },
    itemCount: { type: Number, required: true },
    totalCents: { type: Number, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

/**
 * The models are tied to one connection, not to Mongoose's global one.
 * That lets two shops (bug on and bug off) live in one process without
 * sharing any data.
 */
export function createShopDb(connection: Connection): ShopDb {
  return {
    Product: connection.model<ProductDoc>('Product', productSchema),
    Cart: connection.model<CartDoc>('Cart', cartSchema),
    Order: connection.model<OrderDoc>('Order', orderSchema),
  };
}

/** Empties the database and puts the fixed products back. */
export async function resetAndSeed(db: ShopDb): Promise<void> {
  await Promise.all([db.Product.deleteMany({}), db.Cart.deleteMany({}), db.Order.deleteMany({})]);
  await db.Cart.init();
  await db.Product.insertMany(SEED_PRODUCTS.map(({ id, ...rest }) => ({ _id: id, ...rest })));
}
