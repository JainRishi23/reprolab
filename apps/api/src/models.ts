import { Schema, model, type Types } from 'mongoose';
import {
  BUG_IDS,
  RUN_STAGES,
  RUN_STATUSES,
  type Action,
  type BugId,
  type RunStage,
  type RunStatus,
} from '@reprolab/shared';

/** Run data is deleted this long after the run was created. */
export const RUN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** Seen event ids are kept this long. Far longer than the 5-minute window. */
export const SEEN_EVENT_RETENTION_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

export interface RunDoc {
  _id: Types.ObjectId;
  bugId: BugId;
  status: RunStatus;
  stage: RunStage;
  /**
   * `true` while the run is not finished, and removed when it ends.
   * A unique index on this field lets the database itself guarantee that
   * only one run is active at a time, even if two requests race.
   */
  active?: boolean;
  /** Salted hash of the visitor's IP. The raw IP is never stored. */
  ipHash: string;
  githubRunId: number | null;
  githubRunUrl: string | null;
  failureReason: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** When the API last heard anything about this run. Used to spot stuck runs. */
  lastActivityAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const runSchema = new Schema<RunDoc>(
  {
    bugId: { type: String, enum: BUG_IDS, required: true },
    status: { type: String, enum: RUN_STATUSES, required: true },
    stage: { type: String, enum: RUN_STAGES, required: true },
    active: { type: Boolean },
    ipHash: { type: String, required: true },
    githubRunId: { type: Number, default: null },
    githubRunUrl: { type: String, default: null },
    failureReason: { type: String, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    lastActivityAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// At most one document may have active: true.
runSchema.index({ active: 1 }, { unique: true, partialFilterExpression: { active: true } });
// MongoDB deletes the document once expiresAt has passed.
runSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// For the rate-limit counts.
runSchema.index({ ipHash: 1, createdAt: -1 });
runSchema.index({ createdAt: -1 });

export const Run = model<RunDoc>('Run', runSchema);

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

export interface StepDoc {
  _id: Types.ObjectId;
  runId: Types.ObjectId;
  number: number;
  action: Action;
  reason: string;
  observation: string;
  url: string;
  /** JPEG bytes. Not loaded unless a query asks for it. */
  screenshot?: Buffer;
  hasScreenshot: boolean;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const stepSchema = new Schema<StepDoc>(
  {
    runId: { type: Schema.Types.ObjectId, ref: 'Run', required: true },
    number: { type: Number, required: true },
    action: { type: Schema.Types.Mixed, required: true },
    reason: { type: String, default: '' },
    observation: { type: String, default: '' },
    url: { type: String, default: '' },
    screenshot: { type: Buffer, select: false },
    hasScreenshot: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// A run cannot have two steps with the same number.
stepSchema.index({ runId: 1, number: 1 }, { unique: true });
stepSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Step = model<StepDoc>('Step', stepSchema);

// ---------------------------------------------------------------------------
// SeenEvent: every callback event id we have accepted
// ---------------------------------------------------------------------------

export interface SeenEventDoc {
  _id: Types.ObjectId;
  eventId: string;
  expiresAt: Date;
}

const seenEventSchema = new Schema<SeenEventDoc>({
  eventId: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});

// The unique index is what rejects a replayed callback.
seenEventSchema.index({ eventId: 1 }, { unique: true });
seenEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SeenEvent = model<SeenEventDoc>('SeenEvent', seenEventSchema);

/** Builds every index and waits for it. Call once at startup. */
export async function initModels(): Promise<void> {
  await Promise.all([Run.init(), Step.init(), SeenEvent.init()]);
}

/** MongoDB's error code for "this would break a unique index". */
export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}
