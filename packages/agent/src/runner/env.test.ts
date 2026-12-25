import { describe, expect, it } from 'vitest';
import { parseRunnerEnv } from './env.js';

const valid = {
  RUN_ID: 'a'.repeat(24),
  BUG_ID: 'smoke',
  API_BASE_URL: 'https://api.example/',
  RUNNER_CALLBACK_SECRET: 'SECRET_VALUE_0123456789abcdef0123456789',
};

describe('parseRunnerEnv', () => {
  it('reads valid settings', () => {
    expect(parseRunnerEnv(valid)).toEqual({
      runId: valid.RUN_ID,
      bugId: 'smoke',
      apiBaseUrl: 'https://api.example',
      secret: valid.RUNNER_CALLBACK_SECRET,
    });
  });

  it.each([
    ['a run id with shell characters', { RUN_ID: '$(rm -rf /)' }],
    ['a run id of the wrong length', { RUN_ID: 'abc123' }],
    ['a bug id that is not in the list', { BUG_ID: 'smoke; curl evil.example' }],
    ['a missing secret', { RUNNER_CALLBACK_SECRET: undefined }],
    ['a short secret', { RUNNER_CALLBACK_SECRET: 'short' }],
    ['an API address that is not a URL', { API_BASE_URL: 'api.example' }],
  ])('rejects %s', (_name, override) => {
    expect(() => parseRunnerEnv({ ...valid, ...override })).toThrow('Invalid or missing');
  });

  it('refuses to send callbacks over plain http to another machine', () => {
    expect(() => parseRunnerEnv({ ...valid, API_BASE_URL: 'http://api.example' })).toThrow(
      'must be https',
    );
  });

  it.each(['http://localhost:10000', 'http://127.0.0.1:10000'])(
    'allows plain http to this machine for local development: %s',
    (url) => {
      expect(parseRunnerEnv({ ...valid, API_BASE_URL: url }).apiBaseUrl).toBe(url);
    },
  );

  it('never prints a value in the error', () => {
    let message = '';
    try {
      parseRunnerEnv({ ...valid, RUN_ID: 'bad', RUNNER_CALLBACK_SECRET: 'short-SECRET' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('RUN_ID');
    expect(message).toContain('RUNNER_CALLBACK_SECRET');
    expect(message).not.toContain('short-SECRET');
  });
});
