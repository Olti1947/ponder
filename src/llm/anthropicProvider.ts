import Anthropic from '@anthropic-ai/sdk';
import { CALL_TIMEOUT_MS, LLMProvider, ProviderFailure } from './provider';
import type { FetchFn } from './transport';
import { ANALYSIS_CALL, anthropicRequest, anthropicText, CallSpec, evaluationCall, SUMMARY_CALL } from './requests';

export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic';
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    /** The transport's fetch: VS Code's first, direct when it stalls (`transport.ts`). */
    fetch: FetchFn,
  ) {
    // One retry for a dropped connection or a 5xx; the next pause tries again anyway.
    this.client = new Anthropic({ apiKey, maxRetries: 1, timeout: CALL_TIMEOUT_MS, fetch });
  }

  analyze(prompt: string, signal: AbortSignal): Promise<string> {
    return this.call(ANALYSIS_CALL, prompt, signal);
  }

  evaluate(prompt: string, signal: AbortSignal, allowFullSolutions: boolean): Promise<string> {
    return this.call(evaluationCall(allowFullSolutions), prompt, signal);
  }

  summarize(prompt: string, signal: AbortSignal): Promise<string> {
    return this.call(SUMMARY_CALL, prompt, signal);
  }

  private async call(spec: CallSpec, prompt: string, signal: AbortSignal): Promise<string> {
    let message: Anthropic.Message;
    try {
      message = await this.client.messages.create(anthropicRequest(this.model, prompt, spec), { signal });
    } catch (err) {
      throw failure(err);
    }
    const reply = anthropicText(message);
    if ('error' in reply) throw new ProviderFailure('other', reply.error);
    return reply.text;
  }
}

function failure(err: unknown): ProviderFailure {
  // Most specific first: all of these extend APIError.
  // Ponder aborts only when VS Code shuts down; the SDK's own timeout is APIConnectionTimeoutError.
  if (err instanceof Anthropic.APIUserAbortError) return new ProviderFailure('cancelled', 'the call was cancelled');
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new ProviderFailure('timeout', 'Anthropic took too long to answer');
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new ProviderFailure('auth', 'Anthropic rejected the API key');
  }
  if (err instanceof Anthropic.NotFoundError) return new ProviderFailure('model', 'Anthropic doesn’t know that model');
  if (err instanceof Anthropic.RateLimitError) return new ProviderFailure('rate', 'Anthropic rate limit reached');
  if (err instanceof Anthropic.APIConnectionError) return new ProviderFailure('network', 'could not reach Anthropic');
  if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message)) {
    return new ProviderFailure('quota', 'the Anthropic account has no credit left');
  }
  if (err instanceof Anthropic.APIError) return new ProviderFailure('other', `Anthropic error ${err.status ?? ''}: ${err.message}`);
  return new ProviderFailure('other', String(err));
}
