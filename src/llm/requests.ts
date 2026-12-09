// Request bodies and reply extraction for the HTTP providers. Pure: no `vscode` import,
// so what Ponder sends can be tested without the network.

import type Anthropic from '@anthropic-ai/sdk';
import { ANALYSIS_SCHEMA, JSON_INSTRUCTIONS, SYSTEM_PROMPT } from './prompts';
import { KeyVendor } from './vendors';

/**
 * A question is short, so the reply is too; the headroom covers the model's thinking, which
 * counts toward the limit, so a long think can't cut the JSON off.
 */
const MAX_TOKENS = 4_096;

export function anthropicRequest(model: string, prompt: string): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: prompt }],
    // Structured outputs: the reply is guaranteed to match the schema. Low effort: deciding
    // on one short question doesn't need deep reasoning, and it keeps cost and latency down.
    output_config: {
      ...(supportsEffort(model) ? { effort: 'low' as const } : {}),
      format: { type: 'json_schema', schema: ANALYSIS_SCHEMA },
    },
  };
}

/**
 * Claude models that accept `effort`: 4.6 and later, and Opus 4.5. Older ones (Haiku 4.5,
 * Sonnet 4.5…) reject the request, so a learner who picks one still gets questions. Unknown
 * IDs get no `effort` either: the model's default is always accepted.
 */
export function supportsEffort(model: string): boolean {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d))?(?:$|-)/.exec(model);
  if (!m) return false;
  const version = Number(m[2]) + Number(m[3] ?? 0) / 10;
  return version >= 4.6 || (m[1] === 'opus' && version === 4.5);
}

/** The reply text of an Anthropic response, or an error message for a reply with none. */
export function anthropicText(message: Anthropic.Message): { text: string } | { error: string } {
  if (message.stop_reason === 'refusal') return { error: 'the model declined to answer' };
  if (message.stop_reason === 'max_tokens') return { error: 'the reply was cut off (max_tokens)' };
  const text = message.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return text ? { text } : { error: 'the reply had no text' };
}

/** OpenAI-compatible vendors: which JSON mode each one supports. */
export type JsonMode = 'schema' | 'object' | 'prompt';

export function jsonModeOf(vendor: Exclude<KeyVendor, 'anthropic'>): JsonMode {
  // OpenAI enforces the schema. Gemini and DeepSeek guarantee valid JSON but not its shape.
  // Custom servers vary (Ollama, LM Studio, vLLM…), so only the prompt asks for JSON.
  if (vendor === 'openai') return 'schema';
  if (vendor === 'openaiCompatible') return 'prompt';
  return 'object';
}

export function openaiRequest(baseUrl: string, model: string, prompt: string, mode: JsonMode) {
  const system = mode === 'schema' ? SYSTEM_PROMPT : `${SYSTEM_PROMPT}\n\n${JSON_INSTRUCTIONS}`;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: prompt },
    ],
  };
  if (mode === 'schema') {
    body.response_format = { type: 'json_schema', json_schema: { name: 'ponder_analysis', strict: true, schema: ANALYSIS_SCHEMA } };
  } else if (mode === 'object') {
    body.response_format = { type: 'json_object' };
  }
  return { url: `${baseUrl.replace(/\/+$/, '')}/chat/completions`, body };
}

/** The reply text of a chat completion, or an error message for a reply with none. */
export function openaiText(json: unknown): { text: string } | { error: string } {
  const choice = (json as { choices?: { message?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }[] })
    ?.choices?.[0];
  if (!choice) return { error: 'the reply had no choices' };
  if (typeof choice.message?.refusal === 'string' && choice.message.refusal) return { error: 'the model declined to answer' };
  if (choice.finish_reason === 'length') return { error: 'the reply was cut off (length)' };
  const text = choice.message?.content;
  return typeof text === 'string' && text ? { text } : { error: 'the reply had no text' };
}

/** What went wrong with a call, so Ponder can tell the learner what to fix. */
/**
 * What went wrong with a call. `endpoint`: the custom base URL looks wrong. `cancelled`: Ponder
 * stopped the call itself (VS Code shutting down), which is no failure.
 */
export type FailureKind = 'auth' | 'quota' | 'rate' | 'model' | 'endpoint' | 'network' | 'timeout' | 'cancelled' | 'other';

/** The error body says the model doesn't exist (OpenAI `model_not_found`, Ollama "model … not found"). */
function unknownModel(body: string): boolean {
  try {
    const error = (JSON.parse(body) as { error?: { code?: unknown; param?: unknown } }).error;
    if (error?.code === 'model_not_found' || (error?.param === 'model' && error.code !== 'context_length_exceeded')) return true;
  } catch {
    // not JSON: fall back to the text
  }
  return /model_not_found|model\b[^.\n]{0,80}\b(not found|does not exist|doesn't exist|is not supported)/i.test(body);
}

/** Classifies an HTTP error from an OpenAI-compatible endpoint. */
export function httpFailure(status: number, body: string, customEndpoint = false): FailureKind {
  if (status === 401 || status === 403) return 'auth';
  if ((status === 404 || status === 400) && unknownModel(body)) return 'model';
  // A 404 that isn't about the model: on a custom server the URL is usually missing `/v1`.
  if (status === 404) return customEndpoint ? 'endpoint' : 'other';
  // OpenAI and others report an empty balance as 429 `insufficient_quota`; DeepSeek uses 402.
  if (status === 402 || (status === 429 && /insufficient_quota|quota|billing|balance/i.test(body))) return 'quota';
  if (status === 429) return 'rate';
  return 'other';
}
