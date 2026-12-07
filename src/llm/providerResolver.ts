// Decides which language model Ponder should use. Pure logic, no `vscode` import.

import { ProviderSetting } from '../settings';
import { AUTO_ORDER, KeyVendor, PROVIDERS, ProviderId } from './vendors';

export type ActiveProvider = { kind: 'ready'; id: ProviderId } | { kind: 'none'; reason: string };

export interface ProviderAvailability {
  /** At least one GitHub Copilot chat model is available via `vscode.lm`. */
  copilotAvailable: boolean;
  /** Vendors with an API key stored in SecretStorage. */
  storedKeys: ReadonlySet<KeyVendor>;
  /** `ponder.openaiCompatible.baseUrl` is set to a valid URL. */
  hasCompatibleBaseUrl: boolean;
  /** Reading SecretStorage failed (e.g. no keyring on Linux), so saved keys are unknown. */
  keychainUnavailable?: boolean;
}

export const NO_COPILOT_REASON =
  "GitHub Copilot isn't available. Install the GitHub Copilot extension and sign in (Copilot Free works).";
export const NO_BASE_URL_REASON =
  'Set ponder.openaiCompatible.baseUrl, e.g. http://localhost:11434/v1 for Ollama.';
export const KEYCHAIN_REASON =
  "Ponder can't read your OS keychain, so saved API keys are unavailable. GitHub Copilot still works.";
export const NO_PROVIDER_REASON =
  'No model available. Sign in to GitHub Copilot (free), or run "Ponder: Set API key".';

export function noKeyReason(vendor: KeyVendor): string {
  return `No ${PROVIDERS[vendor].label} API key set. Run "Ponder: Set API key".`;
}

/**
 * Why `id` can't be used right now, or undefined if it can. The single source of the
 * readiness rules: the resolver, the provider picker and the switch command all use it.
 */
export function unavailableReason(id: ProviderId, a: ProviderAvailability): string | undefined {
  if (id === 'copilot') return a.copilotAvailable ? undefined : NO_COPILOT_REASON;
  // The key is optional for custom endpoints (local servers like Ollama need none).
  if (id === 'openaiCompatible') return a.hasCompatibleBaseUrl ? undefined : NO_BASE_URL_REASON;
  if (a.storedKeys.has(id)) return undefined;
  return a.keychainUnavailable ? KEYCHAIN_REASON : noKeyReason(id);
}

export function resolveProvider(setting: ProviderSetting, a: ProviderAvailability): ActiveProvider {
  if (setting !== 'auto') {
    const reason = unavailableReason(setting, a);
    return reason ? { kind: 'none', reason } : { kind: 'ready', id: setting };
  }
  for (const id of ['copilot', ...AUTO_ORDER] as const) {
    if (!unavailableReason(id, a)) return { kind: 'ready', id };
  }
  return { kind: 'none', reason: a.keychainUnavailable ? KEYCHAIN_REASON : NO_PROVIDER_REASON };
}
