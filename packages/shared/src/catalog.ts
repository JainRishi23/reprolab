import { z } from 'zod';

/**
 * The fixed list of things a visitor may ask ReproLab to run.
 *
 * Visitors send one of these ids and nothing else. There is no field for a
 * URL, a repo, code or free text, so there is nothing to inject.
 *
 * Nothing in this file says how a bug is planted. The id and the report are
 * public. Which server flag belongs to which id is known only to the runner.
 */
export const BUG_IDS = [
  'smoke',
  'coupon-total',
  'quantity-subtotal',
  'search-space',
  'out-of-stock-add',
  'cart-refresh',
  'free-shipping',
] as const;

export const BugIdSchema = z.enum(BUG_IDS);
export type BugId = z.infer<typeof BugIdSchema>;

/**
 * The ids the public API accepts right now.
 *
 * The bug reports are added here in Stage 5, when the deployed runner can
 * run them. Until then the live site only offers the deployment check.
 */
export const RUNNABLE_BUG_IDS = ['smoke'] as const satisfies readonly BugId[];
export const RunnableBugIdSchema = z.enum(RUNNABLE_BUG_IDS);

export interface Bug {
  readonly id: BugId;
  /** 'check' is the no-AI deployment check. 'report' is a bug report. */
  readonly kind: 'check' | 'report';
  readonly title: string;
  /** The plain-English report. This is the only text the agent is given. */
  readonly reportText: string;
}

export const BUG_CATALOG: readonly Bug[] = [
  {
    id: 'smoke',
    kind: 'check',
    title: 'Deployment check',
    reportText:
      'Open a simple page in a real browser on a GitHub Actions runner and send back a screenshot. No AI is used.',
  },
  {
    id: 'coupon-total',
    kind: 'report',
    title: 'Checkout total is wrong after I remove a coupon',
    reportText:
      'The checkout total is wrong after I remove a coupon. I added items to my cart, applied the coupon SAVE10, and then removed the coupon. The total did not go back to the full price.',
  },
  {
    id: 'quantity-subtotal',
    kind: 'report',
    title: 'Subtotal does not update when I change the quantity',
    reportText:
      'The subtotal does not update when I change the quantity. I added one item to my cart and changed its quantity from 1 to 3 on the cart page. The subtotal stayed the same.',
  },
  {
    id: 'search-space',
    kind: 'report',
    title: 'Search finds nothing if there is a space at the end',
    reportText:
      'Search finds nothing if there is a space at the end. Searching for "mug" works, but searching for "mug " with a space after it shows no products.',
  },
  {
    id: 'out-of-stock-add',
    kind: 'report',
    title: 'I can add an out-of-stock product to my cart',
    reportText:
      'I was able to add an out-of-stock product to my cart. The Desk Lamp is marked "Out of stock", but its Add to cart button still works.',
  },
  {
    id: 'cart-refresh',
    kind: 'report',
    title: 'My cart is empty after I refresh the page',
    reportText:
      'My cart is empty after I refresh the page. I added an item to my cart, refreshed the page, and the cart was empty.',
  },
  {
    id: 'free-shipping',
    kind: 'report',
    title: 'I was charged for shipping on an order of $50',
    reportText:
      'I was charged for shipping on an order of $50. The shop says shipping is free on orders of $50.00 or more. I had $50.00 of products in my cart and it still charged me $5.00 for shipping.',
  },
];

export function findBug(id: BugId): Bug {
  const bug = BUG_CATALOG.find((entry) => entry.id === id);
  if (!bug) throw new Error(`Unknown bug id: ${id}`);
  return bug;
}
