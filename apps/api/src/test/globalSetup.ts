import { MongoMemoryServer } from 'mongodb-memory-server-core';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

/**
 * Starts one real MongoDB in memory for all API tests.
 *
 * The tests use a real database on purpose. The rules we care about (only one
 * active run, no duplicate events) are enforced by MongoDB unique indexes, and
 * a fake database would not prove that they work.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const mongod = await MongoMemoryServer.create();
  project.provide('mongoUri', mongod.getUri());
  return async () => {
    await mongod.stop();
  };
}
