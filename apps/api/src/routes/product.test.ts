import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RunListSchema, RunViewSchema } from '@reprolab/shared';
import { Artifact, Run, Step } from '../models.js';
import { pruneOldRuns } from '../services/runs.js';
import {
  clearDb,
  connectTestDb,
  createTestApp,
  disconnectTestDb,
  postEvent,
  startRun,
  type TestContext,
} from '../test/helpers.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearDb);

const plan = {
  steps: ['Add two items', 'Apply SAVE10', 'Remove the coupon'],
  expected: 'The total goes back to $35.00.',
  reported: 'The total stays at $32.00.',
};

const base64 = (bytes: Buffer): string => bytes.toString('base64');
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 3)]);

const upload = (ctx: TestContext, runId: string, artifactType: string, data: Buffer) =>
  postEvent(ctx, { runId, artifactType, data: base64(data) }, { route: 'artifacts' });

const binary = (test: request.Test): request.Test =>
  test.buffer(true).parse((res, done) => {
    const chunks: Buffer[] = [];
    res.on('data', (chunk: Buffer) => chunks.push(chunk));
    res.on('end', () => {
      done(null, Buffer.concat(chunks));
    });
  });

describe('a bug-report run, as the runner reports it', () => {
  it('stores the plan, the model, each step, and the verifier\u2019s raw outcomes', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx, '203.0.113.1', 'coupon-total');

    await postEvent(ctx, { type: 'stage', runId, stage: 'planning' }).expect(200);
    await postEvent(ctx, {
      type: 'plan',
      runId,
      plan,
      llmProvider: 'groq',
      llmModel: 'openai/gpt-oss-120b',
    }).expect(200);
    await postEvent(ctx, {
      type: 'step',
      runId,
      number: 2,
      summary: 'click button "Add Blue Mug to cart"',
      action: {
        type: 'click',
        target: { by: 'role', role: 'button', name: 'Add Blue Mug to cart' },
      },
      ok: true,
      reason: 'The report says to add items.',
      observation: 'Clicked button "Add Blue Mug to cart".',
      url: '/',
    }).expect(200);
    await postEvent(ctx, {
      type: 'step',
      runId,
      number: 3,
      summary: 'click button "Add Desk Lamp to cart"',
      action: null,
      ok: false,
      reason: 'Try the sold-out item.',
      observation: 'The button is disabled, so it cannot be used.',
      url: '/',
    }).expect(200);
    await postEvent(ctx, {
      type: 'result',
      runId,
      status: 'REPRODUCED',
      failureReason: 'The test failed on its assertion 3 of 3 times with the bug on.',
      bugOn: ['assertion_fail', 'assertion_fail', 'assertion_fail'],
      bugOff: ['pass', 'pass', 'pass'],
      testCode: "import { test } from '@playwright/test';",
    }).expect(200);

    const view = RunViewSchema.parse((await request(ctx.app).get(`/api/runs/${runId}`)).body);
    expect(view).toMatchObject({
      bugId: 'coupon-total',
      status: 'REPRODUCED',
      plan,
      llm: { provider: 'groq', model: 'openai/gpt-oss-120b' },
      verification: {
        bugOn: ['assertion_fail', 'assertion_fail', 'assertion_fail'],
        bugOff: ['pass', 'pass', 'pass'],
        testCode: "import { test } from '@playwright/test';",
      },
    });
    expect(view.steps.map((step) => [step.number, step.ok, step.action?.type ?? null])).toEqual([
      [2, true, 'click'],
      [3, false, null],
    ]);
  });

  it('a bug-report run cannot end as a passed deployment check', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx, '203.0.113.1', 'coupon-total');
    await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(422);
    expect((await Run.findById(runId).lean())?.status).toBe('QUEUED');
  });

  it('has no plan, model or verification until the runner sends them', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx);
    const view = RunViewSchema.parse((await request(ctx.app).get(`/api/runs/${runId}`)).body);
    expect(view).toMatchObject({ plan: null, llm: null, verification: null, artifacts: [] });
  });
});

describe('artifacts: video and logs', () => {
  let ctx: TestContext;
  let runId: string;
  beforeEach(async () => {
    ctx = createTestApp();
    runId = await startRun(ctx, '203.0.113.1', 'coupon-total');
  });

  it('stores a video and serves it back, byte for byte, as video/webm', async () => {
    await upload(ctx, runId, 'video', webm).expect(200);

    const view = RunViewSchema.parse((await request(ctx.app).get(`/api/runs/${runId}`)).body);
    expect(view.artifacts).toEqual(['video']);

    const res = await binary(request(ctx.app).get(`/api/runs/${runId}/artifacts/video`));
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('video/webm');
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(res.body as Buffer, webm)).toBe(0);
  });

  it('answers a range request with just that part', async () => {
    await upload(ctx, runId, 'video', webm).expect(200);
    const res = await binary(
      request(ctx.app).get(`/api/runs/${runId}/artifacts/video`).set('Range', 'bytes=0-99'),
    );
    expect(res.status).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-99/${String(webm.byteLength)}`);
    expect(Buffer.compare(res.body as Buffer, webm.subarray(0, 100))).toBe(0);

    const tail = await binary(
      request(ctx.app).get(`/api/runs/${runId}/artifacts/video`).set('Range', 'bytes=5000-'),
    );
    expect(tail.status).toBe(206);
    expect((tail.body as Buffer).byteLength).toBe(webm.byteLength - 5000);

    const beyond = await request(ctx.app)
      .get(`/api/runs/${runId}/artifacts/video`)
      .set('Range', 'bytes=999999-');
    expect(beyond.status).toBe(416);
  });

  it('serves a log as JSON, never as a page', async () => {
    const log = Buffer.from(JSON.stringify([{ level: 'error', text: '<script>alert(1)</script>' }]));
    await upload(ctx, runId, 'console_log', log).expect(200);
    const res = await request(ctx.app).get(`/api/runs/${runId}/artifacts/console_log`);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toEqual([{ level: 'error', text: '<script>alert(1)</script>' }]);
  });

  it('keeps the first upload of a type and ignores a second', async () => {
    await upload(ctx, runId, 'video', webm).expect(200);
    await upload(ctx, runId, 'video', Buffer.from('something else')).expect(200);
    expect(await Artifact.countDocuments({ runId })).toBe(1);
    const res = await binary(request(ctx.app).get(`/api/runs/${runId}/artifacts/video`));
    expect((res.body as Buffer).byteLength).toBe(webm.byteLength);
  });

  it('rejects an upload without a valid signature', async () => {
    await postEvent(
      ctx,
      { runId, artifactType: 'video', data: base64(webm) },
      { route: 'artifacts', secret: 'wrong-secret-wrong-secret-wrong-secret' },
    ).expect(401);
    expect(await Artifact.countDocuments()).toBe(0);
  });

  it('rejects an unknown type, a log over its limit, and an upload for another run', async () => {
    await upload(ctx, runId, 'executable', webm).expect(422);
    await upload(ctx, runId, 'console_log', Buffer.alloc(250_000)).expect(422);
    await postEvent(
      ctx,
      { runId, artifactType: 'video', data: base64(webm) },
      { route: 'artifacts', urlRunId: 'b'.repeat(24) },
    ).expect(422);
    expect(await Artifact.countDocuments()).toBe(0);
  });

  it('rejects an upload after the run has finished', async () => {
    await postEvent(ctx, { type: 'result', runId, status: 'NOT_REPRODUCED' }).expect(200);
    await upload(ctx, runId, 'video', webm).expect(409);
  });

  it('answers 404 for a file that does not exist', async () => {
    await request(ctx.app).get(`/api/runs/${runId}/artifacts/video`).expect(404);
    await request(ctx.app).get(`/api/runs/${runId}/artifacts/passwords`).expect(404);
    await request(ctx.app).get(`/api/runs/nope/artifacts/video`).expect(404);
  });
});

describe('run history', () => {
  async function finishedRun(ctx: TestContext, ip: string, status = 'SMOKE_OK'): Promise<string> {
    const runId = await startRun(ctx, ip);
    await postEvent(ctx, { type: 'result', runId, status }).expect(200);
    ctx.clock.advanceSeconds(1);
    return runId;
  }

  it('lists runs newest first, without images or IP hashes', async () => {
    const ctx = createTestApp();
    const first = await finishedRun(ctx, '203.0.113.1');
    const second = await finishedRun(ctx, '203.0.113.2', 'ERROR');

    const res = await request(ctx.app).get('/api/runs');
    expect(res.status).toBe(200);
    const list = RunListSchema.parse(res.body);
    expect(list.runs.map((run) => [run.id, run.status])).toEqual([
      [second, 'ERROR'],
      [first, 'SMOKE_OK'],
    ]);
    expect(list.nextBefore).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain('ipHash');
  });

  it('counts the steps of each run', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx);
    for (const number of [1, 2, 3]) {
      await postEvent(ctx, {
        type: 'step',
        runId,
        number,
        summary: 'open /',
        action: { type: 'goto', path: '/' },
        ok: true,
        reason: '',
        observation: '',
        url: '/',
      }).expect(200);
    }
    const list = RunListSchema.parse((await request(ctx.app).get('/api/runs')).body);
    expect(list.runs[0]).toMatchObject({ id: runId, stepCount: 3 });
  });

  it('pages through the history with ?before=', async () => {
    const ctx = createTestApp();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) ids.push(await finishedRun(ctx, `203.0.113.${String(i + 1)}`));
    ids.reverse();

    const page1 = RunListSchema.parse((await request(ctx.app).get('/api/runs?limit=2')).body);
    expect(page1.runs.map((run) => run.id)).toEqual(ids.slice(0, 2));
    expect(page1.nextBefore).toBe(ids[1]);

    const page2 = RunListSchema.parse(
      (await request(ctx.app).get(`/api/runs?limit=2&before=${page1.nextBefore ?? ''}`)).body,
    );
    expect(page2.runs.map((run) => run.id)).toEqual(ids.slice(2, 4));

    const page3 = RunListSchema.parse(
      (await request(ctx.app).get(`/api/runs?limit=2&before=${page2.nextBefore ?? ''}`)).body,
    );
    expect(page3.runs.map((run) => run.id)).toEqual(ids.slice(4));
    expect(page3.nextBefore).toBeNull();
  });

  it('caps the page size and survives a bad query', async () => {
    const ctx = createTestApp();
    await finishedRun(ctx, '203.0.113.1');
    for (const query of ['?limit=9999', '?limit=abc', '?limit=-5', '?before=not-an-id']) {
      const res = await request(ctx.app).get(`/api/runs${query}`);
      expect(res.status).toBe(200);
      expect(RunListSchema.parse(res.body).runs).toHaveLength(1);
    }
  });

  it('is empty when there are no runs', async () => {
    const ctx = createTestApp();
    const list = RunListSchema.parse((await request(ctx.app).get('/api/runs')).body);
    expect(list).toEqual({ runs: [], nextBefore: null });
  });
});

describe('storage limits', () => {
  it('keeps only the newest runs and deletes the steps and files of the rest', async () => {
    const ctx = createTestApp();
    const ids: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      const runId = await startRun(ctx, `203.0.113.${String(i + 1)}`, 'coupon-total');
      await postEvent(ctx, {
        type: 'step',
        runId,
        number: 1,
        summary: 'open /',
        action: { type: 'goto', path: '/' },
        ok: true,
        reason: '',
        observation: '',
        url: '/',
      }).expect(200);
      await upload(ctx, runId, 'video', webm).expect(200);
      await postEvent(ctx, { type: 'result', runId, status: 'NOT_REPRODUCED' }).expect(200);
      ids.push(runId);
    }

    expect(await pruneOldRuns(2)).toBe(2);

    const left = (await Run.find().sort({ _id: 1 }).lean()).map((run) => run._id.toString());
    expect(left).toEqual(ids.slice(2));
    expect(await Step.countDocuments()).toBe(2);
    expect(await Artifact.countDocuments()).toBe(2);
    expect(await Step.countDocuments({ runId: ids[0] })).toBe(0);
  });

  it('never deletes the run that is in progress', async () => {
    const ctx = createTestApp();
    const active = await startRun(ctx);
    expect(await pruneOldRuns(0)).toBe(0);
    expect(await Run.countDocuments({ _id: active })).toBe(1);
  });
});

describe('daily limits', () => {
  const finish = async (ctx: TestContext, runId: string, status: string): Promise<void> => {
    await postEvent(ctx, { type: 'result', runId, status }).expect(200);
  };

  it('counts bug-report runs and deployment checks separately', async () => {
    const ctx = createTestApp({ dailyRunLimit: 1, dailyCheckLimit: 2 });

    await finish(ctx, await startRun(ctx, '203.0.113.1', 'coupon-total'), 'NOT_REPRODUCED');
    // The one report run for today is used up.
    const blocked = await request(ctx.app)
      .post('/api/runs')
      .set('X-Forwarded-For', '203.0.113.2')
      .send({ bugId: 'search-space' });
    expect(blocked.status).toBe(429);
    expect((blocked.body as { message: string }).message).toContain('today');

    // Deployment checks use no AI and still work.
    await finish(ctx, await startRun(ctx, '203.0.113.3', 'smoke'), 'SMOKE_OK');
    await finish(ctx, await startRun(ctx, '203.0.113.4', 'smoke'), 'SMOKE_OK');
    const checkBlocked = await request(ctx.app)
      .post('/api/runs')
      .set('X-Forwarded-For', '203.0.113.5')
      .send({ bugId: 'smoke' });
    expect(checkBlocked.status).toBe(429);

    // A day later both are available again.
    ctx.clock.advanceSeconds(24 * 60 * 60 + 1);
    await startRun(ctx, '203.0.113.6', 'search-space');
  });

  it('passes the chosen report id to the runner and nothing else', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx, '203.0.113.1', 'cart-refresh');
    expect(ctx.dispatcher.calls).toEqual([{ runId, bugId: 'cart-refresh' }]);
  });
});
