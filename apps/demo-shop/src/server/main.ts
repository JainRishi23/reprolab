import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { parseBugFlags } from './flags.js';
import { startShop } from './shop.js';

/**
 * Runs the shop by hand:
 *
 *   npm run shop                                  (no bugs)
 *   npm run shop -- --bugs=coupon-not-restored    (one bug on)
 *
 * It uses an in-memory MongoDB, so nothing needs installing and every start
 * is a fresh shop. Set MONGODB_URI to use a real MongoDB server instead.
 */
async function main(): Promise<void> {
  const bugsArg = process.argv.find((arg) => arg.startsWith('--bugs='));
  const flags = parseBugFlags(bugsArg ? bugsArg.slice('--bugs='.length) : process.env.BUG_FLAGS);

  const port = Number(process.env.PORT ?? 4400);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be a port number');
  }

  const memoryServer =
    process.env.MONGODB_URI === undefined ? await MongoMemoryServer.create() : null;
  const mongoUri = process.env.MONGODB_URI ?? memoryServer?.getUri() ?? '';

  const shop = await startShop({ mongoUri, flags, port });
  const active = flags.size === 0 ? 'none' : [...flags].join(', ');
  console.log(`Demo shop running at http://localhost:${String(shop.port)}`);
  console.log(`Planted bugs switched on: ${active}`);

  const shutdown = (): void => {
    void shop
      .stop()
      .then(() => memoryServer?.stop())
      .finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'The shop could not start.');
  process.exit(1);
});
