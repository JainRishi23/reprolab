import { randomUUID } from 'node:crypto';
import {
  ArtifactUploadSchema,
  RunnerEventSchema,
  type ArtifactUpload,
  type RunnerEvent,
} from '@reprolab/shared';
import {
  HEADER_EVENT_ID,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  signCallback,
} from '@reprolab/shared/hmac';

/**
 * Sends runner events to the API as signed callbacks.
 *
 * Each event gets one event id that is reused on every retry. If an earlier
 * attempt did reach the API but the answer was lost, the retry is recognised
 * as a duplicate instead of being applied twice.
 */

export type SendEvent = (event: RunnerEvent) => Promise<void>;
export type SendArtifact = (upload: ArtifactUpload) => Promise<void>;

export interface CallbackClient {
  send: SendEvent;
  sendArtifact: SendArtifact;
}

export class CallbackError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'CallbackError';
  }
}

export interface CallbackClientOptions {
  apiBaseUrl: string;
  secret: string;
  fetchFn?: typeof fetch;
  /** Milliseconds since 1970. */
  now?: () => number;
  newEventId?: () => string;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  timeoutMs?: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function createCallbackClient(options: CallbackClientOptions): CallbackClient {
  const { apiBaseUrl, secret } = options;
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;
  const newEventId = options.newEventId ?? randomUUID;
  const sleep = options.sleep ?? defaultSleep;
  const maxAttempts = options.maxAttempts ?? 5;
  const timeoutMs = options.timeoutMs ?? 15_000;

  /** Signs `body` and posts it, retrying when that can help. */
  const post = async (url: string, body: string, what: string): Promise<void> => {
      const eventId = newEventId();

      let lastProblem = 'no attempt was made';
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        // A fresh timestamp for each attempt, so a slow retry is not "too old".
        const timestamp = String(Math.floor(now() / 1000));
        const signature = signCallback({ secret, timestamp, eventId, body });

        let response: Response | null = null;
        try {
          response = await fetchFn(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [HEADER_TIMESTAMP]: timestamp,
              [HEADER_EVENT_ID]: eventId,
              [HEADER_SIGNATURE]: signature,
            },
            body,
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (error) {
          lastProblem = `network error (${error instanceof Error ? error.name : 'unknown'})`;
        }

        if (response) {
          if (response.ok) return;
          const code = await readErrorCode(response);
          // An earlier attempt got through. The work is done.
          if (response.status === 409 && code === 'duplicate_event') return;
          const retryable = response.status >= 500 || response.status === 429;
          if (!retryable) {
            // A 4xx will not get better by repeating it.
            throw new CallbackError(
              `The API rejected the ${what} (status ${String(response.status)}, ${code})`,
              response.status,
            );
          }
          lastProblem = `status ${String(response.status)}`;
        }

        // Wait 1s, 2s, 4s, 8s before the next attempt.
        if (attempt < maxAttempts) await sleep(1000 * 2 ** (attempt - 1));
      }

      throw new CallbackError(
        `Could not deliver the ${what} after ${String(maxAttempts)} attempts: ${lastProblem}`,
        null,
      );
  };

  return {
    // `async`, so a bad event is a rejected promise like any other failure.
    async send(event) {
      // Check our own event first. A bug here should fail loudly on the
      // runner, not as a confusing rejection from the API.
      const body = JSON.stringify(RunnerEventSchema.parse(event));
      await post(`${apiBaseUrl}/api/internal/runs/${event.runId}/events`, body, `${event.type} event`);
    },
    async sendArtifact(upload) {
      const body = JSON.stringify(ArtifactUploadSchema.parse(upload));
      await post(
        `${apiBaseUrl}/api/internal/runs/${upload.runId}/artifacts`,
        body,
        `${upload.artifactType} file`,
      );
    },
  };
}

async function readErrorCode(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      return typeof body.error === 'string' ? body.error : 'unknown';
    }
  } catch {
    // Not JSON. Fall through.
  }
  return 'unknown';
}
