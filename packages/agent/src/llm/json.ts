import { z } from 'zod';
import { LlmInvalidOutputError, type LlmProvider, type LlmRequest } from './provider.js';

/** How many times a bad answer may be asked for again. */
export const MAX_JSON_RETRIES = 2;

/**
 * Pulls a JSON object out of a model's answer.
 * Models sometimes wrap JSON in a code fence or add a sentence around it.
 */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object found');
  return JSON.parse(text.slice(start, end + 1));
}

export interface AskJsonEvent {
  attempt: number;
  request: LlmRequest;
  responseText: string;
  /** Why the answer was rejected, or null when it was accepted. */
  problem: string | null;
  promptTokens?: number;
  completionTokens?: number;
}

export interface AskJsonOptions<T> {
  provider: LlmProvider;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxOutputTokens?: number;
  /** Called for every attempt, good or bad. Used to save the trace. */
  onAttempt?: (event: AskJsonEvent) => void;
}

/**
 * Asks the model for JSON and checks it against a Zod schema.
 *
 * The model's answer is never trusted. If it is not valid JSON, or does not
 * match the schema, the model is told what was wrong and asked again, at most
 * twice. After that the run stops: a model that cannot produce one valid
 * action is not going to reproduce a bug.
 */
export async function askJson<T>(options: AskJsonOptions<T>): Promise<T> {
  const { provider, system, schema, onAttempt } = options;
  let user = options.user;
  let lastProblem = '';

  for (let attempt = 1; attempt <= MAX_JSON_RETRIES + 1; attempt += 1) {
    const request: LlmRequest = {
      system,
      user,
      jsonSchema: z.toJSONSchema(schema),
      ...(options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens }),
    };
    const response = await provider.complete(request);
    const usage = {
      ...(response.promptTokens === undefined ? {} : { promptTokens: response.promptTokens }),
      ...(response.completionTokens === undefined
        ? {}
        : { completionTokens: response.completionTokens }),
    };

    let problem: string;
    try {
      const parsed = schema.safeParse(extractJson(response.text));
      if (parsed.success) {
        onAttempt?.({ attempt, request, responseText: response.text, problem: null, ...usage });
        return parsed.data;
      }
      const issue = parsed.error.issues[0];
      problem = `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'does not match the format'}`;
    } catch {
      problem = 'the reply was not a JSON object';
    }

    lastProblem = problem.slice(0, 200);
    onAttempt?.({ attempt, request, responseText: response.text, problem: lastProblem, ...usage });
    // Tell the model what was wrong. Its bad reply is not repeated back.
    user = `${options.user}\n\nYour previous reply was rejected (${lastProblem}). Reply with one JSON object in the required format and nothing else.`;
  }

  throw new LlmInvalidOutputError(
    `The AI model gave an invalid answer ${String(MAX_JSON_RETRIES + 1)} times in a row (${lastProblem}).`,
  );
}
