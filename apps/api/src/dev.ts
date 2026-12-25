import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { consoleLogger as logger } from './logger.js';
import { initModels } from './models.js';
import type { Dispatcher } from './services/dispatcher.js';

/**
 * Local development only: `npm run dev`.
 *
 * It needs no accounts and no secrets:
 * - the database is an in-memory MongoDB that vanishes when you stop it
 * - instead of asking GitHub to start the runner, it starts the same runner
 *   script as a child process on this computer
 * - the callback secret is random and lives only in memory
 *
 * The production entry point is server.ts. It never imports this file.
 */
const PORT = 10000;

// The web app normally runs on port 5173. If that port is taken, start this
// with "--web-port=5174" and Vite with "--port 5174".
const webPortArg = process.argv.find((arg) => arg.startsWith('--web-port='));
const webPort = webPortArg ? Number(webPortArg.slice('--web-port='.length)) : 5173;
if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) {
  throw new Error('--web-port must be a port number');
}
const WEB_ORIGIN = `http://localhost:${String(webPort)}`;

const runnerEntry = fileURLToPath(
  new URL('../../../packages/agent/dist/runner/main.js', import.meta.url),
);

async function main(): Promise<void> {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'reprolab_dev' });
  await initModels();

  const secret = randomBytes(32).toString('hex');

  const localDispatcher: Dispatcher = {
    dispatch({ runId, bugId }) {
      const child = spawn(process.execPath, [runnerEntry], {
        stdio: 'inherit',
        env: {
          ...process.env,
          RUN_ID: runId,
          BUG_ID: bugId,
          API_BASE_URL: `http://127.0.0.1:${String(PORT)}`,
          RUNNER_CALLBACK_SECRET: secret,
        },
      });
      child.on('error', (error) => {
        logger.error('local_runner_failed', { name: error.name });
      });
      return Promise.resolve({ githubRunId: null, githubRunUrl: null });
    },
  };

  const config: Config = {
    nodeEnv: 'development',
    port: PORT,
    mongodbUri: 'in-memory',
    webOrigin: WEB_ORIGIN,
    runnerCallbackSecret: secret,
    github: { token: 'unused', repo: 'local/local', workflowFile: 'reproduce.yml', ref: 'main' },
    ipHashSalt: randomBytes(16).toString('hex'),
    dailyRunLimit: 1000,
    dailyCheckLimit: 1000,
    ipHourlyRunLimit: 1000,
    trustProxyHops: 0,
  };

  const app = createApp({ config, dispatcher: localDispatcher, logger });
  const server = app.listen(PORT, '127.0.0.1', () => {
    logger.info('dev_server_started', { url: `http://localhost:${String(PORT)}` });
  });

  const shutdown = (): void => {
    server.closeAllConnections();
    server.close(() => {
      void mongoose
        .disconnect()
        .then(() => mongod.stop())
        .finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  logger.error('dev_startup_failed', {
    message: error instanceof Error ? error.message : 'unknown',
  });
  process.exit(1);
});
