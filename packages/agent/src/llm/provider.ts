/**
 * The one small interface every LLM sits behind.
 *
 * The agent only ever calls `complete`. Groq, Ollama and the scripted
 * stand-in used in tests all implement it, so swapping the model is a
 * setting, not a code change.
 */
export interface LlmRequest {
  system: string;
  user: string;
  /** A JSON Schema for the answer. Providers that support it enforce it. */
  jsonSchema?: object;
  maxOutputTokens?: number;
}

export interface LlmResponse {
  text: string;
  promptTokens?: number;
  completionTokens?: number;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}

/** The model could not be reached or kept refusing. The run ends as ERROR. */
export class LlmUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

/** The model answered, but not with valid JSON, even after the retries. */
export class LlmInvalidOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmInvalidOutputError';
  }
}

export type Sleep = (ms: number) => Promise<void>;

export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
