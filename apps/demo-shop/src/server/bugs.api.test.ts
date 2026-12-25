import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import type { CartView, ProductView } from '../shared/apiTypes.js';
import { BUG_FLAGS, type BugFlag } from './flags.js';
import { createShop, type Shop } from './shop.js';

/**
 * Proves every planted bug at the API level, with its flag ON and OFF.
 *
 * Each "flow" below is one bug report acted out against the server. It
 * returns what it saw. Then every flow is run against every shop setup:
 * no bugs, and each of the five flags alone. The rule being proved is:
 *
 *   a flow sees the wrong result only when its own flag is on,
 *   and the right result in every other setup.
 *
 * So the bugs are real, they are switched by their flags, and one bug never
 * leaks into another report.
 */

type Agent = ReturnType<typeof request.agent>;

const shops: Shop[] = [];
afterEach(async () => {
  await Promise.all(shops.splice(0).map((shop) => shop.close()));
});

async function openShop(flags: readonly BugFlag[]): Promise<Agent> {
  const shop = await createShop({ mongoUri: inject('shopMongoUri'), flags: new Set(flags) });
  shops.push(shop);
  // An agent keeps cookies between requests, like a browser.
  const agent = request.agent(shop.app);
  await agent.post('/api/session').expect(200);
  return agent;
}

const add = async (agent: Agent, productId: string): Promise<CartView> =>
  (await agent.post('/api/cart/items').send({ productId }).expect(201)).body as CartView;

const cart = async (agent: Agent): Promise<CartView> =>
  (await agent.get('/api/cart').expect(200)).body as CartView;

interface Flow {
  /** The report, as a visitor would word it. */
  report: string;
  flag: BugFlag | null;
  run: (agent: Agent) => Promise<unknown>;
  correct: unknown;
  /** What the flow sees when its own flag is on. */
  buggy?: unknown;
}

const flows: Flow[] = [
  {
    report: 'Removing a coupon does not restore the total',
    flag: 'coupon-not-restored',
    run: async (agent) => {
      await add(agent, 'blue-mug'); // $12.00
      await add(agent, 'travel-mug'); // $18.00
      const withCoupon = (await agent.post('/api/cart/coupon').send({ code: 'SAVE10' }).expect(200))
        .body as CartView;
      const after = (await agent.delete('/api/cart/coupon').expect(200)).body as CartView;
      return {
        totalWithCoupon: withCoupon.totalCents,
        couponAfterRemoval: after.coupon,
        totalAfterRemoval: after.totalCents,
        // The value must also be what a later page load sees.
        totalOnReload: (await cart(agent)).totalCents,
      };
    },
    // $30.00 + $5.00 shipping. With the coupon: $30.00 - $3.00 + $5.00.
    correct: {
      totalWithCoupon: 3200,
      couponAfterRemoval: null,
      totalAfterRemoval: 3500,
      totalOnReload: 3500,
    },
    buggy: {
      totalWithCoupon: 3200,
      couponAfterRemoval: null,
      totalAfterRemoval: 3200,
      totalOnReload: 3200,
    },
  },
  {
    report: 'Changing quantity does not update the subtotal',
    flag: 'quantity-subtotal-stale',
    run: async (agent) => {
      await add(agent, 'blue-mug'); // $12.00
      const view = (await agent.patch('/api/cart/items/blue-mug').send({ quantity: 3 }).expect(200))
        .body as CartView;
      return {
        quantity: view.items[0]?.quantity,
        lineTotal: view.items[0]?.lineTotalCents,
        subtotal: view.subtotalCents,
        subtotalOnReload: (await cart(agent)).subtotalCents,
      };
    },
    correct: { quantity: 3, lineTotal: 3600, subtotal: 3600, subtotalOnReload: 3600 },
    buggy: { quantity: 3, lineTotal: 3600, subtotal: 1200, subtotalOnReload: 1200 },
  },
  {
    report: 'Search fails when the text has trailing spaces',
    flag: 'search-trailing-space',
    run: async (agent) => {
      const names = async (q: string): Promise<string[]> =>
        ((await agent.get('/api/products').query({ q }).expect(200)).body as ProductView[]).map(
          (product) => product.name,
        );
      return {
        plain: await names('mug'),
        trailingSpaces: await names('mug  '),
        leadingSpace: await names(' mug'),
      };
    },
    correct: {
      plain: ['Blue Mug', 'Travel Mug'],
      trailingSpaces: ['Blue Mug', 'Travel Mug'],
      leadingSpace: ['Blue Mug', 'Travel Mug'],
    },
    buggy: {
      plain: ['Blue Mug', 'Travel Mug'],
      trailingSpaces: [],
      leadingSpace: ['Blue Mug', 'Travel Mug'],
    },
  },
  {
    report: 'An out-of-stock item can still be added to the cart',
    flag: 'out-of-stock-addable',
    run: async (agent) => {
      const products = (await agent.get('/api/products').expect(200)).body as ProductView[];
      const lamp = products.find((product) => product.id === 'desk-lamp');
      const response = await agent.post('/api/cart/items').send({ productId: 'desk-lamp' });
      return {
        shownAsInStock: lamp?.inStock,
        buttonOffered: lamp?.canAddToCart,
        addStatus: response.status,
        itemsInCart: (await cart(agent)).itemCount,
      };
    },
    correct: { shownAsInStock: false, buttonOffered: false, addStatus: 409, itemsInCart: 0 },
    buggy: { shownAsInStock: false, buttonOffered: true, addStatus: 201, itemsInCart: 1 },
  },
  {
    report: 'Cart is lost after a page refresh',
    flag: 'cart-lost-on-refresh',
    run: async (agent) => {
      await add(agent, 'blue-mug');
      const before = (await cart(agent)).itemCount;
      // A page refresh: the pages call /api/session again when they load.
      await agent.post('/api/session').expect(200);
      return { before, afterRefresh: (await cart(agent)).itemCount };
    },
    correct: { before: 1, afterRefresh: 1 },
    buggy: { before: 1, afterRefresh: 0 },
  },
  {
    // The false report. The shop is right, in every setup.
    report: 'FALSE REPORT: free shipping is not applied to an order of $50 or more',
    flag: null,
    run: async (agent) => {
      await add(agent, 'wireless-mouse'); // $25.00
      const atThreshold = await add(agent, 'wireless-mouse'); // $50.00
      return { subtotal: atThreshold.subtotalCents, shipping: atThreshold.shippingCents };
    },
    correct: { subtotal: 5000, shipping: 0 },
  },
];

const setups: { name: string; flags: BugFlag[] }[] = [
  { name: 'no bugs', flags: [] },
  ...BUG_FLAGS.map((flag) => ({ name: `only ${flag}`, flags: [flag] })),
];

describe.each(flows)('$report', (flow) => {
  it.each(setups)('shop with $name', async ({ flags }) => {
    const ownFlagIsOn = flow.flag !== null && flags.includes(flow.flag);
    const seen = await flow.run(await openShop(flags));
    expect(seen).toEqual(ownFlagIsOn ? flow.buggy : flow.correct);
  });
});

describe('the list of flows', () => {
  it('covers every planted bug exactly once, plus one false report', () => {
    const covered = flows.flatMap((flow) => (flow.flag === null ? [] : [flow.flag])).sort();
    expect(covered).toEqual([...BUG_FLAGS].sort());
    expect(flows.filter((flow) => flow.flag === null)).toHaveLength(1);
  });

  it('gives each bug a wrong result that really differs from the right one', () => {
    for (const flow of flows) {
      if (flow.flag !== null) expect(flow.buggy).not.toEqual(flow.correct);
    }
  });
});
