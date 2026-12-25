import { createCallbackClient } from './callback.js';
import { parseRunnerEnv } from './env.js';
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

  try {
    // Stage 1 knows one target. Stage 4 adds the agent for the planted bugs.
    await runSmoke({ runId: env.runId, send: client.send });
    console.log(`Run ${env.runId}: finished`);
  } catch (error) {
    const reason = describeError(error);
    console.error(`Run ${env.runId}: failed: ${reason}`);
    // Tell the API, so the visitor sees an error instead of waiting forever.
    await client
      .send({ type: 'result', runId: env.runId, status: 'ERROR', failureReason: reason })
      .catch((sendError: unknown) => {
        console.error(`Run ${env.runId}: could not report the failure: ${describeError(sendError)}`);
      });
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
