// Makes one recorded run WITHOUT an AI model, so the "Watch a recorded run"
// button has something to show before an API key exists.
//
//   npm run record-scripted-run
//
// What is real: the API, the signed callbacks, the shop, the browser, the
// generated test and the verification (3 runs with the bug on, 3 with it off).
// What is not: the choice of actions. A fixed script stands in for the model.
// The recording says so: its model is "scripted / scripted-not-an-ai", and the
// web app shows a "No AI was used in this run" notice on it.
//
// Replace it with a real one as soon as you can:
//   npm run export-run -- --api=<API address> --run=<id of a real run>
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { startDevServer } from '../apps/api/dist/devServer.js';
import { createScriptedProvider } from '../packages/agent/dist/llm/scripted.js';
import { createCallbackClient } from '../packages/agent/dist/runner/callback.js';
import { runReport } from '../packages/agent/dist/runner/report.js';
import { act, playTurns, ref, valueRef } from '../packages/agent/dist/test/scriptedBrain.js';
import { exportRun } from './lib/exportRun.mjs';

const REPORT = 'coupon-total';
const NAME = 'coupon-total-scripted';

// What a careful tester would do for the coupon report, one turn at a time.
// Like a real model, each turn reads the element ids from the page snapshot.
const plan = {
  steps: [
    'Add two products to the cart',
    'Open the cart',
    'Apply the coupon SAVE10',
    'Remove the coupon',
    'Check that the total is back to the full price',
  ],
  expected: 'After the coupon is removed, the total is the full price again.',
  reported: 'After the coupon is removed, the total still has the discount.',
};
const turns = [
  (p) => act({ type: 'click', ref: ref(p, 'button "Add Blue Mug to cart"') }, 'The report says to add items to the cart.'),
  (p) => act({ type: 'click', ref: ref(p, 'button "Add Travel Mug to cart"') }, 'A second item, so the cart has more than one.'),
  (p) => act({ type: 'click', ref: ref(p, 'link "Cart"') }, 'The coupon is applied on the cart page.'),
  (p) => act({ type: 'fill', ref: ref(p, 'textbox "Coupon code"'), text: 'SAVE10' }, 'The report names the coupon SAVE10.'),
  (p) => act({ type: 'click', ref: ref(p, 'button "Apply coupon"') }, 'Apply it, so it can then be removed.'),
  (p) => act({ type: 'click', ref: ref(p, 'button "Remove coupon"') }, 'The report says the bug shows after removing the coupon.'),
  (p) =>
    act(
      { type: 'finish', assertion: { ref: valueRef(p, 'Total'), matcher: 'toHaveText', expected: '$35.00' } },
      'Subtotal $30.00 plus $5.00 shipping should be $35.00, but the page shows $32.00.',
    ),
];

const api = await startDevServer({
  port: 0,
  webOrigin: 'http://localhost:5173',
  // Nothing is dispatched: this script runs the runner's code itself, below.
  dispatcher: () => ({ dispatch: () => Promise.resolve({ githubRunId: null, githubRunUrl: null }) }),
});
const mongod = await MongoMemoryServer.create();
const workDir = path.join(os.tmpdir(), `reprolab-record-${String(Date.now())}`);

try {
  // 1. Start a run through the public API, as a visitor would.
  const created = await fetch(`${api.url}/api/runs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bugId: REPORT }),
  });
  if (!created.ok) throw new Error(`Could not create the run (status ${String(created.status)}).`);
  const { runId } = await created.json();

  // 2. Run the runner's own code. It reports back through signed callbacks.
  const result = await runReport({
    runId,
    reportId: REPORT,
    client: createCallbackClient({ apiBaseUrl: api.url, secret: api.secret }),
    provider: createScriptedProvider(playTurns(turns, plan)),
    mongoUri: mongod.getUri(),
    workDir,
  });

  // 3. Save what the API now holds, exactly as a real run would be saved.
  const saved = await exportRun({ apiBase: api.url, runId, name: NAME });
  console.log(`\nResult: ${result.status}. ${result.reason}`);
  console.log(`Recorded "${saved.name}": ${String(saved.files)} files, ${String(Math.round(saved.bytes / 1024))} KB`);
  console.log('This recording used a script, not an AI model. The web app labels it that way.');
} finally {
  await mongod.stop();
  await api.stop();
  await rm(workDir, { recursive: true, force: true });
}
