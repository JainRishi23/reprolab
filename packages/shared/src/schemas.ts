import { z } from 'zod';
import { BugIdSchema, RunnableBugIdSchema, type BugId } from './catalog.js';
import {
  MAX_ACTIONS,
  MAX_SCREENSHOT_BASE64_CHARS,
  RUN_ID_PATTERN,
} from './limits.js';
import {
  AssertionSchema,
  TestOutcomeSchema,
  TestStepSchema,
  describeAssertion,
  describeStep,
} from './testSpec.js';

// ---------------------------------------------------------------------------
// Run status and stage
// ---------------------------------------------------------------------------

export const RUN_STATUSES = [
  'QUEUED',
  'RUNNING',
  'SMOKE_OK',
  'REPRODUCED',
  'NOT_REPRODUCED',
  'FLAKY',
  'ERROR',
] as const;
export const RunStatusSchema = z.enum(RUN_STATUSES);
export type RunStatus = z.infer<typeof RunStatusSchema>;

/** Statuses that end a run. Nothing may change a run after it reaches one. */
export const FINAL_STATUSES = [
  'SMOKE_OK',
  'REPRODUCED',
  'NOT_REPRODUCED',
  'FLAKY',
  'ERROR',
] as const satisfies readonly RunStatus[];
export const FinalStatusSchema = z.enum(FINAL_STATUSES);
export type FinalStatus = z.infer<typeof FinalStatusSchema>;

export function isFinalStatus(status: RunStatus): status is FinalStatus {
  return (FINAL_STATUSES as readonly RunStatus[]).includes(status);
}

/**
 * Which final statuses make sense for which target.
 *
 * The deployment check is not a bug reproduction, so it must never be
 * reported as REPRODUCED. A real bug run must never be reported as SMOKE_OK.
 */
export function allowedFinalStatuses(bugId: BugId): readonly FinalStatus[] {
  return bugId === 'smoke'
    ? ['SMOKE_OK', 'ERROR']
    : ['REPRODUCED', 'NOT_REPRODUCED', 'FLAKY', 'ERROR'];
}

export const RUN_STAGES = ['setup', 'planning', 'exploring', 'verifying', 'done'] as const;
export const RunStageSchema = z.enum(RUN_STAGES);
export type RunStage = z.infer<typeof RunStageSchema>;

export const RunIdSchema = z.string().regex(RUN_ID_PATTERN);

// ---------------------------------------------------------------------------
// Public request: the only thing a visitor can send
// ---------------------------------------------------------------------------

/** `strictObject` rejects any extra key, so a visitor cannot smuggle in a URL. */
export const CreateRunRequestSchema = z.strictObject({
  bugId: RunnableBugIdSchema,
});
export type CreateRunRequest = z.infer<typeof CreateRunRequestSchema>;

// ---------------------------------------------------------------------------
// Actions, as they are stored and shown
// ---------------------------------------------------------------------------

/**
 * One thing the agent did. The five browser steps are the same shapes as the
 * steps of a generated test: elements are named by a stable locator, never by
 * a short-lived reference. `finish` and `give_up` end a run.
 */
export const FinishActionSchema = z.strictObject({
  type: z.literal('finish'),
  assertion: AssertionSchema,
});
export const GiveUpActionSchema = z.strictObject({ type: z.literal('give_up') });

export const ActionSchema = z.discriminatedUnion('type', [
  ...TestStepSchema.options,
  FinishActionSchema,
  GiveUpActionSchema,
]);
export type Action = z.infer<typeof ActionSchema>;

/** One plain-English line for an action, for the timeline. */
export function describeAction(action: Action): string {
  switch (action.type) {
    case 'finish':
      return `finish: expect that ${describeAssertion(action.assertion)}`;
    case 'give_up':
      return 'give up';
    default:
      return describeStep(action);
  }
}

/** What the agent made of the bug report before it started. */
export const PlanSchema = z.object({
  steps: z.array(z.string().min(1).max(200)).min(1).max(10),
  expected: z.string().min(1).max(300),
  reported: z.string().min(1).max(300),
});
export type Plan = z.infer<typeof PlanSchema>;

// ---------------------------------------------------------------------------
// Runner events: what the GitHub runner sends back in signed callbacks
// ---------------------------------------------------------------------------

/** Stages the runner may announce. `done` is set by the API on the result. */
const AnnouncedStageSchema = z.enum(['setup', 'planning', 'exploring', 'verifying']);

export const StageEventSchema = z.strictObject({
  type: z.literal('stage'),
  runId: RunIdSchema,
  stage: AnnouncedStageSchema,
});

export const StepEventSchema = z.strictObject({
  type: z.literal('step'),
  runId: RunIdSchema,
  number: z.int().min(1).max(MAX_ACTIONS),
  action: ActionSchema,
  reason: z.string().max(300),
  observation: z.string().max(1000),
  url: z.string().max(500),
  /** A JPEG as base64. Optional, because a step can fail before the screenshot. */
  screenshot: z.base64().min(1).max(MAX_SCREENSHOT_BASE64_CHARS).optional(),
});

export const ResultEventSchema = z.strictObject({
  type: z.literal('result'),
  runId: RunIdSchema,
  status: FinalStatusSchema,
  failureReason: z.string().max(500).optional(),
  /** What each run of the generated test did. Three per mode. */
  bugOn: z.array(TestOutcomeSchema).max(5).optional(),
  bugOff: z.array(TestOutcomeSchema).max(5).optional(),
  /** The generated Playwright test file. */
  testCode: z.string().max(20_000).optional(),
});

export const RunnerEventSchema = z.discriminatedUnion('type', [
  StageEventSchema,
  StepEventSchema,
  ResultEventSchema,
]);
export type RunnerEvent = z.infer<typeof RunnerEventSchema>;

// ---------------------------------------------------------------------------
// What the API sends to the browser
// ---------------------------------------------------------------------------

export const StepViewSchema = z.object({
  number: z.int(),
  action: ActionSchema,
  reason: z.string(),
  observation: z.string(),
  url: z.string(),
  hasScreenshot: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type StepView = z.infer<typeof StepViewSchema>;

/**
 * Everything the browser needs to draw one run.
 *
 * The same shape is used for the live stream and for polling. Each message is
 * the whole current state, not a change. So a lost or repeated message can
 * never leave the page in a wrong state.
 */
export const RunViewSchema = z.object({
  id: RunIdSchema,
  bugId: BugIdSchema,
  status: RunStatusSchema,
  stage: RunStageSchema,
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  githubRunUrl: z.string().nullable(),
  failureReason: z.string().nullable(),
  steps: z.array(StepViewSchema),
});
export type RunView = z.infer<typeof RunViewSchema>;

export const CreateRunResponseSchema = z.object({
  runId: RunIdSchema,
});
export type CreateRunResponse = z.infer<typeof CreateRunResponseSchema>;

export const API_ERROR_CODES = [
  'invalid_request',
  'not_found',
  'active_run',
  'rate_limited',
  'dispatch_failed',
  'too_many_streams',
  'unauthorized',
  'duplicate_event',
  'run_finished',
  'internal',
] as const;

export const ApiErrorSchema = z.object({
  error: z.enum(API_ERROR_CODES),
  message: z.string(),
  /** Present with `active_run`, so the page can offer to watch that run. */
  activeRunId: RunIdSchema.optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ApiErrorCode = ApiError['error'];
