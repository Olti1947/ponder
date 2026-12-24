// Pure types and helpers for Ponder's settings. No `vscode` import, so it is unit-testable.

import { PROVIDER_IDS, ProviderId } from './llm/vendors';
import { Category, CATEGORIES, DEFAULT_MUTED, Group, normalizePriority } from './tutor/categories';
import { DepthSetting, normalizeDepth } from './tutor/depth';
import { Mascot, normalizeMascot } from './ui/pip/pipState';

export type Preset = 'low' | 'medium' | 'high';
/** `custom` uses the timing settings the user set; a preset ignores them. */
export type Frequency = Preset | 'custom';
export type ProviderSetting = 'auto' | ProviderId;
/** Model ID per provider. A missing entry means the provider's default model. */
export type ModelMap = Partial<Record<ProviderId, string>>;

/** When Ponder may consider asking. Comes from the frequency preset, or the timing settings for `custom`. */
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
  /** After the last answer, feedback may show the fix (SPEC §3). Off by default. */
  allowFullSolutions: boolean;
  /** Question types Ponder never asks about (SPEC §4), in priority order. Empty = none muted. */
  mutedCategories: Category[];
  /** Which group of question types comes first when several fit (SPEC §10b). Every group, once. */
  categoryPriority: Group[];
  /** How deep questions go (SPEC §10b). */
  depth: DepthSetting;
  /** Pip the owl: animated, still, or not shown. */
  mascot: Mascot;
}

/** `medium` is SPEC §5 and matches the package.json defaults of the timing settings. */
export const FREQUENCY_PRESETS: Readonly<Record<Preset, Timing>> = {
  low: { pauseMs: 12_000, minChangedLines: 10, cooldownMs: 6 * 60_000 },
  medium: { pauseMs: 8_000, minChangedLines: 5, cooldownMs: 3 * 60_000 },
  high: { pauseMs: 5_000, minChangedLines: 3, cooldownMs: 90_000 },
};

/**
 * Always excluded, whatever `ponder.excludeGlobs` says, so a cloned repository's workspace
 * settings can't switch off the protection for secrets.
 */
export const DEFAULT_EXCLUDE_GLOBS: readonly string[] = ['.env*', '**/secrets/**'];

const PRESETS: readonly Preset[] = ['low', 'medium', 'high'];
const FREQUENCIES: readonly Frequency[] = [...PRESETS, 'custom'];
const isPreset = (f: unknown): f is Preset => PRESETS.includes(f as Preset);

/** The three settings `custom` uses. Picking a preset writes its values into them. */
export const TIMING_KEYS = ['pauseSeconds', 'minChangedLines', 'cooldownMinutes'] as const;
export type TimingKey = (typeof TIMING_KEYS)[number];
/** Timing settings as the user set them; `undefined` means unset. */
export type RawTiming = Partial<Record<TimingKey, unknown>>;
const PROVIDER_SETTINGS: readonly ProviderSetting[] = ['auto', ...PROVIDER_IDS];

/**
 * Coerces raw values from the configuration into valid settings, falling back to defaults.
 * The package.json schema only drives the Settings UI and squiggles; `getConfiguration().get()`
 * returns whatever the user (or a cloned workspace) wrote, so every value is checked here.
 */
export function normalizeSettings(raw: {
  enabled?: unknown;
  frequency?: unknown;
  /** Only values the user set explicitly; used when the frequency is `custom`. */
  pauseSeconds?: unknown;
  minChangedLines?: unknown;
  cooldownMinutes?: unknown;
  provider?: unknown;
  models?: unknown;
  compatibleBaseUrl?: unknown;
  languages?: unknown;
  excludeGlobs?: unknown;
  allowFullSolutions?: unknown;
  mutedCategories?: unknown;
  categoryPriority?: unknown;
  depth?: unknown;
  mascot?: unknown;
}): PonderSettings {
  const frequency = FREQUENCIES.includes(raw.frequency as Frequency) ? (raw.frequency as Frequency) : 'medium';
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    frequency,
    // A preset is exact, so stale timing values (say, in a workspace) can't skew it.
    timing: isPreset(frequency) ? FREQUENCY_PRESETS[frequency] : customTiming(raw, FREQUENCY_PRESETS.medium),

    provider: PROVIDER_SETTINGS.includes(raw.provider as ProviderSetting) ? (raw.provider as ProviderSetting) : 'auto',
    models: normalizeModels(raw.models),
    compatibleBaseUrl: normalizeBaseUrl(raw.compatibleBaseUrl),
    languages: stringList(raw.languages) ?? [],
    excludeGlobs: [...new Set([...DEFAULT_EXCLUDE_GLOBS, ...(stringList(raw.excludeGlobs) ?? [])])],
    allowFullSolutions: raw.allowFullSolutions === true,
    mutedCategories: normalizeMuted(raw.mutedCategories),
    categoryPriority: normalizePriority(raw.categoryPriority),
    depth: normalizeDepth(raw.depth),
    mascot: normalizeMascot(raw.mascot),
  };
}

/**
 * Known category IDs only, once each, in priority order. Not a list: the default muted set.
 * An empty list is kept: the learner turned every type on.
 */
function normalizeMuted(raw: unknown): Category[] {
  const list = stringList(raw);
  if (!list) return [...DEFAULT_MUTED];
  return CATEGORIES.filter((c) => list.includes(c));
}

/** The muted list after muting `category`, or undefined if it is already muted. */
export function withMuted(muted: readonly Category[], category: Category): Category[] | undefined {
  if (muted.includes(category)) return undefined;
  return CATEGORIES.filter((c) => c === category || muted.includes(c));
}

/** The timing settings the user set, with `fallback` for unset or invalid ones. */
function customTiming(raw: RawTiming, fallback: Timing): Timing {
  const { pauseSeconds, minChangedLines, cooldownMinutes } = raw;
  return {
    pauseMs: inRange(pauseSeconds, 1, 120) ? pauseSeconds * 1000 : fallback.pauseMs,
    minChangedLines: inRange(minChangedLines, 1, 500) ? Math.round(minChangedLines) : fallback.minChangedLines,
    cooldownMs: inRange(cooldownMinutes, 0, 120) ? cooldownMinutes * 60_000 : fallback.cooldownMs,
  };
}

const sameTiming = (a: Timing, b: Timing) =>
  a.pauseMs === b.pauseMs && a.minChangedLines === b.minChangedLines && a.cooldownMs === b.cooldownMs;

/** The preset with exactly this timing, if any. */
export const presetFor = (timing: Timing): Preset | undefined => PRESETS.find((p) => sameTiming(FREQUENCY_PRESETS[p], timing));

/** A setting Ponder writes to keep frequency and timing in step; `undefined` removes it. */
export interface SettingWrite {
  key: 'frequency' | TimingKey;
  value: unknown;
}

/**
 * Keeps `ponder.frequency` and the timing settings in step, so the most recent change wins:
 * - Picking a preset writes its values into the timing settings, so the Settings UI shows
 *   what is in use. Medium's values are the defaults, so those are removed instead.
 * - Changing a timing setting while a preset is picked switches the frequency to `custom`,
 *   unless the values still match the preset (as they do after Ponder's own writes).
 * If both change in one event (one save of settings.json), the picked frequency wins.
 */
export function frequencySync(
  changed: { frequency: boolean; timing: boolean },
  frequency: unknown,
  raw: RawTiming,
): SettingWrite[] {
  if (!isPreset(frequency)) return [];
  const preset = FREQUENCY_PRESETS[frequency];
  if (changed.frequency) {
    const values: Record<TimingKey, number> = {
      pauseSeconds: preset.pauseMs / 1000,
      minChangedLines: preset.minChangedLines,
      cooldownMinutes: preset.cooldownMs / 60_000,
    };
    return TIMING_KEYS.map((key) => ({ key, value: frequency === 'medium' ? undefined : values[key] })).filter(
      (w) => raw[w.key] !== w.value,
    );
  }
  if (changed.timing && !sameTiming(customTiming(raw, preset), preset)) {
    return [{ key: 'frequency', value: 'custom' }];
  }
  return [];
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

/** An http(s) URL without trailing slashes, or '' for anything else. */
export function normalizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') return '';
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}
