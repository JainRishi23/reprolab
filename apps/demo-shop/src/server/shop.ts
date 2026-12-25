import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { createShopApp } from './app.js';
import { createShopDb, resetAndSeed, type ShopDb } from './db.js';
import { NO_BUGS, type BugFlags } from './flags.js';

/** Where `vite build client` puts the pages. */
export const DEFAULT_CLIENT_DIR = fileURLToPath(new URL('../../client/dist', import.meta.url));

export interface CreateShopOptions {
  /** A MongoDB server. The shop makes its own database on it. */
  mongoUri: string;
  flags?: BugFlags;
  /** Serve the built pages too. Off for API-only tests. */
  serveClient?: boolean;
  clientDir?: string;
}

export interface Shop {
  app: Express;
  db: ShopDb;
  flags: BugFlags;
  /** Deletes this shop's database and closes its connection. */
  close(): Promise<void>;
}

/**
 * Makes one fresh shop: its own new database, the fixed products, an empty
 * cart for everyone. Nothing is shared with any other shop.
 */
export async function createShop(options: CreateShopOptions): Promise<Shop> {
  const flags = options.flags ?? NO_BUGS;
  const dbName = `shop_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const connection = await mongoose
    .createConnection(options.mongoUri, { dbName, serverSelectionTimeoutMS: 10_000 })
    .asPromise();
  const db = createShopDb(connection);
  await resetAndSeed(db);

  let clientDir: string | undefined;
  if (options.serveClient === true) {
    clientDir = options.clientDir ?? DEFAULT_CLIENT_DIR;
    if (!existsSync(path.join(clientDir, 'index.html'))) {
      await connection.close();
      throw new Error(
        `The shop pages are not built (${clientDir}). Run: npm run build -w @reprolab/demo-shop`,
      );
    }
  }

  const app = createShopApp({ db, flags, ...(clientDir === undefined ? {} : { clientDir }) });

  return {
    app,
    db,
    flags,
    close: async () => {
      await connection.dropDatabase();
      await connection.close();
    },
  };
}

export interface StartShopOptions extends Omit<CreateShopOptions, 'serveClient'> {
  /** 0 (the default) picks any free port. */
  port?: number;
}

export interface RunningShop {
  /** For example "http://127.0.0.1:41233". The one address the agent may open. */
  origin: string;
  port: number;
  flags: BugFlags;
  stop(): Promise<void>;
}

/** Starts a fresh shop, pages included, on this machine only. */
export async function startShop(options: StartShopOptions): Promise<RunningShop> {
  const shop = await createShop({ ...options, serveClient: true });
  let server: Server;
  try {
    server = await new Promise<Server>((resolve, reject) => {
      // 127.0.0.1: reachable from this machine only, never from the network.
      const started = shop.app.listen(options.port ?? 0, '127.0.0.1');
      started.once('listening', () => {
        resolve(started);
      });
      started.once('error', reject);
    });
  } catch (error) {
    await shop.close();
    throw error;
  }
  const { port } = server.address() as AddressInfo;

  return {
    origin: `http://127.0.0.1:${String(port)}`,
    port,
    flags: shop.flags,
    stop: async () => {
      await new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      });
      await shop.close();
    },
  };
}
