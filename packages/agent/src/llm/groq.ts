import {
  LlmUnavailableError,
  realSleep,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type Sleep,
} from './provider.js';

/**
 * Groq, through its OpenAI-compatible chat endpoint.
 * Request fields were checked against the Groq API reference on 2026-12-25.
 *
 * The free plan is tight (requests and tokens per minute), so this provider
 * is careful with it in three ways:
 *   1. it keeps a minimum gap between requests
 *   2. it reads the "tokens left this minute" headers and waits when the
 *      next request would not fit
 *   3. on a 429 it waits for as long as the `retry-after` header says
 */
export interface GroqOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  /** Minimum time between two requests. 10 requests per minute = 6 seconds. */
  minIntervalMs?: number;
  /** Give up when the total time spent waiting on limits passes this. */
  maxTotalWaitMs?: number;
  maxAttempts?: number;
  fetchFn?: typeof fetch;
  sleep?: Sleep;
  now?: () => number;
}

interface ChatCompletion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** "7.66s", "2m59.56s" or "450ms" -> milliseconds. */
export function parseResetHeader(value: string | null): number | null {
  if (value === null) return null;
  const match = /^(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/.exec(value.trim());
  if (!match || match[0] === '') return null;
  const minutes = Number(match[1] ?? 0);
  const seconds = Number(match[2] ?? 0);
  const millis = Number(match[3] ?? 0);
  return Math.ceil(minutes * 60_000 + seconds * 1000 + millis);
}

/** A rough size: about four characters per token. Good enough for pacing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function createGroqProvider(options: GroqOptions): LlmProvider {
  const { apiKey, model } = options;
  const baseUrl = (options.baseUrl ?? 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const minIntervalMs = options.minIntervalMs ?? 6500;
  const maxTotalWaitMs = options.maxTotalWaitMs ?? 5 * 60_000;
  const maxAttempts = options.maxAttempts ?? 6;
  const fetchFn = options.fetchFn ?? fetch;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;

  let lastRequestAt = -Infinity;
  let tokensLeft: number | null = null;
  let tokensResetAt = 0;
  let waited = 0;

  const wait = async (ms: number): Promise<void> => {
    if (ms <= 0) return;
    if (waited + ms > maxTotalWaitMs) {
      throw new LlmUnavailableError(
        'The AI model is rate limited for longer than this run can wait.',
      );
    }
    waited += ms;
    await sleep(ms);
  };

  return {
    name: 'groq',
    model,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      const maxOutput = request.maxOutputTokens ?? 1024;
      const needed = estimateTokens(request.system + request.user) + maxOutput;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        // 1. Keep the minimum gap between requests.
        await wait(lastRequestAt + minIntervalMs - now());
        // 2. If the headers said this request will not fit, wait for the reset.
        if (tokensLeft !== null && tokensLeft < needed && now() < tokensResetAt) {
          await wait(tokensResetAt - now());
        }

        lastRequestAt = now();
        let response: Response;
        try {
          response = await fetchFn(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: request.system },
                { role: 'user', content: request.user },
              ],
              temperature: 0,
              max_completion_tokens: maxOutput,
              // JSON mode: the answer is always valid JSON. Whether it has the
              // right shape is checked afterwards with Zod.
              response_format: { type: 'json_object' },
              // The gpt-oss models think before answering. "low" keeps that
              // short, and the thinking is not sent back.
              ...(model.startsWith('openai/gpt-oss')
                ? { reasoning_effort: 'low', include_reasoning: false }
                : {}),
            }),
            signal: AbortSignal.timeout(60_000),
          });
        } catch (error) {
          if (attempt === maxAttempts) {
            // The name only. The message could repeat request details.
            const name = error instanceof Error ? error.name : 'unknown';
            throw new LlmUnavailableError(`Could not reach the AI model (${name}).`);
          }
          await wait(1000 * 2 ** (attempt - 1));
          continue;
        }

        const left = Number(response.headers.get('x-ratelimit-remaining-tokens'));
        const reset = parseResetHeader(response.headers.get('x-ratelimit-reset-tokens'));
        if (Number.isFinite(left) && reset !== null) {
          tokensLeft = left;
          tokensResetAt = now() + reset;
        }

        if (response.status === 429 || response.status >= 500) {
          if (attempt === maxAttempts) {
            throw new LlmUnavailableError(
              `The AI model kept answering with status ${String(response.status)}.`,
            );
          }
          // 3. Do what the server asks. Without the header, back off 2s, 4s, 8s...
          const retryAfter = Number(response.headers.get('retry-after'));
          await wait(
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.ceil(retryAfter * 1000)
              : 1000 * 2 ** attempt,
          );
          continue;
        }

        if (!response.ok) {
          // 400, 401, 403, 404, 413: repeating the request will not help.
          // The status is enough. The body is not passed on.
          throw new LlmUnavailableError(
            `The AI model refused the request (status ${String(response.status)}).`,
          );
        }

        const body = (await response.json()) as ChatCompletion;
        return {
          text: body.choices?.[0]?.message?.content ?? '',
          ...(body.usage?.prompt_tokens === undefined
            ? {}
            : { promptTokens: body.usage.prompt_tokens }),
          ...(body.usage?.completion_tokens === undefined
            ? {}
            : { completionTokens: body.usage.completion_tokens }),
        };
      }
      throw new LlmUnavailableError('The AI model could not be reached.');
    },
  };
}
