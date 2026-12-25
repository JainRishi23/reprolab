import { z } from 'zod';
import { PRESS_KEYS, SHOP_PATH_PATTERN } from '@reprolab/shared';

/**
 * What the model is allowed to say. Everything it returns is checked against
 * these schemas before anything happens.
 *
 * These are the model-facing shapes: elements are named by the short-lived
 * ids from the page snapshot. After an action runs, it is stored in the
 * stable form from @reprolab/shared.
 */

const RefSchema = z.string().regex(/^[a-z]*\d{1,6}$/);

export const ASSERTION_MATCHERS = [
  'toHaveText',
  'toContainText',
  'toHaveValue',
  'toHaveCount',
  'toBeVisible',
  'toBeHidden',
  'toBeEnabled',
  'toBeDisabled',
] as const;

export const AgentAssertionSchema = z.object({
  ref: RefSchema,
  matcher: z.enum(ASSERTION_MATCHERS),
  expected: z.union([z.string().max(200), z.number()]).nullish(),
});
export type AgentAssertion = z.infer<typeof AgentAssertionSchema>;

/** The closed menu: exactly seven action types. */
export const AgentActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('goto'), path: z.string().max(200).regex(SHOP_PATH_PATTERN) }),
  z.object({ type: z.literal('click'), ref: RefSchema }),
  z.object({ type: z.literal('fill'), ref: RefSchema, text: z.string().max(200) }),
  z.object({ type: z.literal('select'), ref: RefSchema, value: z.string().min(1).max(100) }),
  z.object({ type: z.literal('press'), key: z.enum(PRESS_KEYS) }),
  z.object({ type: z.literal('finish'), assertion: AgentAssertionSchema }),
  z.object({ type: z.literal('give_up') }),
]);
export type AgentAction = z.infer<typeof AgentActionSchema>;

/** One turn: a short reason and exactly one action. */
export const DecisionSchema = z.object({
  reason: z.string().max(400).default(''),
  action: AgentActionSchema,
});
export type Decision = z.infer<typeof DecisionSchema>;
