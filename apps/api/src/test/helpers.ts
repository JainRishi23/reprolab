import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import {
  HEADER_EVENT_ID,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  signCallback,
} from '@reprolab/shared/hmac';
import { createApp } from '../app.js';
import type { Config } from '../config.js';
import { silentLogger } from '../logger.js';
import { Artifact, Run, SeenEvent, Step, initModels } from '../models.js';
import type { DispatchInput, DispatchResult, Dispatcher } from '../services/dispatcher.js';
import { RunStream } from '../services/stream.js';

export const TEST_SECRET = 'test-callback-secret-0123456789abcdef';

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: 'unused-in-tests',
    webOrigin: 'https://web.example',
    runnerCallbackSecret: TEST_SECRET,
    github: { token: 'unused', repo: 'owner/repo', workflowFile: 'reproduce.yml', ref: 'main' },
    ipHashSalt: 'test-salt-0123456789',
    dailyRunLimit: 100,
    dailyCheckLimit: 100,
    ipHourlyRunLimit: 100,
    trustProxyHops: 1,
    ...overrides,
  };
}

/** Stands in for GitHub. Records what it was asked to start. */
export class FakeDispatcher implements Dispatcher {
  calls: DispatchInput[] = [];
  fail = false;
  result: DispatchResult = {
    githubRunId: 4242,
    githubRunUrl: 'https://github.com/owner/repo/actions/runs/4242',
  };

  dispatch(input: DispatchInput): Promise<DispatchResult> {
    this.calls.push(input);
    if (this.fail) return Promise.reject(new Error('GitHub is down'));
    return Promise.resolve(this.result);
  }
}

/** A clock the test can move. It starts at the real time, see the note below. */
export class FakeClock {
  // Real "now", not a fixed date in the past: MongoDB deletes documents whose
  // expiresAt has passed, and a past date would make it delete test data.
  private current = Date.now();
  now = (): Date => new Date(this.current);
  advanceSeconds(seconds: number): void {
    this.current += seconds * 1000;
  }
  get seconds(): number {
    return Math.floor(this.current / 1000);
  }
}

export interface TestContext {
  app: Express;
  dispatcher: FakeDispatcher;
  clock: FakeClock;
  stream: RunStream;
  config: Config;
}

export function createTestApp(overrides: Partial<Config> = {}): TestContext {
  const dispatcher = new FakeDispatcher();
  const clock = new FakeClock();
  const stream = new RunStream();
  const config = testConfig(overrides);
  const app = createApp({
    config,
    dispatcher,
    stream,
    logger: silentLogger,
    now: clock.now,
    streamTickMs: 50,
  });
  return { app, dispatcher, clock, stream, config };
}

/** Each test file gets its own database, so files can run at the same time. */
export async function connectTestDb(): Promise<void> {
  await mongoose.connect(inject('mongoUri'), { dbName: `test_${randomUUID().slice(0, 8)}` });
  await initModels();
}

export async function disconnectTestDb(): Promise<void> {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export async function clearDb(): Promise<void> {
  await Promise.all([
    Run.deleteMany({}),
    Step.deleteMany({}),
    Artifact.deleteMany({}),
    SeenEvent.deleteMany({}),
  ]);
}

/** Starts a run through the public route, as a visitor would. */
export async function startRun(
  ctx: TestContext,
  ip = '203.0.113.1',
  bugId = 'smoke',
): Promise<string> {
  const res = await request(ctx.app).post('/api/runs').set('X-Forwarded-For', ip).send({ bugId });
  if (res.status !== 201) throw new Error(`startRun failed with status ${String(res.status)}`);
  return (res.body as { runId: string }).runId;
}

export interface SignOptions {
  secret?: string;
  timestamp?: string;
  eventId?: string;
  /** Send this body instead of the one that was signed. */
  sendBody?: string;
  /** Post to this run id in the URL instead of the event's own. */
  urlRunId?: string;
  /** "events" (the default) or "artifacts". */
  route?: 'events' | 'artifacts';
}

/** Signs the exact bytes of `body` and posts them, the way the runner does. */
export function postRaw(
  ctx: TestContext,
  urlRunId: string,
  body: string,
  options: SignOptions = {},
): request.Test {
  const timestamp = options.timestamp ?? String(ctx.clock.seconds);
  const eventId = options.eventId ?? randomUUID();
  const signature = signCallback({
    secret: options.secret ?? TEST_SECRET,
    timestamp,
    eventId,
    body,
  });
  return request(ctx.app)
    .post(`/api/internal/runs/${urlRunId}/${options.route ?? 'events'}`)
    .set('Content-Type', 'application/json')
    .set(HEADER_TIMESTAMP, timestamp)
    .set(HEADER_EVENT_ID, eventId)
    .set(HEADER_SIGNATURE, signature)
    .send(options.sendBody ?? body);
}

/** Sends one runner event as a signed callback. */
export function postEvent(
  ctx: TestContext,
  event: { runId: string } & Record<string, unknown>,
  options: SignOptions = {},
): request.Test {
  return postRaw(ctx, options.urlRunId ?? event.runId, JSON.stringify(event), options);
}
