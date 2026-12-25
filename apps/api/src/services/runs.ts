import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import {
  RUN_ID_PATTERN,
  RUN_STALE_AFTER_SECONDS,
  allowedFinalStatuses,
  isFinalStatus,
  type BugId,
  type RunView,
  type RunnerEvent,
  type StepView,
} from '@reprolab/shared';
import {
  RUN_RETENTION_MS,
  Run,
  Step,
  isDuplicateKeyError,
  type RunDoc,
  type StepDoc,
} from '../models.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID_PATTERN.test(value);
}

/** One-way hash of an IP. Lets us count runs per visitor without storing IPs. */
export function hashIp(ip: string, salt: string): string {
  return createHash('sha256').update(salt).update(ip).digest('hex');
}

function toStepView(step: StepDoc): StepView {
  return {
    number: step.number,
    action: step.action,
    reason: step.reason,
    observation: step.observation,
    url: step.url,
    hasScreenshot: step.hasScreenshot,
    createdAt: step.createdAt.toISOString(),
  };
}

/** Builds the public view. Note what is left out: the IP hash never leaves. */
function toRunView(run: RunDoc, steps: StepDoc[]): RunView {
  return {
    id: run._id.toString(),
    bugId: run.bugId,
    status: run.status,
    stage: run.stage,
    createdAt: run.createdAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    githubRunUrl: run.githubRunUrl,
    failureReason: run.failureReason,
    steps: steps.map(toStepView),
  };
}

// ---------------------------------------------------------------------------
// Stuck runs
// ---------------------------------------------------------------------------

/**
 * Marks runs as ERROR when the runner has been silent for too long.
 *
 * Without this, a crashed runner would leave a run "active" forever and block
 * every later visitor. It is called before reads and before new runs, so no
 * background timer is needed. That matters because the free server sleeps.
 */
export async function expireStaleRuns(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - RUN_STALE_AFTER_SECONDS * 1000);
  await Run.updateMany(
    { active: true, lastActivityAt: { $lt: cutoff } },
    {
      $set: {
        status: 'ERROR',
        stage: 'done',
        failureReason: 'The runner did not report back in time.',
        finishedAt: now,
      },
      $unset: { active: 1 },
    },
  );
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function loadRunView(runId: string, now: Date): Promise<RunView | null> {
  if (!isRunId(runId)) return null;
  await expireStaleRuns(now);
  const run = await Run.findById(runId).lean<RunDoc>();
  if (!run) return null;
  const steps = await Step.find({ runId: run._id }).sort({ number: 1 }).lean<StepDoc[]>();
  return toRunView(run, steps);
}

export async function loadScreenshot(runId: string, stepNumber: number): Promise<Buffer | null> {
  if (!isRunId(runId) || !Number.isInteger(stepNumber)) return null;
  const step = await Step.findOne({ runId: new Types.ObjectId(runId), number: stepNumber })
    .select('+screenshot')
    .lean<StepDoc>();
  if (!step?.screenshot) return null;
  // With lean(), binary data arrives as a BSON Binary, not a Node Buffer.
  const data: unknown = step.screenshot;
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'object' && data !== null && 'buffer' in data) {
    const inner = data.buffer;
    if (inner instanceof Uint8Array) return Buffer.from(inner);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Creating a run
// ---------------------------------------------------------------------------

export interface CreateRunInput {
  bugId: BugId;
  ipHash: string;
  now: Date;
  limits: { perIpPerHour: number; perDay: number };
}

export type CreateRunResult =
  | { ok: true; runId: string }
  | { ok: false; code: 'active_run'; activeRunId: string }
  | { ok: false; code: 'ip_limit' | 'daily_limit'; retryAfterSeconds: number };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export async function createRun(input: CreateRunInput): Promise<CreateRunResult> {
  const { bugId, ipHash, now, limits } = input;
  await expireStaleRuns(now);

  // 1. Only one run at a time. Tell the visitor which one, so they can watch.
  const active = await Run.findOne({ active: true }).select('_id').lean<Pick<RunDoc, '_id'>>();
  if (active) return { ok: false, code: 'active_run', activeRunId: active._id.toString() };

  // 2. Limits are counted from stored runs, not from memory. The free server
  //    restarts and sleeps, and an in-memory counter would reset every time.
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const [byIp, byDay] = await Promise.all([
    Run.countDocuments({ ipHash, createdAt: { $gte: hourAgo } }),
    Run.countDocuments({ createdAt: { $gte: dayAgo } }),
  ]);
  if (byIp >= limits.perIpPerHour) {
    return { ok: false, code: 'ip_limit', retryAfterSeconds: HOUR_MS / 1000 };
  }
  if (byDay >= limits.perDay) {
    return { ok: false, code: 'daily_limit', retryAfterSeconds: HOUR_MS / 1000 };
  }

  // 3. Create it. Two requests can both pass step 1 at the same moment. The
  //    unique index on `active` makes the database refuse the second one.
  try {
    const run = await Run.create({
      bugId,
      status: 'QUEUED',
      stage: 'setup',
      active: true,
      ipHash,
      lastActivityAt: now,
      expiresAt: new Date(now.getTime() + RUN_RETENTION_MS),
      createdAt: now,
    });
    return { ok: true, runId: run._id.toString() };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const winner = await Run.findOne({ active: true }).select('_id').lean<Pick<RunDoc, '_id'>>();
    if (!winner) throw error;
    return { ok: false, code: 'active_run', activeRunId: winner._id.toString() };
  }
}

export async function recordDispatch(
  runId: string,
  details: { githubRunId: number | null; githubRunUrl: string | null },
): Promise<void> {
  await Run.updateOne({ _id: runId }, { $set: details });
}

export async function failRun(runId: string, reason: string, now: Date): Promise<void> {
  await Run.updateOne(
    { _id: runId, active: true },
    {
      $set: { status: 'ERROR', stage: 'done', failureReason: reason, finishedAt: now },
      $unset: { active: 1 },
    },
  );
}

// ---------------------------------------------------------------------------
// Applying a callback from the runner
// ---------------------------------------------------------------------------

export type ApplyEventResult =
  | { ok: true }
  | { ok: false; code: 'not_found' | 'run_finished' | 'status_not_allowed' };

export async function applyRunnerEvent(event: RunnerEvent, now: Date): Promise<ApplyEventResult> {
  const run = await Run.findById(event.runId).lean<RunDoc>();
  if (!run) return { ok: false, code: 'not_found' };
  // A finished run is frozen. A late or forged event cannot rewrite history.
  if (isFinalStatus(run.status)) return { ok: false, code: 'run_finished' };

  // Every update below also requires `active: true`, so an event that arrives
  // at the same instant as the final result cannot slip in after it.
  const stillActive = { _id: run._id, active: true };

  switch (event.type) {
    case 'stage': {
      const result = await Run.updateOne(stillActive, {
        $set: {
          status: 'RUNNING',
          stage: event.stage,
          startedAt: run.startedAt ?? now,
          lastActivityAt: now,
        },
      });
      return result.matchedCount === 1 ? { ok: true } : { ok: false, code: 'run_finished' };
    }

    case 'step': {
      const touched = await Run.updateOne(stillActive, {
        $set: { status: 'RUNNING', startedAt: run.startedAt ?? now, lastActivityAt: now },
      });
      if (touched.matchedCount !== 1) return { ok: false, code: 'run_finished' };
      const screenshot =
        event.screenshot === undefined ? undefined : Buffer.from(event.screenshot, 'base64');
      // $setOnInsert: the first report of a step number wins. A second report
      // of the same number changes nothing.
      await Step.updateOne(
        { runId: run._id, number: event.number },
        {
          $setOnInsert: {
            action: event.action,
            reason: event.reason,
            observation: event.observation,
            url: event.url,
            hasScreenshot: screenshot !== undefined,
            ...(screenshot === undefined ? {} : { screenshot }),
            expiresAt: run.expiresAt,
          },
        },
        { upsert: true },
      );
      return { ok: true };
    }

    case 'result': {
      if (!allowedFinalStatuses(run.bugId).includes(event.status)) {
        return { ok: false, code: 'status_not_allowed' };
      }
      const result = await Run.updateOne(stillActive, {
        $set: {
          status: event.status,
          stage: 'done',
          failureReason: event.failureReason ?? null,
          startedAt: run.startedAt ?? now,
          finishedAt: now,
          lastActivityAt: now,
        },
        $unset: { active: 1 },
      });
      return result.matchedCount === 1 ? { ok: true } : { ok: false, code: 'run_finished' };
    }
  }
}
