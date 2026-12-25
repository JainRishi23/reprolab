import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startDevServer } from './devServer.js';
import { consoleLogger as logger } from './logger.js';

/**
 * Local development only: `npm run dev`.
 *
 * Starts the API with an in-memory database. Instead of asking GitHub to
 * start the runner, it starts the same runner script as a child process on
 * this computer. Any LLM settings in your terminal are passed on to it.
 */
const PORT = 10000;

// The web app normally runs on port 5173. If that port is taken, start this
// with "--web-port=5174" and Vite with "--port 5174".
const webPortArg = process.argv.find((arg) => arg.startsWith('--web-port='));
const webPort = webPortArg ? Number(webPortArg.slice('--web-port='.length)) : 5173;
if (!Number.isInteger(webPort) || webPort < 1 || webPort > 65535) {
  throw new Error('--web-port must be a port number');
}

const runnerEntry = fileURLToPath(
  new URL('../../../packages/agent/dist/runner/main.js', import.meta.url),
);

async function main(): Promise<void> {
  const server = await startDevServer({
    port: PORT,
    webOrigin: `http://localhost:${String(webPort)}`,
    logger,
    dispatcher: ({ apiUrl, secret }) => ({
      dispatch({ runId, bugId }) {
        const child = spawn(process.execPath, [runnerEntry], {
          stdio: 'inherit',
          env: {
            ...process.env,
            RUN_ID: runId,
            BUG_ID: bugId,
            API_BASE_URL: apiUrl,
            RUNNER_CALLBACK_SECRET: secret,
          },
        });
        child.on('error', (error) => {
          logger.error('local_runner_failed', { name: error.name });
        });
        return Promise.resolve({ githubRunId: null, githubRunUrl: null });
      },
    }),
  });
  logger.info('dev_server_started', { url: `http://localhost:${String(PORT)}` });

  const shutdown = (): void => {
    void server.stop().finally(() => process.exit(0));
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
