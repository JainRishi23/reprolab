import { describe, expect, it } from 'vitest';
import { signCallback, verifyCallback, type VerifyInput } from './hmac.js';

const secret = 'test-secret-that-is-at-least-32-chars-long';
const timestamp = '1766534400';
const nowSeconds = 1766534400;
const eventId = '3f2b8c1e-9d4a-4e6b-8f1a-2c3d4e5f6a7b';
const body = JSON.stringify({ type: 'stage', stage: 'setup' });

function validInput(): VerifyInput {
  return {
    secret,
    timestamp,
    eventId,
    signature: signCallback({ secret, timestamp, eventId, body }),
    body,
    nowSeconds,
  };
}

describe('signCallback', () => {
  it('gives the same signature for the same input', () => {
    const a = signCallback({ secret, timestamp, eventId, body });
    const b = signCallback({ secret, timestamp, eventId, body });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('signs a string and the same bytes identically', () => {
    const fromString = signCallback({ secret, timestamp, eventId, body });
    const fromBytes = signCallback({ secret, timestamp, eventId, body: Buffer.from(body) });
    expect(fromBytes).toBe(fromString);
  });
});

describe('verifyCallback', () => {
  it('accepts a correctly signed message', () => {
    expect(verifyCallback(validInput())).toEqual({ ok: true, eventId });
  });

  it('rejects a changed body', () => {
    const result = verifyCallback({ ...validInput(), body: body.replace('setup', 'verifying') });
    expect(result).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a signature made with another secret', () => {
    const signature = signCallback({ secret: 'x'.repeat(40), timestamp, eventId, body });
    expect(verifyCallback({ ...validInput(), signature })).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  it('rejects a swapped event id, so one signature cannot be reused under a new id', () => {
    const result = verifyCallback({
      ...validInput(),
      eventId: '00000000-0000-4000-8000-000000000000',
    });
    expect(result).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a changed timestamp, so an old message cannot be made to look new', () => {
    const result = verifyCallback({ ...validInput(), timestamp: '1766534401' });
    expect(result).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('accepts a message at the edge of the allowed clock difference', () => {
    expect(verifyCallback({ ...validInput(), nowSeconds: nowSeconds + 300 }).ok).toBe(true);
    expect(verifyCallback({ ...validInput(), nowSeconds: nowSeconds - 300 }).ok).toBe(true);
  });

  it('rejects a correctly signed message that is too old', () => {
    expect(verifyCallback({ ...validInput(), nowSeconds: nowSeconds + 301 })).toEqual({
      ok: false,
      reason: 'stale',
    });
  });

  it('rejects a correctly signed message from too far in the future', () => {
    expect(verifyCallback({ ...validInput(), nowSeconds: nowSeconds - 301 })).toEqual({
      ok: false,
      reason: 'stale',
    });
  });

  it.each([
    ['missing timestamp', { timestamp: undefined }],
    ['missing event id', { eventId: undefined }],
    ['missing signature', { signature: undefined }],
    ['timestamp that is not 10 digits', { timestamp: '17665344' }],
    ['event id that is not a UUID', { eventId: 'not-a-uuid' }],
    ['signature that is too short', { signature: 'abcd' }],
    ['signature with non-hex characters', { signature: 'z'.repeat(64) }],
  ])('rejects a %s', (_name, override) => {
    expect(verifyCallback({ ...validInput(), ...override })).toEqual({
      ok: false,
      reason: 'bad_format',
    });
  });
});
