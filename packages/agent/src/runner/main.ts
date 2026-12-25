import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { providerFromEnv } from '../llm/fromEnv.js';
import type { LlmProvider } from '../llm/provider.js';
import { createCallbackClient } from './callback.js';
import { parseRunnerEnv } from './env.js';
import { runReport } from './report.js';
import { runSmoke } from './smoke.js';

// Entry point on the GitHub runner: `node packages/agent/dist/runner/main.js`.

/** A short, safe reason for the UI. First line only, capped in length. */
function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Unknown error';
  return (message.split('\n')[0] ?? 'Unknown error').slice(0, 300);
}

async function main(): Promise<void> {
  const env = parseRunnerEnv(process.env);
  const client = createCallbackClient({ apiBaseUrl: env.apiBaseUrl, secret: env.secret });
  console.log(`Run ${env.runId}: starting "${env.bugId}"`);

  /** Tell the API, so the visitor sees an error instead of waiting forever. */
  const reportFailure = async (reason: string): Promise<void> => {
    console.error(`Run ${env.runId}: failed: ${reason}`);
    await client
      .send({ type: 'result', runId: env.runId, status: 'ERROR', failureReason: reason })
      .catch((sendError: unknown) => {
        console.error(`Run ${env.runId}: could not report the failure: ${describeError(sendError)}`);
      });
    process.exitCode = 1;
  };

  // The deployment check: no AI, no shop.
  if (env.bugId === 'smoke') {
    try {
      await runSmoke({ runId: env.runId, send: client.send });
      console.log(`Run ${env.runId}: finished`);
    } catch (error) {
      await reportFailure(describeError(error));
    }
    return;
  }

  // A bug report: the agent explores, then the verifier decides.
  let provider: LlmProvider;
  try {
    provider = providerFromEnv(process.env);
  } catch (error) {
    // The message names a missing setting. It never contains a value.
    await reportFailure(`The AI model is not set up on the runner. ${describeError(error)}`);
    return;
  }

  const mongod = await MongoMemoryServer.create();
  try {
    const result = await runReport({
      runId: env.runId,
      reportId: env.bugId,
      client,
      provider,
      mongoUri: mongod.getUri(),
      workDir: fileURLToPath(new URL(`../../.runs/${env.runId}`, import.meta.url)),
    });
    console.log(`Run ${env.runId}: finished with ${result.status}`);
    if (result.status === 'ERROR') process.exitCode = 1;
  } catch (error) {
    await reportFailure(describeError(error));
  } finally {
    await mongod.stop();
  }
}

main().catch((error: unknown) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
