import express, { Router, type Request, type Response } from 'express';
import { ArtifactUploadSchema, RunnerEventSchema } from '@reprolab/shared';
import {
  HEADER_EVENT_ID,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  verifyCallback,
} from '@reprolab/shared/hmac';
import type { z } from 'zod';
import type { Config } from '../config.js';
import { param, sendError } from '../http.js';
import type { Logger } from '../logger.js';
import { SEEN_EVENT_RETENTION_MS, SeenEvent, isDuplicateKeyError } from '../models.js';
import { applyRunnerEvent, storeArtifact } from '../services/runs.js';
import type { RunStream } from '../services/stream.js';

export interface InternalRouterDeps {
  config: Config;
  stream: RunStream;
  logger: Logger;
  now: () => Date;
}

/**
 * Callbacks from the GitHub runner. This is the only way run data is written.
 *
 * Checks, in order. The cheap ones come first, and nothing touches the
 * database until the signature has been proven.
 *   1. signature is valid for these exact bytes
 *   2. timestamp is within 5 minutes
 *   3. body is valid JSON and matches the schema
 *   4. the run id in the signed body matches the run id in the URL
 *   5. the event id has not been seen before
 *   6. the run exists and is not finished
 */
export function createInternalRouter(deps: InternalRouterDeps): Router {
  const { config, stream, logger, now } = deps;
  const router = Router();

  /**
   * Checks 1 to 5, shared by both routes. Returns the parsed body and the
   * event id, or null after it has already sent the error response.
   */
  async function receive<T extends { runId: string }>(
    req: Request,
    res: Response,
    schema: z.ZodType<T>,
  ): Promise<{ body: T; eventId: string } | null> {
    const rawBody: unknown = req.body;
    if (!Buffer.isBuffer(rawBody)) {
      sendError(res, 400, 'invalid_request', 'Expected a JSON body.');
      return null;
    }

    const verdict = verifyCallback({
      secret: config.runnerCallbackSecret,
      timestamp: req.get(HEADER_TIMESTAMP),
      eventId: req.get(HEADER_EVENT_ID),
      signature: req.get(HEADER_SIGNATURE),
      body: rawBody,
      nowSeconds: Math.floor(now().getTime() / 1000),
    });
    if (!verdict.ok) {
      // The reason goes to our log only. The caller gets one generic answer.
      logger.warn('callback_rejected', { reason: verdict.reason });
      sendError(res, 401, 'unauthorized', 'Invalid signature.');
      return null;
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString('utf8'));
    } catch {
      sendError(res, 422, 'invalid_request', 'The body is not valid JSON.');
      return null;
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      sendError(res, 422, 'invalid_request', 'The body does not match the schema.');
      return null;
    }

    // The URL is not part of the signature, the body is. So the run id that
    // counts is the one in the body, and the URL must agree with it.
    if (parsed.data.runId !== param(req.params.id)) {
      sendError(res, 422, 'invalid_request', 'The run id in the URL and the body differ.');
      return null;
    }

    // Record the event id. The unique index makes this fail for a replay.
    try {
      await SeenEvent.create({
        eventId: verdict.eventId,
        expiresAt: new Date(now().getTime() + SEEN_EVENT_RETENTION_MS),
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      sendError(res, 409, 'duplicate_event', 'This event was already received.');
      return null;
    }
    return { body: parsed.data, eventId: verdict.eventId };
  }

  /** Runs the work. If WE fail, forget the event id so the runner's retry works. */
  async function apply<R>(eventId: string, work: () => Promise<R>): Promise<R> {
    try {
      return await work();
    } catch (error) {
      await SeenEvent.deleteOne({ eventId }).catch(() => undefined);
      throw error;
    }
  }

  function sendFailure(res: Response, code: string): void {
    if (code === 'not_found') {
      sendError(res, 404, 'not_found', 'Run not found.');
    } else if (code === 'run_finished') {
      sendError(res, 409, 'run_finished', 'This run has already finished.');
    } else {
      sendError(res, 422, 'invalid_request', 'That status is not allowed for this run.');
    }
  }

  // -- Events: stage, plan, step, result ------------------------------------
  router.post(
    '/runs/:id/events',
    // Keep the body as raw bytes. The signature is over the exact bytes sent;
    // parsing to JSON first and re-encoding could change them.
    express.raw({ type: 'application/json', limit: '200kb' }),
    async (req, res) => {
      const received = await receive(req, res, RunnerEventSchema);
      if (!received) return;
      const event = received.body;

      const result = await apply(received.eventId, () => applyRunnerEvent(event, now()));
      if (!result.ok) {
        sendFailure(res, result.code);
        return;
      }
      stream.publish(event.runId);
      logger.info('callback_applied', { runId: event.runId, type: event.type });
      res.json({ ok: true });
    },
  );

  // -- Artifacts: video and logs --------------------------------------------
  router.post(
    '/runs/:id/artifacts',
    // A 5 MB video is about 6.7 MB as base64.
    express.raw({ type: 'application/json', limit: '7mb' }),
    async (req, res) => {
      const received = await receive(req, res, ArtifactUploadSchema);
      if (!received) return;
      const upload = received.body;

      const result = await apply(received.eventId, () => storeArtifact(upload, now()));
      if (!result.ok) {
        sendFailure(res, result.code);
        return;
      }
      stream.publish(upload.runId);
      logger.info('artifact_stored', { runId: upload.runId, type: upload.artifactType });
      res.json({ ok: true });
    },
  );

  return router;
}
