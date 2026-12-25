import { z } from 'zod';

/**
 * Every setting the API needs, read from environment variables.
 *
 * The API refuses to start if one is missing or malformed. Failing at startup
 * is much better than failing on the first visitor.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(10000),
  MONGODB_URI: z.string().min(1),
  /** The address of the web app. Only this origin may call the API from a browser. */
  WEB_ORIGIN: z.url(),
  /** Shared with the GitHub runner. Used to check callback signatures. */
  RUNNER_CALLBACK_SECRET: z.string().min(32),
  /** Fine-grained GitHub token: this repo only, Actions read and write. */
  GITHUB_TOKEN: z.string().min(1),
  /** "owner/name" */
  GITHUB_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  GITHUB_WORKFLOW_FILE: z.string().regex(/^[\w.-]+\.ya?ml$/).default('reproduce.yml'),
  GITHUB_REF: z.string().min(1).default('main'),
  /** Mixed into visitor IP hashes, so the stored hash cannot be reversed. */
  IP_HASH_SALT: z.string().min(16),
  /** Bug-report runs per day. Each one spends the AI model's daily budget. */
  DAILY_RUN_LIMIT: z.coerce.number().int().min(0).default(2),
  /** Deployment checks per day. They use no AI, so the limit is looser. */
  DAILY_CHECK_LIMIT: z.coerce.number().int().min(0).default(20),
  IP_HOURLY_RUN_LIMIT: z.coerce.number().int().min(0).default(2),
  /** How many proxies sit in front of the API. Needed to find the visitor's IP. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
});

export interface Config {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongodbUri: string;
  webOrigin: string;
  runnerCallbackSecret: string;
  github: {
    token: string;
    repo: string;
    workflowFile: string;
    ref: string;
  };
  ipHashSalt: string;
  dailyRunLimit: number;
  dailyCheckLimit: number;
  ipHourlyRunLimit: number;
  trustProxyHops: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Name the variables, never print their values. A value may be a secret.
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
    throw new ConfigError(`Invalid or missing environment variables: ${names.join(', ')}`);
  }
  const e = parsed.data;
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    mongodbUri: e.MONGODB_URI,
    // A browser sends its origin without a trailing slash.
    webOrigin: new URL(e.WEB_ORIGIN).origin,
    runnerCallbackSecret: e.RUNNER_CALLBACK_SECRET,
    github: {
      token: e.GITHUB_TOKEN,
      repo: e.GITHUB_REPO,
      workflowFile: e.GITHUB_WORKFLOW_FILE,
      ref: e.GITHUB_REF,
    },
    ipHashSalt: e.IP_HASH_SALT,
    dailyRunLimit: e.DAILY_RUN_LIMIT,
    dailyCheckLimit: e.DAILY_CHECK_LIMIT,
    ipHourlyRunLimit: e.IP_HOURLY_RUN_LIMIT,
    trustProxyHops: e.TRUST_PROXY_HOPS,
  };
}
