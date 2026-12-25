import { randomBytes } from 'node:crypto';
import path from 'node:path';
import express, {
  type ErrorRequestHandler,
  type Express,
  type Request,
  type Response,
} from 'express';
import { Types, type HydratedDocument } from 'mongoose';
import { z } from 'zod';
import type {
  CartItemView,
  CartView,
  OrderView,
  ProductView,
  ShopError,
} from '../shared/apiTypes.js';
import { COUPONS, FREE_SHIPPING_THRESHOLD_CENTS, MAX_QUANTITY } from './catalog.js';
import type { CartDoc, ProductDoc, ShopDb } from './db.js';
import type { BugFlags } from './flags.js';
import { computeTotals, subtotalOf } from './pricing.js';

/**
 * The demo shop's server.
 *
 * Every planted bug is one clearly marked `if (flags.has(...))` in this file.
 * With no flags the shop is correct. That is what makes the later proof
 * possible: the same test must fail with the flag on and pass with it off.
 */

export interface ShopAppOptions {
  db: ShopDb;
  flags: BugFlags;
  /** Folder with the built pages. Left out in API-only tests. */
  clientDir?: string;
}

const SESSION_COOKIE = 'shop_session';
const SESSION_PATTERN = /^[a-f0-9]{32}$/;

const ProductIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/);
const AddItemSchema = z.strictObject({ productId: ProductIdSchema });
const SetQuantitySchema = z.strictObject({ quantity: z.int().min(1).max(MAX_QUANTITY) });
const CouponSchema = z.strictObject({ code: z.string().min(1).max(20) });

type CartDocument = HydratedDocument<CartDoc>;
type Products = Map<string, ProductDoc>;

function fail(res: Response, status: number, error: string, message: string): void {
  const body: ShopError = { error, message };
  res.status(status).json(body);
}

function readSessionCookie(req: Request): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === SESSION_COOKIE && value !== undefined && SESSION_PATTERN.test(value)) {
      return value;
    }
  }
  return null;
}

function startNewSession(res: Response): string {
  const sessionId = randomBytes(16).toString('hex');
  // httpOnly: page scripts cannot read the cookie.
  res.cookie(SESSION_COOKIE, sessionId, { httpOnly: true, sameSite: 'lax', path: '/' });
  return sessionId;
}

/** The visitor's session id. A visitor without one is given one, once. */
function sessionOf(req: Request, res: Response): string {
  const known: unknown = res.locals.sessionId;
  if (typeof known === 'string') return known;
  const sessionId = readSessionCookie(req) ?? startNewSession(res);
  res.locals.sessionId = sessionId;
  return sessionId;
}

export function createShopApp({ db, flags, clientDir }: ShopAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  const api = express.Router();
  api.use(express.json({ limit: '2kb' }));
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // -- One change at a time per visitor ------------------------------------
  // Every change reads the cart, edits it and saves it. Two changes at the
  // same moment (two fast clicks) would both read the old cart, and one edit
  // would be lost. So changes from one visitor wait in line. This works
  // because the shop is a single process.
  const lines = new Map<string, Promise<void>>();
  api.use((req, res, next) => {
    if (req.method === 'GET' || req.path === '/session') {
      next();
      return;
    }
    const sessionId = sessionOf(req, res);
    const previous = lines.get(sessionId) ?? Promise.resolve();
    let finished: () => void = () => undefined;
    const mine = previous.then(
      () =>
        new Promise<void>((resolve) => {
          finished = resolve;
        }),
    );
    lines.set(sessionId, mine);
    res.once('close', () => {
      finished();
      if (lines.get(sessionId) === mine) lines.delete(sessionId);
    });
    void previous.then(() => {
      next();
    });
  });

  // -- Helpers that need the database ---------------------------------------

  const loadProducts = async (): Promise<Products> => {
    const products = await db.Product.find().lean<ProductDoc[]>();
    return new Map(products.map((product) => [product._id, product]));
  };

  const loadCart = async (sessionId: string): Promise<CartDocument> => {
    const existing = await db.Cart.findOne({ sessionId });
    return existing ?? new db.Cart({ sessionId, items: [] });
  };

  /** Stores the correct subtotal on the cart. */
  const refreshSubtotal = (cart: CartDocument, products: Products): void => {
    cart.subtotalCents = subtotalOf(
      cart.items.map((item) => ({
        unitPriceCents: products.get(item.productId)?.priceCents ?? 0,
        quantity: item.quantity,
      })),
    );
  };

  const toCartView = (cart: CartDocument, products: Products): CartView => {
    const items: CartItemView[] = cart.items.flatMap((item) => {
      const product = products.get(item.productId);
      if (!product) return [];
      return [
        {
          productId: product._id,
          name: product.name,
          unitPriceCents: product.priceCents,
          quantity: item.quantity,
          lineTotalCents: product.priceCents * item.quantity,
          // Offer at least the current quantity, so the picker can show it.
          maxQuantity: Math.max(item.quantity, Math.min(product.stock, MAX_QUANTITY)),
        },
      ];
    });
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const percentOff = cart.couponCode === null ? undefined : COUPONS[cart.couponCode];
    const totals = computeTotals({
      subtotalCents: cart.subtotalCents,
      couponPercent: percentOff ?? null,
      lingeringDiscountCents: cart.lingeringDiscountCents,
      itemCount,
    });
    return {
      items,
      itemCount,
      coupon:
        cart.couponCode !== null && percentOff !== undefined
          ? { code: cart.couponCode, percentOff }
          : null,
      subtotalCents: cart.subtotalCents,
      ...totals,
      freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    };
  };

  // -- Session --------------------------------------------------------------
  // The pages call this once each time they load.
  api.post('/session', (req, res) => {
    // BUG 5 (cart-lost-on-refresh): every page load is given a brand new
    // session, so the cart saved under the old one is never found again.
    if (flags.has('cart-lost-on-refresh')) {
      res.locals.sessionId = startNewSession(res);
    } else {
      sessionOf(req, res);
    }
    res.json({ ok: true });
  });

  // -- Products and search --------------------------------------------------
  api.get('/products', async (req, res) => {
    const raw = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    // BUG 3 (search-trailing-space): spaces at the end are not removed, so
    // "mug " looks for the letters m-u-g followed by a space and finds nothing.
    const query = flags.has('search-trailing-space') ? raw.trimStart() : raw.trim();
    const needle = query.toLowerCase();

    const products = await db.Product.find().sort({ name: 1 }).lean<ProductDoc[]>();
    const views: ProductView[] = products
      .filter((product) => product.name.toLowerCase().includes(needle))
      .map((product) => ({
        id: product._id,
        name: product.name,
        priceCents: product.priceCents,
        stock: product.stock,
        inStock: product.stock > 0,
        // BUG 4 (out-of-stock-addable), part 1: the button is offered even
        // when nothing is left.
        canAddToCart: flags.has('out-of-stock-addable') ? true : product.stock > 0,
      }));
    res.json(views);
  });

  // -- Cart -----------------------------------------------------------------
  api.get('/cart', async (req, res) => {
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    res.json(toCartView(cart, products));
  });

  api.post('/cart/items', async (req, res) => {
    const parsed = AddItemSchema.safeParse(req.body);
    if (!parsed.success) {
      fail(res, 400, 'invalid', 'Send a productId.');
      return;
    }
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    const product = products.get(parsed.data.productId);
    if (!product) {
      fail(res, 404, 'not_found', 'That product does not exist.');
      return;
    }

    const line = cart.items.find((item) => item.productId === product._id);
    const wanted = (line?.quantity ?? 0) + 1;
    if (wanted > MAX_QUANTITY) {
      fail(res, 409, 'limit', `You can buy at most ${String(MAX_QUANTITY)} of one product.`);
      return;
    }
    // BUG 4 (out-of-stock-addable), part 2: the stock check is skipped.
    if (!flags.has('out-of-stock-addable') && wanted > product.stock) {
      fail(res, 409, 'out_of_stock', `${product.name} is out of stock.`);
      return;
    }

    if (line) line.quantity = wanted;
    else cart.items.push({ productId: product._id, quantity: 1 });
    refreshSubtotal(cart, products);
    await cart.save();
    res.status(201).json(toCartView(cart, products));
  });

  api.patch('/cart/items/:productId', async (req, res) => {
    const productId = ProductIdSchema.safeParse(req.params.productId);
    const parsed = SetQuantitySchema.safeParse(req.body);
    if (!productId.success || !parsed.success) {
      fail(res, 400, 'invalid', `Quantity must be a whole number from 1 to ${String(MAX_QUANTITY)}.`);
      return;
    }
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    const line = cart.items.find((item) => item.productId === productId.data);
    const product = products.get(productId.data);
    if (!line || !product) {
      fail(res, 404, 'not_found', 'That product is not in your cart.');
      return;
    }
    if (parsed.data.quantity > Math.max(product.stock, line.quantity)) {
      fail(res, 409, 'out_of_stock', `Only ${String(product.stock)} of ${product.name} are in stock.`);
      return;
    }

    line.quantity = parsed.data.quantity;
    // BUG 2 (quantity-subtotal-stale): the stored subtotal is not refreshed
    // after a quantity change, so it still shows the old amount.
    if (!flags.has('quantity-subtotal-stale')) {
      refreshSubtotal(cart, products);
    }
    await cart.save();
    res.json(toCartView(cart, products));
  });

  api.delete('/cart/items/:productId', async (req, res) => {
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    cart.items = cart.items.filter((item) => item.productId !== req.params.productId);
    refreshSubtotal(cart, products);
    await cart.save();
    res.json(toCartView(cart, products));
  });

  // -- Coupon ---------------------------------------------------------------
  api.post('/cart/coupon', async (req, res) => {
    const parsed = CouponSchema.safeParse(req.body);
    const code = parsed.success ? parsed.data.code.trim().toUpperCase() : '';
    if (COUPONS[code] === undefined) {
      fail(res, 400, 'invalid_coupon', 'That coupon code is not valid.');
      return;
    }
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    cart.couponCode = code;
    cart.lingeringDiscountCents = 0;
    await cart.save();
    res.json(toCartView(cart, products));
  });

  api.delete('/cart/coupon', async (req, res) => {
    const [cart, products] = await Promise.all([loadCart(sessionOf(req, res)), loadProducts()]);
    // BUG 1 (coupon-not-restored): the coupon is removed, but the amount it
    // took off is left on the cart. The total stays discounted.
    cart.lingeringDiscountCents = flags.has('coupon-not-restored')
      ? toCartView(cart, products).discountCents
      : 0;
    cart.couponCode = null;
    await cart.save();
    res.json(toCartView(cart, products));
  });

  // -- Orders ---------------------------------------------------------------
  api.post('/orders', async (req, res) => {
    const sessionId = sessionOf(req, res);
    const [cart, products] = await Promise.all([loadCart(sessionId), loadProducts()]);
    const view = toCartView(cart, products);
    if (view.itemCount === 0) {
      fail(res, 409, 'empty_cart', 'Your cart is empty.');
      return;
    }
    const order = await db.Order.create({
      sessionId,
      itemCount: view.itemCount,
      totalCents: view.totalCents,
    });
    await db.Cart.deleteOne({ sessionId });
    const body: OrderView = {
      id: order._id.toString(),
      itemCount: order.itemCount,
      totalCents: order.totalCents,
    };
    res.status(201).json(body);
  });

  api.get('/orders/:id', async (req, res) => {
    const id = req.params.id;
    const order = Types.ObjectId.isValid(id)
      ? await db.Order.findOne({ _id: id, sessionId: sessionOf(req, res) }).lean()
      : null;
    if (!order) {
      fail(res, 404, 'not_found', 'Order not found.');
      return;
    }
    const body: OrderView = {
      id: order._id.toString(),
      itemCount: order.itemCount,
      totalCents: order.totalCents,
    };
    res.json(body);
  });

  api.use((_req, res) => {
    fail(res, 404, 'not_found', 'Not found.');
  });

  app.use('/api', api);

  // -- Pages ----------------------------------------------------------------
  if (clientDir !== undefined) {
    const indexHtml = path.join(clientDir, 'index.html');
    app.use(express.static(clientDir, { index: false }));
    // Every other address gets the same page. The page's own code then shows
    // the right screen for /cart, /checkout and so on.
    app.use((req, res, next) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(indexHtml);
    });
  }

  const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status =
      typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 500;
    if (status >= 400 && status < 500) {
      fail(res, status, 'invalid', 'The request could not be read.');
      return;
    }
    console.error('shop error:', error instanceof Error ? error.message : 'unknown');
    fail(res, 500, 'internal', 'Something went wrong.');
  };
  app.use(onError);

  return app;
}
