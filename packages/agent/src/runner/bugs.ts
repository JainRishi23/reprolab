import type { BugFlag } from '@reprolab/demo-shop';
import type { BugId } from '@reprolab/shared';

/**
 * Which server flag plants which reported bug.
 *
 * This is the "answer key", and this file is its only home. It may be
 * imported by the runner, which starts the shop. A lint rule stops the agent
 * loop, the prompts and the verifier from importing it.
 *
 * `null` means no flag: the report is false and the shop is healthy.
 */
export type ReportId = Exclude<BugId, 'smoke'>;

export const FLAG_FOR_REPORT: Record<ReportId, BugFlag | null> = {
  'coupon-total': 'coupon-not-restored',
  'quantity-subtotal': 'quantity-subtotal-stale',
  'search-space': 'search-trailing-space',
  'out-of-stock-add': 'out-of-stock-addable',
  'cart-refresh': 'cart-lost-on-refresh',
  'free-shipping': null,
};
