import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { build } from 'vite';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    shopMongoUri: string;
  }
}

const clientRoot = fileURLToPath(new URL('../../client', import.meta.url));

/**
 * Runs once before the shop tests:
 * - starts one in-memory MongoDB. Each test makes its own database on it,
 *   so every test gets a fresh shop.
 * - builds the shop pages, so the browser tests always run the current code.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const mongod = await MongoMemoryServer.create();
  project.provide('shopMongoUri', mongod.getUri());
  // Two test projects use this file. They must not both rebuild the pages at
  // the same moment, so the first build is shared.
  const shared = globalThis as { reprolabShopBuild?: Promise<unknown> };
  shared.reprolabShopBuild ??= build({ root: clientRoot, logLevel: 'error' });
  await shared.reprolabShopBuild;
  return async () => {
    await mongod.stop();
  };
}
