import { CALL_TIMEOUT_MS, LLMProvider, ProviderFailure } from './provider';
import { ANALYSIS_CALL, CallSpec, evaluationCall, httpFailure, SUMMARY_CALL, JsonMode, openaiRequest, openaiText } from './requests';
import type { FetchFn } from './transport';
import { KeyVendor, PROVIDERS } from './vendors';

/** OpenAI, Gemini, DeepSeek and custom endpoints, over plain `fetch` (SPEC §7). */
export class OpenAICompatibleProvider implements LLMProvider {
  constructor(
    readonly id: Exclude<KeyVendor, 'anthropic'>,
    private readonly baseUrl: string,
    readonly model: string,
    private readonly mode: JsonMode,
    /** The transport's fetch: VS Code's first, direct when it stalls (`transport.ts`). */
    private readonly fetch: FetchFn,
    /** Optional for custom endpoints: local servers like Ollama need none. */
    private readonly apiKey?: string,
  ) {}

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
    const { url, body } = openaiRequest(this.baseUrl, this.model, prompt, this.mode, spec);
    const label = PROVIDERS[this.id].label;
    let res: Response;
    let text: string;
    try {
      res = await this.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]),
      });
      // Inside the try: the timeout can also fire while the reply is still arriving.
      text = await res.text();
    } catch (err) {
      if (signal.aborted) throw new ProviderFailure('cancelled', 'the call was cancelled');
      if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new ProviderFailure('timeout', `${label} took too long to answer`);
      }
      throw new ProviderFailure('network', `could not reach ${label} (${String(err)})`);
    }

    if (!res.ok) {
      const kind = httpFailure(res.status, text, this.id === 'openaiCompatible');
      const detail =
        kind === 'model'
          ? ` for model "${this.model}"`
          : kind === 'endpoint'
            ? `: check ponder.openaiCompatible.baseUrl (it usually ends in /v1)`
            : '';
      throw new ProviderFailure(kind, `${label} returned ${res.status}${detail}`);
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ProviderFailure('other', `${label} sent a reply that isn't JSON`);
    }
    const reply = openaiText(json);
    if ('error' in reply) throw new ProviderFailure('other', reply.error);
    return reply.text;
  }
}
