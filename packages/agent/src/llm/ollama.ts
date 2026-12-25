import {
  LlmUnavailableError,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
} from './provider.js';

/**
 * Ollama: an LLM that runs on this computer. Free and with no rate limit,
 * but slower and usually less capable than a hosted model.
 * Request fields were checked against the Ollama API docs on 2026-12-25.
 */
export interface OllamaOptions {
  model: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface OllamaChatResponse {
  message?: { content?: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export function createOllamaProvider(options: OllamaOptions): LlmProvider {
  const { model } = options;
  const baseUrl = (options.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '');
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;

  return {
    name: 'ollama',
    model,
    async complete(request: LlmRequest): Promise<LlmResponse> {
      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.user },
            ],
            // Without this, Ollama answers as a stream of small pieces.
            stream: false,
            // Ollama can hold the model to a JSON Schema while it writes.
            format: request.jsonSchema ?? 'json',
            options: { temperature: 0, num_predict: request.maxOutputTokens ?? 1024 },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const name = error instanceof Error ? error.name : 'unknown';
        throw new LlmUnavailableError(
          `Could not reach Ollama at ${baseUrl} (${name}). Is it running?`,
        );
      }
      if (!response.ok) {
        throw new LlmUnavailableError(`Ollama answered with status ${String(response.status)}.`);
      }
      const body = (await response.json()) as OllamaChatResponse;
      return {
        text: body.message?.content ?? '',
        ...(body.prompt_eval_count === undefined ? {} : { promptTokens: body.prompt_eval_count }),
        ...(body.eval_count === undefined ? {} : { completionTokens: body.eval_count }),
      };
    },
  };
}
