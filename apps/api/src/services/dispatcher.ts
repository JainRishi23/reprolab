import { z } from 'zod';
import type { BugId } from '@reprolab/shared';

/**
 * Starting the runner.
 *
 * The API never runs a browser itself. It asks GitHub Actions to start the
 * "reproduce" workflow and passes exactly two values: runId and bugId.
 * No secret and no visitor text ever goes into a workflow input.
 */

export interface DispatchInput {
  runId: string;
  bugId: BugId;
}

export interface DispatchResult {
  githubRunId: number | null;
  githubRunUrl: string | null;
}

export interface Dispatcher {
  dispatch(input: DispatchInput): Promise<DispatchResult>;
}

export class DispatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DispatchError';
  }
}

export interface GithubDispatcherOptions {
  token: string;
  /** "owner/name" */
  repo: string;
  workflowFile: string;
  ref: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/** Checked on 2026-12-24: the REST docs name this version for the endpoint. */
export const GITHUB_API_VERSION = '2026-03-10';

const DispatchResponseSchema = z.object({
  workflow_run_id: z.number().int().positive(),
  html_url: z.string().startsWith('https://github.com/').max(300),
});

const NO_RUN_DETAILS: DispatchResult = { githubRunId: null, githubRunUrl: null };

export function createGithubDispatcher(options: GithubDispatcherOptions): Dispatcher {
  const { token, repo, workflowFile, ref } = options;
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;

  return {
    async dispatch({ runId, bugId }) {
      let response: Response;
      try {
        response = await fetchFn(url, {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'User-Agent': 'reprolab-api',
            'X-GitHub-Api-Version': GITHUB_API_VERSION,
          },
          body: JSON.stringify({ ref, inputs: { runId, bugId } }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        // Only the error's name. Its message could echo request details.
        const name = error instanceof Error ? error.name : 'unknown error';
        throw new DispatchError(`Could not reach GitHub (${name})`);
      }

      if (!response.ok) {
        // The status code is enough to debug. The response body is not logged.
        throw new DispatchError(`GitHub refused the dispatch (status ${String(response.status)})`);
      }

      // The docs say 200 with the run id. Older API versions answered 204 with
      // no body. Both mean the workflow was started, so accept both.
      if (response.status === 204) return NO_RUN_DETAILS;
      const body: unknown = await response.json().catch(() => null);
      const parsed = DispatchResponseSchema.safeParse(body);
      if (!parsed.success) return NO_RUN_DETAILS;
      return {
        githubRunId: parsed.data.workflow_run_id,
        githubRunUrl: parsed.data.html_url,
      };
    },
  };
}
