import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import {
  ARTIFACT_RULES,
  MAX_STORED_RUNS,
  RUN_ID_PATTERN,
  RUN_STALE_AFTER_SECONDS,
  allowedFinalStatuses,
  isFinalStatus,
  type ArtifactType,
  type ArtifactUpload,
  type BugId,
  type RunList,
  type RunSummary,
  type RunView,
  type RunnerEvent,
  type StepView,
} from '@reprolab/shared';
import {
  Artifact,
  RUN_RETENTION_MS,
  Run,
  Step,
  isDuplicateKeyError,
  type ArtifactDoc,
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

/** With lean(), binary data arrives as a BSON Binary, not a Node Buffer. */
function toBuffer(data: unknown): Buffer | null {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'object' && data !== null && 'buffer' in data) {
    const inner = data.buffer;
    if (inner instanceof Uint8Array) return Buffer.from(inner);
  }
  return null;
}

function toStepView(step: StepDoc): StepView {
  return {
    number: step.number,
    summary: step.summary,
    action: step.action,
    ok: step.ok,
    reason: step.reason,
    observation: step.observation,
    url: step.url,
    hasScreenshot: step.hasScreenshot,
    createdAt: step.createdAt.toISOString(),
  };
}

/** Builds the public view. Note what is left out: the IP hash never leaves. */
function toRunView(run: RunDoc, steps: StepDoc[], artifacts: ArtifactType[]): RunView {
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
    plan: run.plan,
    llm:
      run.llmProvider !== null && run.llmModel !== null
        ? { provider: run.llmProvider, model: run.llmModel }
        : null,
    verification:
      run.bugOn.length > 0 || run.bugOff.length > 0 || run.testCode !== null
        ? { bugOn: run.bugOn, bugOff: run.bugOff, testCode: run.testCode }
        : null,
    artifacts,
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
  const [steps, artifacts] = await Promise.all([
    Step.find({ runId: run._id }).sort({ number: 1 }).lean<StepDoc[]>(),
    Artifact.find({ runId: run._id }).select('type').lean<Pick<ArtifactDoc, 'type'>[]>(),
  ]);
  return toRunView(
    run,
    steps,
    artifacts.map((artifact) => artifact.type).sort(),
  );
}

export async function loadScreenshot(runId: string, stepNumber: number): Promise<Buffer | null> {
  if (!isRunId(runId) || !Number.isInteger(stepNumber)) return null;
  const step = await Step.findOne({ runId: new Types.ObjectId(runId), number: stepNumber })
    .select('+screenshot')
    .lean<StepDoc>();
  return toBuffer(step?.screenshot);
}

export async function loadArtifact(
  runId: string,
  type: ArtifactType,
): Promise<{ data: Buffer; contentType: string } | null> {
  if (!isRunId(runId)) return null;
  const artifact = await Artifact.findOne({ runId: new Types.ObjectId(runId), type })
    .select('+data')
    .lean<ArtifactDoc>();
  const data = toBuffer(artifact?.data);
  if (!artifact || !data) return null;
  return { data, contentType: artifact.contentType };
}

/** The run history, newest first, a page at a time. */
export async function listRuns(input: {
  before: string | null;
  limit: number;
  now: Date;
}): Promise<RunList> {
  await expireStaleRuns(input.now);
  const limit = Math.min(Math.max(input.limit, 1), 20);
  // ObjectIds grow with time, so "older than this id" pages through history.
  const filter = isRunId(input.before) ? { _id: { $lt: new Types.ObjectId(input.before) } } : {};
  const found = await Run.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean<RunDoc[]>();
  const page = found.slice(0, limit);

  const counts = await Step.aggregate<{ _id: Types.ObjectId; steps: number }>([
    { $match: { runId: { $in: page.map((run) => run._id) } } },
    { $group: { _id: '$runId', steps: { $sum: 1 } } },
  ]);
  const stepCount = new Map(counts.map((count) => [count._id.toString(), count.steps]));

  const runs: RunSummary[] = page.map((run) => ({
    id: run._id.toString(),
    bugId: run.bugId,
    status: run.status,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    llmModel: run.llmModel,
    stepCount: stepCount.get(run._id.toString()) ?? 0,
  }));
  return {
    runs,
    nextBefore: found.length > limit ? (runs.at(-1)?.id ?? null) : null,
  };
}

// ---------------------------------------------------------------------------
// Creating a run
// ---------------------------------------------------------------------------

export interface CreateRunInput {
  bugId: BugId;
  ipHash: string;
  now: Date;
  limits: {
    perIpPerHour: number;
    /** Bug-report runs per day. These spend the AI model's budget. */
    reportsPerDay: number;
    /** Deployment checks per day. No AI, so a looser limit. */
    checksPerDay: number;
  };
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
  const isCheck = bugId === 'smoke';
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const [byIp, byDay] = await Promise.all([
    Run.countDocuments({ ipHash, createdAt: { $gte: hourAgo } }),
    // Checks and reports have separate daily budgets.
    Run.countDocuments({
      createdAt: { $gte: dayAgo },
      bugId: isCheck ? 'smoke' : { $ne: 'smoke' },
    }),
  ]);
  if (byIp >= limits.perIpPerHour) {
    return { ok: false, code: 'ip_limit', retryAfterSeconds: HOUR_MS / 1000 };
  }
  if (byDay >= (isCheck ? limits.checksPerDay : limits.reportsPerDay)) {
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

/**
 * Keeps only the newest runs. The free database holds 512 MB, and one run
 * with screenshots and a video can be several MB.
 */
export async function pruneOldRuns(keep: number = MAX_STORED_RUNS): Promise<number> {
  const old = await Run.find({ active: { $ne: true } })
    .sort({ _id: -1 })
    .skip(keep)
    .select('_id')
    .lean<Pick<RunDoc, '_id'>[]>();
  if (old.length === 0) return 0;
  const ids = old.map((run) => run._id);
  await Promise.all([
    Step.deleteMany({ runId: { $in: ids } }),
    Artifact.deleteMany({ runId: { $in: ids } }),
  ]);
  await Run.deleteMany({ _id: { $in: ids } });
  return ids.length;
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
  const running = { status: 'RUNNING', startedAt: run.startedAt ?? now, lastActivityAt: now };
  const matched = (result: { matchedCount: number }): ApplyEventResult =>
    result.matchedCount === 1 ? { ok: true } : { ok: false, code: 'run_finished' };

  switch (event.type) {
    case 'stage':
      return matched(
        await Run.updateOne(stillActive, { $set: { ...running, stage: event.stage } }),
      );

    case 'plan':
      return matched(
        await Run.updateOne(stillActive, {
          $set: {
            ...running,
            plan: event.plan,
            llmProvider: event.llmProvider,
            llmModel: event.llmModel,
          },
        }),
      );

    case 'step': {
      const touched = await Run.updateOne(stillActive, { $set: running });
      if (touched.matchedCount !== 1) return { ok: false, code: 'run_finished' };
      const screenshot =
        event.screenshot === undefined ? undefined : Buffer.from(event.screenshot, 'base64');
      // $setOnInsert: the first report of a step number wins. A second report
      // of the same number changes nothing.
      await Step.updateOne(
        { runId: run._id, number: event.number },
        {
          $setOnInsert: {
            summary: event.summary,
            action: event.action,
            ok: event.ok,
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
      return matched(
        await Run.updateOne(stillActive, {
          $set: {
            status: event.status,
            stage: 'done',
            failureReason: event.failureReason ?? null,
            bugOn: event.bugOn ?? [],
            bugOff: event.bugOff ?? [],
            testCode: event.testCode ?? null,
            startedAt: run.startedAt ?? now,
            finishedAt: now,
            lastActivityAt: now,
          },
          $unset: { active: 1 },
        }),
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Storing an artifact from the runner
// ---------------------------------------------------------------------------

export type StoreArtifactResult =
  { ok: true } | { ok: false; code: 'not_found' | 'run_finished' };

export async function storeArtifact(upload: ArtifactUpload, now: Date): Promise<StoreArtifactResult> {
  const run = await Run.findById(upload.runId).lean<RunDoc>();
  if (!run) return { ok: false, code: 'not_found' };
  // Like events: nothing may be added to a finished run.
  if (isFinalStatus(run.status)) return { ok: false, code: 'run_finished' };

  const data = Buffer.from(upload.data, 'base64');
  // The content type is fixed by the artifact type. The uploader cannot
  // choose it, so a file can never be served as HTML or a script.
  const { contentType } = ARTIFACT_RULES[upload.artifactType];
  await Artifact.updateOne(
    { runId: run._id, type: upload.artifactType },
    { $setOnInsert: { size: data.byteLength, contentType, data, expiresAt: run.expiresAt } },
    { upsert: true },
  );
  await Run.updateOne({ _id: run._id, active: true }, { $set: { lastActivityAt: now } });
  return { ok: true };
}
