import { z } from 'zod';
import { BugIdSchema, RunIdSchema, type BugId } from '@reprolab/shared';

/**
 * Settings the runner reads from its environment.
 *
 * RUN_ID and BUG_ID come from the workflow inputs. The API address is a
 * repository variable and the secret is a GitHub secret. Neither of those two
 * is ever a workflow input, so nobody who can see an input can change them.
 */
const EnvSchema = z.object({
  RUN_ID: RunIdSchema,
  BUG_ID: BugIdSchema,
  API_BASE_URL: z.url(),
  RUNNER_CALLBACK_SECRET: z.string().min(32),
});

export interface RunnerEnv {
  runId: string;
  bugId: BugId;
  apiBaseUrl: string;
  secret: string;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function parseRunnerEnv(env: Record<string, string | undefined>): RunnerEnv {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Names only. A value could be the secret.
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid or missing runner settings: ${names.join(', ')}`);
  }
  const url = new URL(parsed.data.API_BASE_URL);
  // The signed callbacks carry run data. Send them over HTTPS only, except to
  // a server on this same machine during local development.
  if (url.protocol !== 'https:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new Error('Invalid or missing runner settings: API_BASE_URL (must be https)');
  }
  return {
    runId: parsed.data.RUN_ID,
    bugId: parsed.data.BUG_ID,
    apiBaseUrl: url.origin,
    secret: parsed.data.RUNNER_CALLBACK_SECRET,
  };
}
