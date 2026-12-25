import { createHmac, timingSafeEqual } from 'node:crypto';
import { CALLBACK_MAX_SKEW_SECONDS } from './schemas.js';

/**
 * Signing for runner callbacks.
 *
 * The runner and the API share one secret. The runner signs every callback
 * and the API checks the signature. Without the secret nobody can forge a
 * step, a screenshot or a result.
 *
 * The signature covers three things joined together:
 *   timestamp . eventId . body
 * - the timestamp lets the API refuse old messages
 * - the event id lets the API refuse a message it has already seen
 * - the body means not one byte of the content can be changed
 */

export const HEADER_TIMESTAMP = 'x-repro-timestamp';
export const HEADER_EVENT_ID = 'x-repro-event-id';
export const HEADER_SIGNATURE = 'x-repro-signature';

const TIMESTAMP_PATTERN = /^\d{10}$/;
const EVENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

export interface SignInput {
  secret: string;
  /** Seconds since 1970, as a string of 10 digits. */
  timestamp: string;
  /** A fresh random UUID for every event. */
  eventId: string;
  /** The exact bytes that are sent as the request body. */
  body: string | Uint8Array;
}

export function signCallback({ secret, timestamp, eventId, body }: SignInput): string {
  return createHmac('sha256', secret)
    .update(`${timestamp}.${eventId}.`)
    .update(body)
    .digest('hex');
}

export interface VerifyInput {
  secret: string;
  timestamp: string | undefined;
  eventId: string | undefined;
  signature: string | undefined;
  body: string | Uint8Array;
  /** The server's clock, in seconds since 1970. */
  nowSeconds: number;
  maxSkewSeconds?: number;
}

export type VerifyResult =
  | { ok: true; eventId: string }
  | { ok: false; reason: 'bad_format' | 'stale' | 'bad_signature' };

export function verifyCallback(input: VerifyInput): VerifyResult {
  const { secret, timestamp, eventId, signature, body, nowSeconds } = input;
  const maxSkew = input.maxSkewSeconds ?? CALLBACK_MAX_SKEW_SECONDS;

  if (
    timestamp === undefined ||
    eventId === undefined ||
    signature === undefined ||
    !TIMESTAMP_PATTERN.test(timestamp) ||
    !EVENT_ID_PATTERN.test(eventId) ||
    !SIGNATURE_PATTERN.test(signature)
  ) {
    return { ok: false, reason: 'bad_format' };
  }

  // Check the signature before the clock. An attacker without the secret then
  // learns nothing about our clock from the answer.
  const expected = Buffer.from(signCallback({ secret, timestamp, eventId, body }), 'hex');
  const received = Buffer.from(signature, 'hex');
  // timingSafeEqual takes the same time whether the first or the last byte is
  // wrong. A plain === would leak how many leading bytes were right.
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { ok: false, reason: 'bad_signature' };
  }

  if (Math.abs(nowSeconds - Number(timestamp)) > maxSkew) {
    return { ok: false, reason: 'stale' };
  }

  return { ok: true, eventId };
}
