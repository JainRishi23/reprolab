import cors from 'cors';
import express, { type ErrorRequestHandler, type Express } from 'express';
import helmet from 'helmet';
import type { Config } from './config.js';
import { sendError } from './http.js';
import { consoleLogger, type Logger } from './logger.js';
import { createInternalRouter } from './routes/internal.js';
import { createPublicRouter } from './routes/public.js';
import type { Dispatcher } from './services/dispatcher.js';
import { RunStream } from './services/stream.js';

export interface AppDeps {
  config: Config;
  dispatcher: Dispatcher;
  stream?: RunStream;
  logger?: Logger;
  /** The clock. Tests pass their own so they can move time forward. */
  now?: () => Date;
  streamTickMs?: number;
}

/**
 * Builds the Express app. Everything it depends on is passed in, so tests can
 * swap GitHub for a fake and control the clock.
 */
export function createApp(deps: AppDeps): Express {
  const { config, dispatcher } = deps;
  const stream = deps.stream ?? new RunStream();
  const logger = deps.logger ?? consoleLogger;
  const now = deps.now ?? (() => new Date());
  const streamTickMs = deps.streamTickMs ?? 15_000;

  const app = express();
  app.disable('x-powered-by');
  // Render puts a proxy in front of the app. Without this, every visitor would
  // appear to have the proxy's IP and share one rate limit.
  app.set('trust proxy', config.trustProxyHops);

  app.use(
    helmet({
      // The web app lives on another origin and shows screenshots from here.
      // The default (same-origin) would make the browser block those images.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // Runner callbacks come from a server, not a browser, so no CORS here.
  app.use('/api/internal', createInternalRouter({ config, stream, logger, now }));

  // Browser routes. Only the web app's own origin may read the answers.
  app.use(
    '/api',
    cors({ origin: config.webOrigin, methods: ['GET', 'POST'], maxAge: 600 }),
    createPublicRouter({ config, dispatcher, stream, logger, now, streamTickMs }),
  );

  app.use((_req, res) => {
    sendError(res, 404, 'not_found', 'Not found.');
  });

  const onError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    // Body-parser errors carry a 4xx status: bad JSON (400), too large (413).
    const status =
      typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 500;
    if (status >= 400 && status < 500) {
      sendError(res, status, 'invalid_request', 'The request could not be read.');
      return;
    }
    logger.error('unhandled_error', {
      name: error instanceof Error ? error.name : 'unknown',
      message: error instanceof Error ? error.message : 'unknown',
    });
    sendError(res, 500, 'internal', 'Something went wrong.');
  };
  app.use(onError);

  return app;
}
