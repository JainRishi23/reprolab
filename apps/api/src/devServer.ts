import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { silentLogger, type Logger } from './logger.js';
import { initModels } from './models.js';
import type { Dispatcher } from './services/dispatcher.js';

/**
 * A complete API on this computer, for development and for recording runs.
 *
 * It needs no accounts and no secrets: the database is an in-memory MongoDB
 * that vanishes when it stops, and the callback secret is random and lives
 * only in memory. The production entry point (server.ts) never imports this.
 */
export interface DevServerOptions {
  /** 0 picks any free port. */
  port: number;
  /** The web app's address, for CORS. */
  webOrigin: string;
  /** What "start the runner" does. Receives the secret the runner must sign with. */
  dispatcher: (context: { apiUrl: string; secret: string }) => Dispatcher;
  logger?: Logger;
}

export interface DevServer {
  url: string;
  secret: string;
  stop(): Promise<void>;
}

export async function startDevServer(options: DevServerOptions): Promise<DevServer> {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'reprolab_dev' });
  await initModels();

  const secret = randomBytes(32).toString('hex');
  const config: Config = {
    nodeEnv: 'development',
    port: options.port,
    mongodbUri: 'in-memory',
    webOrigin: options.webOrigin,
    runnerCallbackSecret: secret,
    github: { token: 'unused', repo: 'local/local', workflowFile: 'reproduce.yml', ref: 'main' },
    ipHashSalt: randomBytes(16).toString('hex'),
    dailyRunLimit: 1000,
    dailyCheckLimit: 1000,
    ipHourlyRunLimit: 1000,
    trustProxyHops: 0,
  };

  // The dispatcher needs the address, which is only known once listening.
  let apiUrl = '';
  const lazyDispatcher: Dispatcher = {
    dispatch: (input) => options.dispatcher({ apiUrl, secret }).dispatch(input),
  };
  const app = createApp({
    config,
    dispatcher: lazyDispatcher,
    logger: options.logger ?? silentLogger,
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const started = app.listen(options.port, '127.0.0.1');
    started.once('listening', () => {
      resolve(started);
    });
    started.once('error', reject);
  });
  apiUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

  return {
    url: apiUrl,
    secret,
    stop: async () => {
      await new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      });
      await mongoose.disconnect();
      await mongod.stop();
    },
  };
}
