import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Run, SeenEvent, Step } from '../models.js';
import {
  clearDb,
  connectTestDb,
  createTestApp,
  disconnectTestDb,
  postEvent,
  postRaw,
  startRun,
  type TestContext,
} from '../test/helpers.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearDb);

// A tiny real JPEG header followed by filler, standing in for a screenshot.
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

function stepEvent(runId: string, number = 1): { runId: string } & Record<string, unknown> {
  return {
    type: 'step',
    runId,
    number,
    summary: 'open /',
    action: { type: 'goto', path: '/' },
    ok: true,
    reason: 'Open the page',
    observation: 'The page loaded',
    url: 'http://127.0.0.1:4173/',
    screenshot: jpegBytes.toString('base64'),
  };
}

async function runStatus(runId: string): Promise<string | undefined> {
  return (await Run.findById(runId).lean())?.status;
}

describe('runner callbacks: accepted', () => {
  let ctx: TestContext;
  let runId: string;
  beforeEach(async () => {
    ctx = createTestApp();
    runId = await startRun(ctx);
  });

  it('a stage event moves the run to RUNNING', async () => {
    await postEvent(ctx, { type: 'stage', runId, stage: 'exploring' }).expect(200);
    const run = await Run.findById(runId).lean();
    expect(run).toMatchObject({ status: 'RUNNING', stage: 'exploring', active: true });
    expect(run?.startedAt).toBeInstanceOf(Date);
  });

  it('a step event stores the step and its screenshot', async () => {
    await postEvent(ctx, stepEvent(runId)).expect(200);

    const view = await request(ctx.app).get(`/api/runs/${runId}`);
    expect(view.body).toMatchObject({
      status: 'RUNNING',
      steps: [
        {
          number: 1,
          summary: 'open /',
          action: { type: 'goto', path: '/' },
          ok: true,
          reason: 'Open the page',
          observation: 'The page loaded',
          hasScreenshot: true,
        },
      ],
    });
    // The view carries no image data. Images are fetched separately.
    expect(JSON.stringify(view.body)).not.toContain(jpegBytes.toString('base64'));

    const image = await request(ctx.app)
      .get(`/api/runs/${runId}/steps/1/screenshot`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          done(null, Buffer.concat(chunks));
        });
      });
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/jpeg');
    expect(image.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(image.body as Buffer, jpegBytes)).toBe(0);
  });

  it('returns 404 for a screenshot that does not exist', async () => {
    await request(ctx.app).get(`/api/runs/${runId}/steps/9/screenshot`).expect(404);
    await request(ctx.app).get(`/api/runs/${runId}/steps/abc/screenshot`).expect(404);
  });

  it('a result event ends the run and frees the slot', async () => {
    await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);
    const run = await Run.findById(runId).lean();
    expect(run).toMatchObject({ status: 'SMOKE_OK', stage: 'done' });
    expect(run?.active).toBeUndefined();
    expect(run?.finishedAt).toBeInstanceOf(Date);
  });

  it('keeps the first report of a step when the same number is sent twice', async () => {
    await postEvent(ctx, stepEvent(runId)).expect(200);
    await postEvent(ctx, { ...stepEvent(runId), observation: 'A different story' }).expect(200);

    const steps = await Step.find({ runId }).lean();
    expect(steps).toHaveLength(1);
    expect(steps[0]?.observation).toBe('The page loaded');
  });
});

describe('runner callbacks: rejected', () => {
  let ctx: TestContext;
  let runId: string;
  beforeEach(async () => {
    ctx = createTestApp();
    runId = await startRun(ctx);
  });

  const stage = (): { runId: string } & Record<string, unknown> => ({
    type: 'stage',
    runId,
    stage: 'exploring',
  });

  it('rejects a request with no signature headers', async () => {
    const res = await request(ctx.app)
      .post(`/api/internal/runs/${runId}/events`)
      .send(stage());
    expect(res.status).toBe(401);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a signature made with the wrong secret', async () => {
    await postEvent(ctx, stage(), { secret: 'wrong-secret-wrong-secret-wrong-secret' }).expect(401);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a body that was changed after signing', async () => {
    const forged = JSON.stringify({ type: 'result', runId, status: 'SMOKE_OK' });
    await postEvent(ctx, stage(), { sendBody: forged }).expect(401);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a correctly signed message that is older than 5 minutes', async () => {
    const old = String(ctx.clock.seconds - 301);
    await postEvent(ctx, stage(), { timestamp: old }).expect(401);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a correctly signed message dated in the future', async () => {
    const future = String(ctx.clock.seconds + 301);
    await postEvent(ctx, stage(), { timestamp: future }).expect(401);
  });

  it('does not say why a signature check failed', async () => {
    const res = await postEvent(ctx, stage(), { timestamp: String(ctx.clock.seconds - 9999) });
    expect(res.body).toEqual({ error: 'unauthorized', message: 'Invalid signature.' });
  });

  it('writes nothing to the database for an unsigned request', async () => {
    await postEvent(ctx, stage(), { secret: 'wrong-secret-wrong-secret-wrong-secret' }).expect(401);
    expect(await SeenEvent.countDocuments()).toBe(0);
  });

  it('rejects a replay of an event it has already accepted', async () => {
    const eventId = randomUUID();
    await postEvent(ctx, stepEvent(runId, 1), { eventId }).expect(200);

    const replay = await postEvent(ctx, stepEvent(runId, 1), { eventId });
    expect(replay.status).toBe(409);
    expect(replay.body).toMatchObject({ error: 'duplicate_event' });
    expect(await Step.countDocuments({ runId })).toBe(1);
  });

  it('rejects a signed event sent to a different run in the URL', async () => {
    const otherRun = 'b'.repeat(24);
    await postEvent(ctx, stage(), { urlRunId: otherRun }).expect(422);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a signed event for a run that does not exist', async () => {
    const missing = 'c'.repeat(24);
    await postEvent(ctx, { type: 'stage', runId: missing, stage: 'setup' }).expect(404);
  });

  it('rejects any event after the run has finished', async () => {
    await postEvent(ctx, { type: 'result', runId, status: 'ERROR', failureReason: 'x' }).expect(200);

    const late = await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ error: 'run_finished' });
    expect(await runStatus(runId)).toBe('ERROR');

    await postEvent(ctx, stepEvent(runId)).expect(409);
    expect(await Step.countDocuments({ runId })).toBe(0);
  });

  it('rejects a signed body that does not match the schema', async () => {
    await postEvent(ctx, { type: 'stage', runId, stage: 'party' }).expect(422);
    await postEvent(ctx, { type: 'unknown', runId }).expect(422);
    await postEvent(ctx, { ...stepEvent(runId), number: 21 }).expect(422);
    await postEvent(ctx, {
      ...stepEvent(runId),
      action: { type: 'goto', path: 'https://evil.example' },
    }).expect(422);
  });

  it('rejects a signed body that is not JSON', async () => {
    await postRaw(ctx, runId, '{this is not json').expect(422);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('does not let the deployment check claim that a bug was reproduced', async () => {
    await postEvent(ctx, { type: 'result', runId, status: 'REPRODUCED' }).expect(422);
    expect(await runStatus(runId)).toBe('QUEUED');
  });

  it('rejects a body larger than the limit', async () => {
    const huge = { ...stepEvent(runId), observation: 'x'.repeat(300_000) };
    await postEvent(ctx, huge).expect(413);
  });

  it('is not readable from a browser on another origin', async () => {
    const res = await postEvent(ctx, stage()).set('Origin', 'https://web.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
