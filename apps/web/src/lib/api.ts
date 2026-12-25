import {
  ApiErrorSchema,
  CreateRunResponseSchema,
  RunListSchema,
  RunViewSchema,
  type ApiErrorCode,
  type ArtifactType,
  type BugId,
  type RunList,
  type RunView,
} from '@reprolab/shared';

/**
 * Where the API lives. Set VITE_API_BASE_URL when building for production.
 * This is a public address, not a secret. Nothing secret may ever be put in a
 * VITE_ variable, because Vite copies those into the JavaScript everyone gets.
 */
const fromEnv: unknown = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL = (
  typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : 'http://localhost:10000'
).replace(/\/+$/, '');

export class ApiRequestError extends Error {
  constructor(
    readonly code: ApiErrorCode | 'network',
    message: string,
    readonly activeRunId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function toError(response: Response): Promise<ApiRequestError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await response.json());
    if (parsed.success) {
      return new ApiRequestError(parsed.data.error, parsed.data.message, parsed.data.activeRunId);
    }
  } catch {
    // Not JSON, for example an error page from the hosting provider.
  }
  return new ApiRequestError('internal', `The server answered with status ${String(response.status)}.`);
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE_URL}${path}`, init);
  } catch {
    throw new ApiRequestError('network', 'Could not reach the server.');
  }
}

/** True when the API and its database answer. Never throws. */
export async function checkHealth(timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Starts a run. The body is a bug id and nothing else. */
export async function createRun(bugId: BugId): Promise<string> {
  const response = await request('/api/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bugId }),
  });
  if (!response.ok) throw await toError(response);
  return CreateRunResponseSchema.parse(await response.json()).runId;
}

export async function fetchRun(runId: string): Promise<RunView> {
  const response = await request(`/api/runs/${runId}`, { cache: 'no-store' });
  if (!response.ok) throw await toError(response);
  return RunViewSchema.parse(await response.json());
}

/** One page of the run history. Pass `before` to get the next page. */
export async function listRuns(before: string | null): Promise<RunList> {
  const query = before === null ? '' : `?before=${encodeURIComponent(before)}`;
  const response = await request(`/api/runs${query}`, { cache: 'no-store' });
  if (!response.ok) throw await toError(response);
  return RunListSchema.parse(await response.json());
}

export function artifactUrl(runId: string, type: ArtifactType): string {
  return `${API_BASE_URL}/api/runs/${runId}/artifacts/${type}`;
}

export function eventsUrl(runId: string): string {
  return `${API_BASE_URL}/api/runs/${runId}/events`;
}

export function screenshotUrl(runId: string, stepNumber: number): string {
  return `${API_BASE_URL}/api/runs/${runId}/steps/${String(stepNumber)}/screenshot`;
}
