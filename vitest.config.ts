import { defineConfig } from 'vitest/config';

// One test run for the whole repo. Each workspace is a "project", so a test
// name shows which part of the system it belongs to.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'shared',
          include: ['packages/shared/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'api',
          include: ['apps/api/src/**/*.test.ts'],
          environment: 'node',
          // One in-memory MongoDB is started for all API test files.
          globalSetup: ['apps/api/src/test/globalSetup.ts'],
          // The first run downloads a MongoDB binary, which can be slow.
          hookTimeout: 120_000,
          testTimeout: 20_000,
        },
      },
      {
        test: {
          name: 'agent',
          include: ['packages/agent/src/**/*.test.ts'],
          environment: 'node',
          // The verifier tests need a shop: an in-memory MongoDB and the pages.
          globalSetup: ['apps/demo-shop/src/test/globalSetup.ts'],
          hookTimeout: 120_000,
          // One verification is six real test runs in a real browser.
          testTimeout: 180_000,
        },
      },
      {
        test: {
          name: 'demo-shop',
          include: ['apps/demo-shop/src/**/*.test.ts'],
          environment: 'node',
          // Starts an in-memory MongoDB and builds the shop pages once.
          globalSetup: ['apps/demo-shop/src/test/globalSetup.ts'],
          hookTimeout: 120_000,
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.ts'],
          environment: 'node',
          // Vitest replaces stylesheets with nothing by default. The colour
          // contrast test reads the real one, so let that file through.
          css: { include: [/apps[\\/]web[\\/]src[\\/]index\.css/] },
        },
      },
    ],
  },
});
