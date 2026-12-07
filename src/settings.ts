// Pure types and helpers for Ponder's settings. No `vscode` import, so it is unit-testable.

import { PROVIDER_IDS, ProviderId } from './llm/vendors';

export type Frequency = 'low' | 'medium' | 'high';
export type ProviderSetting = 'auto' | ProviderId;
/** Model ID per provider. A missing entry means the provider's default model. */
export type ModelMap = Partial<Record<ProviderId, string>>;

export interface PonderSettings {
  enabled: boolean;
  frequency: Frequency;
  provider: ProviderSetting;
  models: ModelMap;
  /** Empty when unset or not a valid http(s) URL. */
  compatibleBaseUrl: string;
}

const FREQUENCIES: readonly Frequency[] = ['low', 'medium', 'high'];
const PROVIDER_SETTINGS: readonly ProviderSetting[] = ['auto', ...PROVIDER_IDS];

/**
 * Coerces raw values from the configuration into valid settings, falling back to defaults.
 * The package.json schema only drives the Settings UI and squiggles; `getConfiguration().get()`
 * returns whatever the user (or a cloned workspace) wrote, so every value is checked here.
 */
export function normalizeSettings(raw: {
  enabled?: unknown;
  frequency?: unknown;
  provider?: unknown;
  models?: unknown;
  compatibleBaseUrl?: unknown;
}): PonderSettings {
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    frequency: FREQUENCIES.includes(raw.frequency as Frequency) ? (raw.frequency as Frequency) : 'medium',
    provider: PROVIDER_SETTINGS.includes(raw.provider as ProviderSetting) ? (raw.provider as ProviderSetting) : 'auto',
    models: normalizeModels(raw.models),
    compatibleBaseUrl: normalizeBaseUrl(raw.compatibleBaseUrl),
  };
}

/** The model configured for `id`, or '' for the provider's default. */
export function modelFor(models: ModelMap, id: ProviderId): string {
  return models[id] ?? '';
}

function normalizeModels(raw: unknown): ModelMap {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: ModelMap = {};
  for (const id of PROVIDER_IDS) {
    const value = (raw as Record<string, unknown>)[id];
    if (typeof value === 'string' && value.trim() !== '') out[id] = value.trim();
  }
  return out;
}

function normalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') return '';
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}
