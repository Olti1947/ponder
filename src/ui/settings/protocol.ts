// What the extension and the settings page say to each other, and which settings each message
// writes. Pure: shared by the extension (Node) and the page (browser); no `vscode`, no React.

import type { ProviderChoice } from '../../llm/providerChoices';
import { KeyVendor, PROVIDER_IDS, ProviderId } from '../../llm/vendors';
import { ModelMap, normalizeBaseUrl, PonderSettings, Preset, ProviderSetting } from '../../settings';
import { CATEGORIES, Category, CATEGORY_GROUPS, Group, GROUPS } from '../../tutor/categories';
import { Depth, DEPTHS, DepthSetting } from '../../tutor/depth';
import type { SelfLevel } from '../../tutor/learnerProfile';
import { PAGE_PRESETS, PagePreset, PRESET_VALUES } from '../../tutor/presets';
import { Mascot, MASCOTS } from '../pip/pipState';

/** The settings the page shows and changes. */
export type PageSettings = Pick<
  PonderSettings,
  | 'frequency'
  | 'timing'
  | 'mutedCategories'
  | 'categoryPriority'
  | 'depth'
  | 'allowFullSolutions'
  | 'mascot'
  | 'provider'
  | 'models'
  | 'compatibleBaseUrl'
>;

/** Everything the page shows. Never an API key: only whether one is saved. */
export interface SettingsState {
  settings: PageSettings;
  /** What Auto asks at now, once there is something to go on. */
  autoDepth?: Depth;
  /** The level the learner gave. */
  declared?: SelfLevel;
  goal?: string;
  /** Still finding out which providers are ready: `providers`, `active` and `savedKeys` aren't known yet. */
  checking: boolean;
  providers: ProviderChoice[];
  /** The provider in use: the chosen one, or the one Automatic picked. */
  active?: ProviderId;
  /** Models Copilot offers extensions; empty when not known. */
  copilotModels: string[];
  /** Vendors with a saved key; `undefined` when the OS keychain can't be read. */
  savedKeys?: KeyVendor[];
}

/** `reset`: a change couldn't be saved, so the page drops anything it still shows of it. */
export type ToSettings = { type: 'state'; state: SettingsState; reset?: boolean };

export type TimingSlider = 'pauseSeconds' | 'cooldownMinutes';

export type FromSettings =
  | { type: 'ready' }
  | { type: 'preset'; preset: PagePreset }
  | { type: 'frequency'; frequency: Preset }
  | { type: 'timing'; key: TimingSlider; value: number }
  | { type: 'category'; category: Category; on: boolean }
  | { type: 'group'; group: Group; on: boolean }
  | { type: 'priority'; order: Group[] }
  | { type: 'depth'; depth: DepthSetting }
  | { type: 'fullSolutions'; on: boolean }
  | { type: 'mascot'; mascot: Mascot }
  | { type: 'goal'; goal: string }
  | { type: 'provider'; provider: ProviderSetting }
  /** An empty model means the provider's default. */
  | { type: 'model'; provider: ProviderId; model: string }
  /** An empty URL removes the endpoint. */
  | { type: 'baseUrl'; url: string }
  /** These run the existing commands: the page never handles a key. */
  | { type: 'setApiKey' }
  | { type: 'clearApiKey' }
  | { type: 'setLevel' }
  /** VS Code's own settings, for the ones not on this page. */
  | { type: 'allSettings' };

/** The limits package.json gives the two timing settings. */
const TIMING_LIMITS: Readonly<Record<TimingSlider, readonly [number, number]>> = {
  pauseSeconds: [1, 120],
  cooldownMinutes: [0, 120],
};
const MAX_TEXT = 500;
const MAX_MODEL = 200;

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.includes(v as T);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** Checks a message from the page: the extension only acts on these exact shapes. */
export function parseFromSettings(raw: unknown): FromSettings | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  const { type, preset, frequency, key, value, category, group, on, order, depth, goal, provider, model, url, mascot } = m;
  switch (type) {
    case 'ready':
    case 'setApiKey':
    case 'clearApiKey':
    case 'setLevel':
    case 'allSettings':
      return { type };
    case 'preset':
      return oneOf(PAGE_PRESETS, preset) ? { type, preset } : undefined;
    case 'frequency':
      return oneOf<Preset>(['low', 'medium', 'high'], frequency) ? { type, frequency } : undefined;
    case 'timing': {
      if (!oneOf<TimingSlider>(['pauseSeconds', 'cooldownMinutes'], key)) return undefined;
      const [min, max] = TIMING_LIMITS[key];
      return typeof value === 'number' && value >= min && value <= max ? { type, key, value } : undefined;
    }
    case 'category':
      return oneOf(CATEGORIES, category) && typeof on === 'boolean' ? { type, category, on } : undefined;
    case 'group':
      return oneOf(GROUPS, group) && typeof on === 'boolean' ? { type, group, on } : undefined;
    case 'priority': {
      const complete = Array.isArray(order) && order.length === GROUPS.length && GROUPS.every((g) => order.includes(g));
      return complete ? { type, order: [...(order as Group[])] } : undefined;
    }
    case 'depth':
      return oneOf<DepthSetting>(['auto', ...DEPTHS], depth) ? { type, depth } : undefined;
    case 'fullSolutions':
      return typeof on === 'boolean' ? { type, on } : undefined;
    case 'mascot':
      return oneOf(MASCOTS, mascot) ? { type, mascot } : undefined;
    case 'goal':
      return text(goal, MAX_TEXT) ? { type, goal } : undefined;
    case 'provider':
      return oneOf<ProviderSetting>(['auto', ...PROVIDER_IDS], provider) ? { type, provider } : undefined;
    case 'model':
      return oneOf(PROVIDER_IDS, provider) && text(model, MAX_MODEL) ? { type, provider, model: model.trim() } : undefined;
    case 'baseUrl': {
      if (!text(url, MAX_TEXT)) return undefined;
      const clean = normalizeBaseUrl(url);
      // Something that isn't a URL is refused, not taken as "remove it".
      return clean !== '' || url.trim() === '' ? { type, url: clean } : undefined;
    }
    default:
      return undefined;
  }
}

/** One `ponder.<key>` to write. */
export interface PageWrite {
  key: string;
  value: unknown;
}

/**
 * The settings a message writes. A frequency or timing change writes only itself: `frequencySync`
 * keeps the others in step. Messages that aren't settings (the goal, commands) write nothing here.
 */
export function writesFor(msg: FromSettings, now: { mutedCategories: readonly Category[]; models: ModelMap }): PageWrite[] {
  const turn = (changed: readonly Category[], on: boolean): PageWrite[] => [
    { key: 'mutedCategories', value: CATEGORIES.filter((c) => (changed.includes(c) ? !on : now.mutedCategories.includes(c))) },
  ];
  switch (msg.type) {
    case 'preset': {
      const { frequency, mutedCategories, depth } = PRESET_VALUES[msg.preset];
      return [
        { key: 'frequency', value: frequency },
        { key: 'mutedCategories', value: [...mutedCategories] },
        { key: 'depth', value: depth },
      ];
    }
    case 'frequency':
      return [{ key: 'frequency', value: msg.frequency }];
    case 'timing':
      return [{ key: msg.key, value: msg.value }];
    case 'category':
      return turn([msg.category], msg.on);
    case 'group':
      return turn(CATEGORY_GROUPS[msg.group], msg.on);
    case 'priority':
      return [{ key: 'categoryPriority', value: msg.order }];
    case 'depth':
      return [{ key: 'depth', value: msg.depth }];
    case 'fullSolutions':
      return [{ key: 'allowFullSolutions', value: msg.on }];
    case 'mascot':
      return [{ key: 'mascot', value: msg.mascot }];
    case 'provider':
      return [{ key: 'provider', value: msg.provider }];
    case 'model': {
      const models: ModelMap = { ...now.models };
      delete models[msg.provider];
      if (msg.model) models[msg.provider] = msg.model;
      return [{ key: 'models', value: models }];
    }
    case 'baseUrl':
      return [{ key: 'openaiCompatible.baseUrl', value: msg.url }];
    default:
      return [];
  }
}
