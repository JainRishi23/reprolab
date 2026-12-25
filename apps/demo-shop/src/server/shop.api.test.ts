import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import type { CartView, OrderView, ProductView } from '../shared/apiTypes.js';
import { SEED_PRODUCTS } from './catalog.js';
import { createShop, type Shop } from './shop.js';

// The shop with no bugs: it has to be a correct, working shop first.

type Agent = ReturnType<typeof request.agent>;

const shops: Shop[] = [];
afterEach(async () => {
  await Promise.all(shops.splice(0).map((shop) => shop.close()));
});

async function openShop(): Promise<{ shop: Shop; visitor: () => Agent }> {
  const shop = await createShop({ mongoUri: inject('shopMongoUri') });
  shops.push(shop);
  return { shop, visitor: () => request.agent(shop.app) };
}

const add = (agent: Agent, productId: string) => agent.post('/api/cart/items').send({ productId });
const cart = async (agent: Agent): Promise<CartView> =>
  (await agent.get('/api/cart').expect(200)).body as CartView;

describe('products', () => {
  it('lists the eight seeded products, sorted by name', async () => {
    const { visitor } = await openShop();
    const products = (await visitor().get('/api/products').expect(200)).body as ProductView[];
    expect(products.map((p) => p.name)).toEqual(SEED_PRODUCTS.map((p) => p.name).sort());
  });

  it('marks exactly one product as out of stock, with its button off', async () => {
    const { visitor } = await openShop();
    const products = (await visitor().get('/api/products').expect(200)).body as ProductView[];
    const soldOut = products.filter((p) => !p.inStock);
    expect(soldOut.map((p) => p.name)).toEqual(['Desk Lamp']);
    expect(soldOut[0]?.canAddToCart).toBe(false);
    expect(products.filter((p) => p.inStock).every((p) => p.canAddToCart)).toBe(true);
  });

  it('searches by part of the name, ignoring upper and lower case', async () => {
    const { visitor } = await openShop();
    const search = async (q: string): Promise<string[]> =>
      ((await visitor().get('/api/products').query({ q }).expect(200)).body as ProductView[]).map(
        (p) => p.name,
      );
    expect(await search('MUG')).toEqual(['Blue Mug', 'Travel Mug']);
    expect(await search('note')).toEqual(['Notebook']);
    expect(await search('zzz')).toEqual([]);
    expect(await search('')).toHaveLength(8);
  });
});

describe('cart', () => {
  it('starts empty and costs nothing', async () => {
    const { visitor } = await openShop();
    expect(await cart(visitor())).toMatchObject({
      items: [],
      itemCount: 0,
      subtotalCents: 0,
      shippingCents: 0,
      totalCents: 0,
    });
  });

  it('adds items, merges repeats into one line, and adds up the totals', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'blue-mug').expect(201);
    await add(agent, 'blue-mug').expect(201);
    await add(agent, 'notebook').expect(201);

    const view = await cart(agent);
    expect(view.items).toEqual([
      expect.objectContaining({ productId: 'blue-mug', quantity: 2, lineTotalCents: 2400 }),
      expect.objectContaining({ productId: 'notebook', quantity: 1, lineTotalCents: 650 }),
    ]);
    expect(view).toMatchObject({
      itemCount: 3,
      subtotalCents: 3050,
      shippingCents: 500,
      totalCents: 3550,
    });
  });

  it('removes an item and updates the totals', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'blue-mug').expect(201);
    await add(agent, 'notebook').expect(201);
    const view = (await agent.delete('/api/cart/items/blue-mug').expect(200)).body as CartView;
    expect(view.items.map((i) => i.productId)).toEqual(['notebook']);
    expect(view.subtotalCents).toBe(650);
  });

  it('keeps each visitor in their own cart', async () => {
    const { visitor } = await openShop();
    const first = visitor();
    const second = visitor();
    await add(first, 'blue-mug').expect(201);
    expect((await cart(first)).itemCount).toBe(1);
    expect((await cart(second)).itemCount).toBe(0);
  });

  it('loses nothing when several changes arrive at the same moment', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await agent.post('/api/session').expect(200);
    // Five fast clicks on "Add to cart", all in flight together.
    const responses = await Promise.all(Array.from({ length: 5 }, () => add(agent, 'blue-mug')));
    expect(responses.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(await cart(agent)).toMatchObject({ itemCount: 5, subtotalCents: 6000 });
  });

  it('refuses a product that does not exist, and bad input', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'no-such-thing').expect(404);
    await agent.post('/api/cart/items').send({}).expect(400);
    await agent.post('/api/cart/items').send({ productId: 'blue-mug', quantity: 99 }).expect(400);
    await agent.post('/api/cart/items').send({ productId: '../../etc' }).expect(400);
  });

  it('refuses a quantity that is not a whole number from 1 to 10', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'blue-mug').expect(201);
    for (const quantity of [0, 11, -1, 1.5, '3', null]) {
      await agent.patch('/api/cart/items/blue-mug').send({ quantity }).expect(400);
    }
    await agent.patch('/api/cart/items/notebook').send({ quantity: 2 }).expect(404);
    expect((await cart(agent)).items[0]?.quantity).toBe(1);
  });

  it('stops at ten of one product', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    for (let i = 0; i < 10; i += 1) await add(agent, 'sticker-pack').expect(201);
    const response = await add(agent, 'sticker-pack');
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ error: 'limit' });
  });
});

describe('coupon', () => {
  it('applies SAVE10 as 10% off and takes it away again', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'water-bottle').expect(201); // $20.00

    const applied = (await agent.post('/api/cart/coupon').send({ code: 'save10 ' }).expect(200))
      .body as CartView;
    expect(applied).toMatchObject({
      coupon: { code: 'SAVE10', percentOff: 10 },
      discountCents: 200,
      totalCents: 2300,
    });

    const removed = (await agent.delete('/api/cart/coupon').expect(200)).body as CartView;
    expect(removed).toMatchObject({ coupon: null, discountCents: 0, totalCents: 2500 });
  });

  it('keeps the discount in step when the cart changes afterwards', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'water-bottle').expect(201);
    await agent.post('/api/cart/coupon').send({ code: 'SAVE10' }).expect(200);
    const view = (await add(agent, 'water-bottle').expect(201)).body as CartView; // $40.00
    expect(view).toMatchObject({ subtotalCents: 4000, discountCents: 400, totalCents: 4100 });
  });

  it('refuses a code that is not valid', async () => {
    const { visitor } = await openShop();
    const response = await visitor().post('/api/cart/coupon').send({ code: 'FREE100' });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'invalid_coupon' });
  });
});

describe('shipping', () => {
  it('is $5.00 below $50.00 and free from $50.00', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'wireless-mouse').expect(201); // $25.00
    expect(await cart(agent)).toMatchObject({ shippingCents: 500, totalCents: 3000 });
    await add(agent, 'wireless-mouse').expect(201); // $50.00
    expect(await cart(agent)).toMatchObject({ shippingCents: 0, totalCents: 5000 });
  });
});

describe('orders', () => {
  it('places an order for the cart total, then empties the cart', async () => {
    const { visitor } = await openShop();
    const agent = visitor();
    await add(agent, 'blue-mug').expect(201);
    await add(agent, 'travel-mug').expect(201);

    const order = (await agent.post('/api/orders').expect(201)).body as OrderView;
    expect(order).toMatchObject({ itemCount: 2, totalCents: 3500 });
    expect((await cart(agent)).itemCount).toBe(0);

    const again = (await agent.get(`/api/orders/${order.id}`).expect(200)).body as OrderView;
    expect(again).toEqual(order);
  });

  it('does not show one visitor the order of another', async () => {
    const { visitor } = await openShop();
    const buyer = visitor();
    await add(buyer, 'blue-mug').expect(201);
    const order = (await buyer.post('/api/orders').expect(201)).body as OrderView;
    await visitor().get(`/api/orders/${order.id}`).expect(404);
    await buyer.get('/api/orders/not-an-id').expect(404);
  });

  it('refuses to place an order for an empty cart', async () => {
    const { visitor } = await openShop();
    const response = await visitor().post('/api/orders');
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ error: 'empty_cart' });
  });
});

describe('a fresh shop', () => {
  it('shares nothing with another shop', async () => {
    const one = await openShop();
    const two = await openShop();
    const agent = one.visitor();
    await add(agent, 'blue-mug').expect(201);
    expect(await one.shop.db.Cart.countDocuments()).toBe(1);
    expect(await two.shop.db.Cart.countDocuments()).toBe(0);
  });

  it('answers unknown API paths with a JSON 404', async () => {
    const { visitor } = await openShop();
    const response = await visitor().get('/api/nope');
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ error: 'not_found' });
  });
});
