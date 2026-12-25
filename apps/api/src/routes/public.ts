import express, { Router } from 'express';
import mongoose from 'mongoose';
import {
  ArtifactTypeSchema,
  CreateRunRequestSchema,
  isFinalStatus,
  type RunView,
} from '@reprolab/shared';
import type { Config } from '../config.js';
import { param, sendError } from '../http.js';
import type { Logger } from '../logger.js';
import type { Dispatcher } from '../services/dispatcher.js';
import {
  createRun,
  failRun,
  hashIp,
  listRuns,
  loadArtifact,
  loadRunView,
  loadScreenshot,
  pruneOldRuns,
  recordDispatch,
} from '../services/runs.js';
import type { RunStream } from '../services/stream.js';

export interface PublicRouterDeps {
  config: Config;
  dispatcher: Dispatcher;
  stream: RunStream;
  logger: Logger;
  now: () => Date;
  /** How often an open stream re-reads the database and sends a heartbeat. */
  streamTickMs: number;
}

export function createPublicRouter(deps: PublicRouterDeps): Router {
  const { config, dispatcher, stream, logger, now, streamTickMs } = deps;
  const router = Router();

  // -- Health ---------------------------------------------------------------
  // The web app calls this first. On the free plan the first call can take
  // about a minute while the server wakes up.
  router.get('/health', async (_req, res) => {
    const database = await mongoose.connection.db
      ?.admin()
      .ping()
      .then(() => mongoose.connection.readyState === mongoose.ConnectionStates.connected)
      .catch(() => false);
    const ok = database === true;
    res.status(ok ? 200 : 503).json({ ok });
  });

  // -- Start a run ----------------------------------------------------------
  // A tiny body limit: the only valid body is {"bugId":"..."}.
  router.post('/runs', express.json({ limit: '1kb' }), async (req, res) => {
    const parsed = CreateRunRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'invalid_request', 'Send only a bugId from the list of planted bugs.');
      return;
    }

    const created = await createRun({
      bugId: parsed.data.bugId,
      ipHash: hashIp(req.ip ?? 'unknown', config.ipHashSalt),
      now: now(),
      limits: {
        perIpPerHour: config.ipHourlyRunLimit,
        reportsPerDay: config.dailyRunLimit,
        checksPerDay: config.dailyCheckLimit,
      },
    });

    if (!created.ok) {
      if (created.code === 'active_run') {
        sendError(res, 409, 'active_run', 'Another run is in progress. You can watch it live.', {
          activeRunId: created.activeRunId,
        });
        return;
      }
      res.setHeader('Retry-After', String(created.retryAfterSeconds));
      sendError(
        res,
        429,
        'rate_limited',
        created.code === 'ip_limit'
          ? 'You have started the maximum number of runs for this hour.'
          : 'The site has used its free runs for today. Please try again tomorrow.',
      );
      return;
    }

    try {
      const details = await dispatcher.dispatch({ runId: created.runId, bugId: parsed.data.bugId });
      await recordDispatch(created.runId, details);
    } catch (error) {
      logger.error('dispatch_failed', {
        runId: created.runId,
        reason: error instanceof Error ? error.message : 'unknown',
      });
      await failRun(created.runId, 'Could not start the GitHub Actions runner.', now());
      sendError(res, 502, 'dispatch_failed', 'Could not start the runner. Please try again later.');
      return;
    }

    logger.info('run_created', { runId: created.runId, bugId: parsed.data.bugId });
    res.status(201).json({ runId: created.runId });

    // Housekeeping after the answer is sent: keep only the newest runs.
    void pruneOldRuns().catch(() => undefined);
  });

  // -- Run history ----------------------------------------------------------
  router.get('/runs', async (req, res) => {
    const before = typeof req.query.before === 'string' ? req.query.before : null;
    const limit = Number(typeof req.query.limit === 'string' ? req.query.limit : 20);
    const list = await listRuns({
      before,
      limit: Number.isFinite(limit) ? Math.trunc(limit) : 20,
      now: now(),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(list);
  });

  // -- Read a run (also the polling fallback) -------------------------------
  router.get('/runs/:id', async (req, res) => {
    const view = await loadRunView(param(req.params.id), now());
    if (!view) {
      sendError(res, 404, 'not_found', 'Run not found.');
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(view);
  });

  // -- Live stream (Server-Sent Events) -------------------------------------
  // Every message is the whole current run, not a change. A lost, repeated or
  // late message therefore cannot leave the page in a wrong state, and a
  // reconnect needs no bookkeeping.
  router.get('/runs/:id/events', async (req, res) => {
    const runId = param(req.params.id);
    const first = await loadRunView(runId, now());
    if (!first) {
      sendError(res, 404, 'not_found', 'Run not found.');
      return;
    }

    let closed = false;
    // Read through a function. After an `await` the value may have changed,
    // and TypeScript would otherwise assume it is still what it was.
    const isClosed = (): boolean => closed;
    let lastSent = '';
    const cleanups: (() => void)[] = [];

    const close = (): void => {
      if (closed) return;
      closed = true;
      for (const cleanup of cleanups) cleanup();
      res.end();
    };

    const send = (view: RunView): void => {
      const data = JSON.stringify(view);
      if (data !== lastSent) {
        lastSent = data;
        res.write(`event: run\ndata: ${data}\n\n`);
      }
      if (isFinalStatus(view.status)) close();
    };

    const refresh = async (): Promise<void> => {
      if (isClosed()) return;
      try {
        const view = await loadRunView(runId, now());
        if (isClosed()) return;
        if (!view) {
          close();
          return;
        }
        send(view);
      } catch {
        // A database hiccup. The next tick tries again.
      }
    };

    const unsubscribe = stream.subscribe(runId, () => void refresh());
    if (!unsubscribe) {
      sendError(res, 503, 'too_many_streams', 'Too many live viewers. Falling back to polling.');
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Tells proxies not to hold the stream back in a buffer.
      'X-Accel-Buffering': 'no',
    });
    cleanups.push(unsubscribe);
    req.on('close', close);

    send(first);
    if (isClosed()) return;

    // The tick does two jobs. The comment line keeps proxies from closing a
    // quiet connection. The re-read means the page is right even if an
    // in-memory signal was missed, for example after a server restart.
    const timer = setInterval(() => {
      if (isClosed()) return;
      res.write(': ping\n\n');
      void refresh();
    }, streamTickMs);
    cleanups.push(() => {
      clearInterval(timer);
    });
  });

  // -- Screenshot -----------------------------------------------------------
  router.get('/runs/:id/steps/:number/screenshot', async (req, res) => {
    const number = Number(param(req.params.number));
    const image = await loadScreenshot(param(req.params.id), number);
    if (!image) {
      sendError(res, 404, 'not_found', 'Screenshot not found.');
      return;
    }
    // A step's screenshot never changes, so browsers may cache it for good.
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.type('image/jpeg').send(image);
  });

  // -- Video and logs -------------------------------------------------------
  router.get('/runs/:id/artifacts/:type', async (req, res) => {
    const type = ArtifactTypeSchema.safeParse(param(req.params.type));
    const artifact = type.success ? await loadArtifact(param(req.params.id), type.data) : null;
    if (!artifact) {
      sendError(res, 404, 'not_found', 'File not found.');
      return;
    }
    const { data, contentType } = artifact;
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Accept-Ranges', 'bytes');
    res.type(contentType);

    // Video players ask for a part of the file ("Range: bytes=0-"), and some
    // will not play at all unless that is answered properly.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') ?? '');
    if (range && (range[1] !== '' || range[2] !== '')) {
      const size = data.byteLength;
      const start = range[1] === '' ? Math.max(size - Number(range[2]), 0) : Number(range[1]);
      const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
      if (start > end || start >= size) {
        res.status(416).setHeader('Content-Range', `bytes */${String(size)}`).end();
        return;
      }
      res
        .status(206)
        .setHeader('Content-Range', `bytes ${String(start)}-${String(end)}/${String(size)}`)
        .send(data.subarray(start, end + 1));
      return;
    }
    res.send(data);
  });

  return router;
}
