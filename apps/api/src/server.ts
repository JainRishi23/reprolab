import mongoose from 'mongoose';
import { createApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { consoleLogger as logger } from './logger.js';
import { initModels } from './models.js';
import { createGithubDispatcher } from './services/dispatcher.js';

// Production entry point. Used on Render: `node apps/api/dist/server.js`.
async function main(): Promise<void> {
  const config = loadConfig(process.env);

  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 10_000 });
  await initModels();

  const app = createApp({
    config,
    dispatcher: createGithubDispatcher(config.github),
    logger,
  });

  // Render requires binding to 0.0.0.0 on the port it provides.
  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info('server_started', { port: config.port });
  });

  // Render sends SIGTERM before it stops or replaces the server.
  const shutdown = (): void => {
    logger.info('server_stopping');
    server.close(() => {
      void mongoose.disconnect().finally(() => process.exit(0));
    });
    // Open live streams keep the server from closing. Do not wait for them.
    server.closeAllConnections();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error: unknown) => {
  // A config error names the missing variables, never their values. For any
  // other error only the name is logged: a database driver message could
  // contain part of the connection string.
  logger.error('startup_failed', {
    name: error instanceof Error ? error.name : 'unknown',
    message: error instanceof ConfigError ? error.message : undefined,
  });
  process.exit(1);
});
