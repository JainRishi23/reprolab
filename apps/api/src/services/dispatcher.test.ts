import { describe, expect, it } from 'vitest';
import { DispatchError, GITHUB_API_VERSION, createGithubDispatcher } from './dispatcher.js';

const TOKEN = 'github_pat_SECRET_VALUE_do_not_leak';
const runId = 'a'.repeat(24);

interface Captured {
  url: string;
  init: RequestInit;
  body: string;
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function dispatcherWith(response: () => Response | Promise<Response>): {
  captured: Captured[];
  dispatch: ReturnType<typeof createGithubDispatcher>['dispatch'];
} {
  const captured: Captured[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    captured.push({
      url: urlOf(input),
      init: init ?? {},
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return Promise.resolve(response());
  };
  const dispatcher = createGithubDispatcher({
    token: TOKEN,
    repo: 'owner/repo',
    workflowFile: 'reproduce.yml',
    ref: 'main',
    fetchFn,
  });
  return { captured, dispatch: dispatcher.dispatch };
}

describe('GitHub dispatcher', () => {
  it('calls the workflow dispatch endpoint with only runId and bugId as inputs', async () => {
    const { captured, dispatch } = dispatcherWith(() =>
      Response.json({
        workflow_run_id: 123,
        run_url: 'https://api.github.com/repos/owner/repo/actions/runs/123',
        html_url: 'https://github.com/owner/repo/actions/runs/123',
      }),
    );

    const result = await dispatch({ runId, bugId: 'smoke' });

    expect(captured).toHaveLength(1);
    const call = captured[0];
    expect(call?.url).toBe(
      'https://api.github.com/repos/owner/repo/actions/workflows/reproduce.yml/dispatches',
    );
    expect(call?.init.method).toBe('POST');
    expect(JSON.parse(call?.body ?? '')).toEqual({
      ref: 'main',
      inputs: { runId, bugId: 'smoke' },
    });
    const headers = new Headers(call?.init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(headers.get('x-github-api-version')).toBe(GITHUB_API_VERSION);

    expect(result).toEqual({
      githubRunId: 123,
      githubRunUrl: 'https://github.com/owner/repo/actions/runs/123',
    });
  });

  it('never puts the token in the request body', async () => {
    const { captured, dispatch } = dispatcherWith(() => new Response(null, { status: 204 }));
    await dispatch({ runId, bugId: 'smoke' });
    expect(captured[0]?.body).not.toContain(TOKEN);
  });

  it('accepts a 204 answer with no run details', async () => {
    const { dispatch } = dispatcherWith(() => new Response(null, { status: 204 }));
    expect(await dispatch({ runId, bugId: 'smoke' })).toEqual({
      githubRunId: null,
      githubRunUrl: null,
    });
  });

  it('ignores a run link that does not point at github.com', async () => {
    const { dispatch } = dispatcherWith(() =>
      Response.json({ workflow_run_id: 1, html_url: 'https://evil.example/phish' }),
    );
    expect(await dispatch({ runId, bugId: 'smoke' })).toEqual({
      githubRunId: null,
      githubRunUrl: null,
    });
  });

  it.each([401, 403, 404, 422, 500])('throws on status %s without leaking the token', async (status) => {
    const { dispatch } = dispatcherWith(
      () => new Response(JSON.stringify({ message: `bad token ${TOKEN}` }), { status }),
    );
    const error = await dispatch({ runId, bugId: 'smoke' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DispatchError);
    expect((error as Error).message).toContain(String(status));
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it('throws a clean error when the network fails', async () => {
    const { dispatch } = dispatcherWith(() => {
      throw new TypeError(`fetch failed for token ${TOKEN}`);
    });
    const error = await dispatch({ runId, bugId: 'smoke' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DispatchError);
    expect((error as Error).message).not.toContain(TOKEN);
  });
});
