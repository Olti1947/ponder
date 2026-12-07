// Pure types and helpers for Ponder's settings. No `vscode` import, so it is unit-testable.

import { PROVIDER_IDS, ProviderId } from './llm/vendors';

export type Frequency = 'low' | 'medium' | 'high';
export type ProviderSetting = 'auto' | ProviderId;
/** Model ID per provider. A missing entry means the provider's default model. */
export type ModelMap = Partial<Record<ProviderId, string>>;

/** When Ponder may consider asking. Comes from the frequency preset plus explicit overrides. */
export interface Timing {
  /** No typing for this long counts as a pause. */
  pauseMs: number;
  /** Changed lines since the last analysis needed, unless a block was completed. */
  minChangedLines: number;
  /** Minimum gap between two questions. */
  cooldownMs: number;
}

export interface PonderSettings {
  enabled: boolean;
  frequency: Frequency;
  timing: Timing;
  provider: ProviderSetting;
  models: ModelMap;
  /** Empty when unset or not a valid http(s) URL. */
  compatibleBaseUrl: string;
  /** VS Code language IDs Ponder watches. Empty = all. */
  languages: string[];
  /** Globs for files Ponder never looks at: the built-in ones plus the user's. */
  excludeGlobs: string[];
}

/** `medium` is SPEC §5. The individual settings override these when the user sets them. */
export const FREQUENCY_PRESETS: Readonly<Record<Frequency, Timing>> = {
  low: { pauseMs: 12_000, minChangedLines: 10, cooldownMs: 6 * 60_000 },
  medium: { pauseMs: 8_000, minChangedLines: 5, cooldownMs: 3 * 60_000 },
  high: { pauseMs: 5_000, minChangedLines: 3, cooldownMs: 90_000 },
};

/**
 * Always excluded, whatever `ponder.excludeGlobs` says, so a cloned repository's workspace
 * settings can't switch off the protection for secrets.
 */
export const DEFAULT_EXCLUDE_GLOBS: readonly string[] = ['.env*', '**/secrets/**'];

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
  /** Only values the user set explicitly; `undefined` means "use the preset". */
  pauseSeconds?: unknown;
  minChangedLines?: unknown;
  cooldownMinutes?: unknown;
  provider?: unknown;
  models?: unknown;
  compatibleBaseUrl?: unknown;
  languages?: unknown;
  excludeGlobs?: unknown;
}): PonderSettings {
  const frequency = FREQUENCIES.includes(raw.frequency as Frequency) ? (raw.frequency as Frequency) : 'medium';
  const preset = FREQUENCY_PRESETS[frequency];
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    frequency,
    timing: {
      pauseMs: inRange(raw.pauseSeconds, 1, 120) ? raw.pauseSeconds * 1000 : preset.pauseMs,
      minChangedLines: inRange(raw.minChangedLines, 1, 500) ? Math.round(raw.minChangedLines) : preset.minChangedLines,
      cooldownMs: inRange(raw.cooldownMinutes, 0, 120) ? raw.cooldownMinutes * 60_000 : preset.cooldownMs,
    },
    provider: PROVIDER_SETTINGS.includes(raw.provider as ProviderSetting) ? (raw.provider as ProviderSetting) : 'auto',
    models: normalizeModels(raw.models),
    compatibleBaseUrl: normalizeBaseUrl(raw.compatibleBaseUrl),
    languages: stringList(raw.languages) ?? [],
    excludeGlobs: [...new Set([...DEFAULT_EXCLUDE_GLOBS, ...(stringList(raw.excludeGlobs) ?? [])])],
  };
}

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** Trimmed non-empty strings, or undefined if `raw` isn't an array. */
function stringList(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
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
