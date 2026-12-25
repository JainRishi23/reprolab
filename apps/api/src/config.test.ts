import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const valid = {
  MONGODB_URI: 'mongodb+srv://user:PASSWORD_VALUE@cluster.example.mongodb.net/reprolab',
  WEB_ORIGIN: 'https://reprolab.example/',
  RUNNER_CALLBACK_SECRET: 'CALLBACK_SECRET_VALUE_0123456789abcdef',
  GITHUB_TOKEN: 'github_pat_TOKEN_VALUE',
  GITHUB_REPO: 'owner/repo',
  IP_HASH_SALT: 'SALT_VALUE_0123456789',
};

describe('loadConfig', () => {
  it('reads a valid environment and applies defaults', () => {
    const config = loadConfig(valid);
    expect(config.port).toBe(10000);
    expect(config.github).toEqual({
      token: 'github_pat_TOKEN_VALUE',
      repo: 'owner/repo',
      workflowFile: 'reproduce.yml',
      ref: 'main',
    });
    expect(config.dailyRunLimit).toBe(2);
    expect(config.dailyCheckLimit).toBe(20);
    expect(config.ipHourlyRunLimit).toBe(2);
    expect(config.trustProxyHops).toBe(1);
  });

  it('strips the trailing slash from the web origin, as browsers send it without one', () => {
    expect(loadConfig(valid).webOrigin).toBe('https://reprolab.example');
  });

  it('reads numbers from strings', () => {
    const config = loadConfig({ ...valid, PORT: '8080', DAILY_RUN_LIMIT: '20' });
    expect(config.port).toBe(8080);
    expect(config.dailyRunLimit).toBe(20);
  });

  it.each(Object.keys(valid))('refuses to start without %s', (name) => {
    const env: Record<string, string | undefined> = { ...valid, [name]: undefined };
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(name);
  });

  it('refuses a callback secret shorter than 32 characters', () => {
    expect(() => loadConfig({ ...valid, RUNNER_CALLBACK_SECRET: 'short' })).toThrow(
      'RUNNER_CALLBACK_SECRET',
    );
  });

  it('refuses a repo that is not "owner/name"', () => {
    expect(() => loadConfig({ ...valid, GITHUB_REPO: 'https://github.com/owner/repo' })).toThrow(
      'GITHUB_REPO',
    );
  });

  it('names the bad variables but never prints their values', () => {
    const env = { ...valid, RUNNER_CALLBACK_SECRET: 'tooshort-SECRET', PORT: 'not-a-number' };
    let message = '';
    try {
      loadConfig(env);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('RUNNER_CALLBACK_SECRET');
    expect(message).toContain('PORT');
    expect(message).not.toContain('tooshort-SECRET');
    expect(message).not.toContain('PASSWORD_VALUE');
    expect(message).not.toContain('TOKEN_VALUE');
  });
});
