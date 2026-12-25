import { z } from 'zod';
import { BugIdSchema, type BugId } from './catalog.js';

// ---------------------------------------------------------------------------
// Limits. They live here so the runner and the API always agree on them.
// ---------------------------------------------------------------------------

/** The agent may take at most this many actions in one run. */
export const MAX_ACTIONS = 20;

/** A screenshot may be at most this many bytes after compression. */
export const MAX_SCREENSHOT_BYTES = 100_000;

/** The same limit, measured in base64 characters (4 characters per 3 bytes). */
export const MAX_SCREENSHOT_BASE64_CHARS = Math.ceil(MAX_SCREENSHOT_BYTES / 3) * 4;

/** A signed callback is rejected if its timestamp is further away than this. */
export const CALLBACK_MAX_SKEW_SECONDS = 300;

/** A run with no news from the runner for this long is marked as an error. */
export const RUN_STALE_AFTER_SECONDS = 15 * 60;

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
  // Stage 2 adds real bugs here: REPRODUCED, NOT_REPRODUCED, FLAKY, ERROR.
  const byBug: Record<BugId, readonly FinalStatus[]> = {
    smoke: ['SMOKE_OK', 'ERROR'],
  };
  return byBug[bugId];
}

export const RUN_STAGES = ['setup', 'planning', 'exploring', 'verifying', 'done'] as const;
export const RunStageSchema = z.enum(RUN_STAGES);
export type RunStage = z.infer<typeof RunStageSchema>;

/** A run id is a MongoDB ObjectId: exactly 24 lowercase hex characters. */
export const RUN_ID_PATTERN = /^[a-f0-9]{24}$/;
export const RunIdSchema = z.string().regex(RUN_ID_PATTERN);

// ---------------------------------------------------------------------------
// Public request: the only thing a visitor can send
// ---------------------------------------------------------------------------

/** `strictObject` rejects any extra key, so a visitor cannot smuggle in a URL. */
export const CreateRunRequestSchema = z.strictObject({
  bugId: BugIdSchema,
});
export type CreateRunRequest = z.infer<typeof CreateRunRequestSchema>;

// ---------------------------------------------------------------------------
// Actions. Stage 1 only needs `goto`. The other six arrive with the agent.
// ---------------------------------------------------------------------------

/**
 * A path inside the demo shop. It must start with exactly one slash.
 * "https://evil.example" and "//evil.example" are both rejected, so an action
 * can never point the browser at another site.
 */
export const SHOP_PATH_PATTERN = /^\/(?!\/)[^\s\\]*$/;

export const GotoActionSchema = z.strictObject({
  type: z.literal('goto'),
  path: z.string().max(200).regex(SHOP_PATH_PATTERN),
});

export const ActionSchema = z.discriminatedUnion('type', [GotoActionSchema]);
export type Action = z.infer<typeof ActionSchema>;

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
