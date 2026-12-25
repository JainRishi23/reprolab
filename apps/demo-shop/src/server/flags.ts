/**
 * The planted bugs.
 *
 * Each bug is switched on by a flag that the shop server reads once, when it
 * starts. Nothing in the pages and nothing in any request can turn a bug on
 * or off. The agent never sees these names: it gets a plain-English report
 * and the shop's address, and nothing else.
 */
export const BUG_FLAGS = [
  /** Bug 1: removing a coupon does not restore the total. */
  'coupon-not-restored',
  /** Bug 2: changing a quantity does not update the subtotal. */
  'quantity-subtotal-stale',
  /** Bug 3: search finds nothing when the text has trailing spaces. */
  'search-trailing-space',
  /** Bug 4: an out-of-stock item can still be added to the cart. */
  'out-of-stock-addable',
  /** Bug 5: the cart is lost after a page refresh. */
  'cart-lost-on-refresh',
] as const;

export type BugFlag = (typeof BUG_FLAGS)[number];

export type BugFlags = ReadonlySet<BugFlag>;

export const NO_BUGS: BugFlags = new Set<BugFlag>();

function isBugFlag(value: string): value is BugFlag {
  return (BUG_FLAGS as readonly string[]).includes(value);
}

/**
 * Reads a comma-separated list such as "coupon-not-restored".
 * An unknown name is an error. A typo must not silently mean "no bug",
 * because then a test would pass for the wrong reason.
 */
export function parseBugFlags(raw: string | undefined): BugFlags {
  const flags = new Set<BugFlag>();
  for (const part of (raw ?? '').split(',')) {
    const name = part.trim();
    if (name === '' || name === 'none') continue;
    if (!isBugFlag(name)) {
      throw new Error(`Unknown bug flag "${name}". Known flags: ${BUG_FLAGS.join(', ')}`);
    }
    flags.add(name);
  }
  return flags;
}
