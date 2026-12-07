// The entries of the "Ponder: Switch provider" picker. Pure, no `vscode` import.

import { ProviderSetting } from '../settings';
import { ProviderAvailability, resolveProvider, unavailableReason } from './providerResolver';
import { PROVIDER_IDS, PROVIDERS, ProviderId } from './vendors';

export interface ProviderChoice {
  setting: ProviderSetting;
  label: string;
  /** Short state, e.g. "key saved" or "no key". */
  status: string;
  /** Where the code goes, or how auto decides. */
  detail: string;
  /** Usable right now without further setup. */
  ready: boolean;
  /** The current value of `ponder.provider`. */
  current: boolean;
}

export const AUTO_DETAIL =
  'GitHub Copilot first, then the first provider with a saved key, then your custom endpoint if one is set.';

/** Short label only; whether the provider is ready comes from `unavailableReason`. */
function statusOf(id: ProviderId, a: ProviderAvailability): string {
  switch (id) {
    case 'copilot':
      return a.copilotAvailable ? 'signed in' : 'not available';
    case 'openaiCompatible':
      if (!a.hasCompatibleBaseUrl) return 'no endpoint set';
      return a.storedKeys.has(id) ? 'endpoint set · key saved' : 'endpoint set';
    default:
      if (a.storedKeys.has(id)) return 'key saved';
      return a.keychainUnavailable ? 'keychain unavailable' : 'no key';
  }
}

export function providerChoices(current: ProviderSetting, a: ProviderAvailability): ProviderChoice[] {
  const auto = resolveProvider('auto', a);
  const autoChoice: ProviderChoice = {
    setting: 'auto',
    label: 'Automatic',
    status: auto.kind === 'ready' ? `uses ${PROVIDERS[auto.id].label}` : 'nothing available yet',
    detail: AUTO_DETAIL,
    ready: auto.kind === 'ready',
    current: current === 'auto',
  };
  return [
    autoChoice,
    ...PROVIDER_IDS.map((id) => ({
      setting: id,
      label: PROVIDERS[id].label,
      status: statusOf(id, a),
      detail: PROVIDERS[id].destination,
      ready: unavailableReason(id, a) === undefined,
      current: current === id,
    })),
  ];
}
