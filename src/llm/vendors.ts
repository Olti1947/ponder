// Registry of the model providers Ponder supports. Pure, no `vscode` import.

/** Providers that use an API key the user pastes in (stored in SecretStorage). */
export type KeyVendor = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'openaiCompatible';
export type ProviderId = 'copilot' | KeyVendor;

export const KEY_VENDORS: readonly KeyVendor[] = ['anthropic', 'openai', 'gemini', 'deepseek', 'openaiCompatible'];
export const PROVIDER_IDS: readonly ProviderId[] = ['copilot', ...KEY_VENDORS];

/** Order `ponder.provider: "auto"` tries after Copilot. openaiCompatible comes last, once a base URL is set. */
export const AUTO_ORDER: readonly KeyVendor[] = ['anthropic', 'openai', 'gemini', 'deepseek', 'openaiCompatible'];

export interface ProviderInfo {
  label: string;
  /** Who receives the learner's code. Shown in the tooltip and the key prompt. */
  destination: string;
  /** Endpoint for the fetch-based OpenAI-compatible adapter only; Anthropic (SDK) and Copilot (vscode.lm) know their own. Custom endpoints use `ponder.openaiCompatible.baseUrl`. */
  baseUrl?: string;
  keyPlaceholder?: string;
  /**
   * The model used when `ponder.models` has none for this provider: a small, cheap one, since
   * a question needs little reasoning. Copilot picks from what the learner's plan offers, and a
   * custom endpoint has no sensible default, so neither has one.
   */
  defaultModel?: string;
  /** Returns an error for a trimmed, non-empty, space-free key, or undefined if it looks valid. */
  checkKey?: (key: string) => string | undefined;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  copilot: {
    label: 'GitHub Copilot',
    destination: 'Your code is sent to GitHub Copilot (GitHub / Microsoft).',
  },
  anthropic: {
    label: 'Anthropic (Claude)',
    destination: 'Your code is sent to Anthropic.',
    defaultModel: 'claude-haiku-5-5',
    keyPlaceholder: 'sk-ant-…',
    checkKey: (k) =>
      !k.startsWith('sk-ant-') ? 'Anthropic keys start with "sk-ant-".' : k.length < 30 ? 'That key looks too short.' : undefined,
  },
  openai: {
    label: 'OpenAI',
    destination: 'Your code is sent to OpenAI.',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5-nano',
    keyPlaceholder: 'sk-…',
    checkKey: (k) =>
      k.startsWith('sk-ant-')
        ? 'That looks like an Anthropic key. Choose "Anthropic" instead.'
        : !k.startsWith('sk-')
          ? 'OpenAI keys start with "sk-".'
          : k.length < 20
            ? 'That key looks too short.'
            : undefined,
  },
  gemini: {
    label: 'Google Gemini',
    destination: 'Your code is sent to Google.',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-3.5-flash-lite',
    keyPlaceholder: 'AIza…',
    checkKey: (k) =>
      !k.startsWith('AIza') ? 'Gemini API keys start with "AIza".' : k.length < 35 ? 'That key looks too short.' : undefined,
  },
  deepseek: {
    label: 'DeepSeek',
    destination: "Your code is sent to DeepSeek. DeepSeek's privacy policy says data is stored on servers in China.",
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-v4-flash',
    keyPlaceholder: 'sk-…',
    checkKey: (k) =>
      k.startsWith('sk-ant-')
        ? 'That looks like an Anthropic key. Choose "Anthropic" instead.'
        : !k.startsWith('sk-')
          ? 'DeepSeek keys start with "sk-".'
          : k.length < 20
            ? 'That key looks too short.'
            : undefined,
  },
  openaiCompatible: {
    label: 'OpenAI-compatible endpoint',
    destination: 'Your code is sent to the endpoint in ponder.openaiCompatible.baseUrl.',
    keyPlaceholder: 'API key (leave the endpoint keyless for local servers like Ollama)',
  },
};

/** Returns an error message for the input box, or `undefined` if the key looks valid. */
export function validateKey(vendor: KeyVendor, input: string): string | undefined {
  const key = input.trim();
  if (key.length === 0) return 'Paste your API key.';
  if (/\s/.test(key)) return 'The key should not contain spaces.';
  return PROVIDERS[vendor].checkKey?.(key);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Where the learner's code goes for this provider, in one sentence. */
export function destinationOf(id: ProviderId, compatibleBaseUrl: string): string {
  if (id !== 'openaiCompatible' || !compatibleBaseUrl) return PROVIDERS[id].destination;
  const host = new URL(compatibleBaseUrl).hostname;
  return LOCAL_HOSTS.has(host) ? 'Your code stays on this machine.' : `Your code is sent to ${host}.`;
}
