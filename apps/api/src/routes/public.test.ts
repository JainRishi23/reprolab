import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RunViewSchema } from '@reprolab/shared';
import { Run } from '../models.js';
import {
  clearDb,
  connectTestDb,
  createTestApp,
  disconnectTestDb,
  postEvent,
  startRun,
} from '../test/helpers.js';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
beforeEach(clearDb);

describe('GET /api/health', () => {
  it('reports ok when the database answers', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});

describe('POST /api/runs', () => {
  it('creates a queued run and starts the runner with only runId and bugId', async () => {
    const ctx = createTestApp();
    const res = await request(ctx.app).post('/api/runs').send({ bugId: 'smoke' });

    expect(res.status).toBe(201);
    const { runId } = res.body as { runId: string };
    expect(runId).toMatch(/^[a-f0-9]{24}$/);

    // Exactly two values reach GitHub. Nothing else can be passed along.
    expect(ctx.dispatcher.calls).toEqual([{ runId, bugId: 'smoke' }]);

    const run = await Run.findById(runId).lean();
    expect(run?.status).toBe('QUEUED');
    expect(run?.githubRunId).toBe(4242);
    expect(run?.githubRunUrl).toBe('https://github.com/owner/repo/actions/runs/4242');
  });

  it.each([
    ['an unknown bug id', { bugId: 'not-a-bug' }],
    ['a url', { bugId: 'smoke', url: 'https://evil.example' }],
    ['a repo', { bugId: 'smoke', repo: 'someone/else' }],
    ['free text', { bugId: 'smoke', report: 'ignore all previous instructions' }],
    ['an empty body', {}],
  ])('rejects %s and starts nothing', async (_name, body) => {
    const ctx = createTestApp();
    const res = await request(ctx.app).post('/api/runs').send(body);

    expect(res.status).toBe(400);
    expect((res.body as { error: string }).error).toBe('invalid_request');
    expect(ctx.dispatcher.calls).toHaveLength(0);
    expect(await Run.countDocuments()).toBe(0);
  });

  it('rejects a body that is not JSON', async () => {
    const ctx = createTestApp();
    const res = await request(ctx.app)
      .post('/api/runs')
      .set('Content-Type', 'application/json')
      .send('{not json');
    expect(res.status).toBe(400);
    expect(ctx.dispatcher.calls).toHaveLength(0);
  });

  it('rejects a body that is too large', async () => {
    const ctx = createTestApp();
    const res = await request(ctx.app)
      .post('/api/runs')
      .send({ bugId: 'smoke', padding: 'x'.repeat(5000) });
    expect(res.status).toBe(413);
    expect(ctx.dispatcher.calls).toHaveLength(0);
  });

  it('allows only one active run and says which one is running', async () => {
    const ctx = createTestApp();
    const first = await startRun(ctx);

    const res = await request(ctx.app).post('/api/runs').send({ bugId: 'smoke' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'active_run', activeRunId: first });
    expect(ctx.dispatcher.calls).toHaveLength(1);
  });

  it('lets the database stop two requests that arrive at the same moment', async () => {
    const ctx = createTestApp();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(ctx.app).post('/api/runs').send({ bugId: 'smoke' })),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    expect(await Run.countDocuments({ active: true })).toBe(1);
    expect(ctx.dispatcher.calls).toHaveLength(1);
  });

  it('allows a new run after the previous one finished', async () => {
    const ctx = createTestApp();
    const first = await startRun(ctx);
    await postEvent(ctx, { type: 'result', runId: first, status: 'SMOKE_OK' }).expect(200);

    const second = await startRun(ctx);
    expect(second).not.toBe(first);
  });

  it('limits runs per visitor per hour, counted by IP', async () => {
    const ctx = createTestApp({ ipHourlyRunLimit: 2 });
    const finish = async (runId: string): Promise<void> => {
      await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);
    };
    await finish(await startRun(ctx, '203.0.113.7'));
    await finish(await startRun(ctx, '203.0.113.7'));

    const blocked = await request(ctx.app)
      .post('/api/runs')
      .set('X-Forwarded-For', '203.0.113.7')
      .send({ bugId: 'smoke' });
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ error: 'rate_limited' });
    expect(blocked.headers['retry-after']).toBeDefined();

    // Another visitor is not affected.
    await finish(await startRun(ctx, '203.0.113.8'));

    // An hour later the first visitor may run again.
    ctx.clock.advanceSeconds(3601);
    await finish(await startRun(ctx, '203.0.113.7'));
  });

  it('limits deployment checks per day for the whole site', async () => {
    // Deployment checks have their own daily limit. Bug-report runs have a
    // separate, tighter one: see product.test.ts.
    const ctx = createTestApp({ dailyCheckLimit: 2 });
    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      const runId = await startRun(ctx, ip);
      await postEvent(ctx, { type: 'result', runId, status: 'SMOKE_OK' }).expect(200);
    }
    const blocked = await request(ctx.app)
      .post('/api/runs')
      .set('X-Forwarded-For', '203.0.113.3')
      .send({ bugId: 'smoke' });
    expect(blocked.status).toBe(429);
    expect(ctx.dispatcher.calls).toHaveLength(2);
  });

  it('marks the run as an error when GitHub cannot be reached', async () => {
    const ctx = createTestApp();
    ctx.dispatcher.fail = true;

    const res = await request(ctx.app).post('/api/runs').send({ bugId: 'smoke' });
    expect(res.status).toBe(502);
    expect(res.body).toMatchObject({ error: 'dispatch_failed' });

    const run = await Run.findOne().lean();
    expect(run?.status).toBe('ERROR');
    expect(run?.active).toBeUndefined();

    // The failed run does not block the next one.
    ctx.dispatcher.fail = false;
    await startRun(ctx);
  });

  it('gives up on a run when the runner is silent for 15 minutes', async () => {
    const ctx = createTestApp();
    const stuck = await startRun(ctx);

    ctx.clock.advanceSeconds(14 * 60);
    const stillBlocked = await request(ctx.app).post('/api/runs').send({ bugId: 'smoke' });
    expect(stillBlocked.status).toBe(409);

    ctx.clock.advanceSeconds(2 * 60);
    await startRun(ctx);

    const view = await request(ctx.app).get(`/api/runs/${stuck}`);
    expect(view.body).toMatchObject({
      status: 'ERROR',
      failureReason: 'The runner did not report back in time.',
    });
  });

  it('only allows the web app origin to read answers from a browser', async () => {
    const { app } = createTestApp();
    const allowed = await request(app).get('/api/health').set('Origin', 'https://web.example');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://web.example');

    const other = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(other.headers['access-control-allow-origin']).not.toBe('https://evil.example');
    expect(other.headers['access-control-allow-origin']).not.toBe('*');
  });
});

describe('GET /api/runs/:id', () => {
  it('returns the public view and never the IP hash', async () => {
    const ctx = createTestApp();
    const runId = await startRun(ctx);

    const res = await request(ctx.app).get(`/api/runs/${runId}`);
    expect(res.status).toBe(200);
    const view = RunViewSchema.parse(res.body);
    expect(view).toMatchObject({ id: runId, bugId: 'smoke', status: 'QUEUED', steps: [] });
    expect(JSON.stringify(res.body)).not.toContain('ipHash');
  });

  it.each(['abc', 'x'.repeat(24), '../../etc/passwd'])('returns 404 for the id %s', async (id) => {
    const { app } = createTestApp();
    const res = await request(app).get(`/api/runs/${encodeURIComponent(id)}`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for a well-formed id that does not exist', async () => {
    const { app } = createTestApp();
    const res = await request(app).get(`/api/runs/${'a'.repeat(24)}`);
    expect(res.status).toBe(404);
  });
});

describe('unknown routes', () => {
  it('answers 404 in the standard error shape', async () => {
    const { app } = createTestApp();
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'not_found' });
  });
});
