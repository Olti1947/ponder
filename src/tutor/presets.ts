// The presets at the top of the settings page (SPEC §10b): frequency, question types and depth at
// once. They leave alone what isn't about how Ponder asks: the priority order, the provider and
// model, the session goal and full solutions. Pure: no `vscode`.

import type { Frequency, PonderSettings } from '../settings';
import { CATEGORIES, Category, DEFAULT_MUTED } from './categories';
import type { DepthSetting } from './depth';

export const PAGE_PRESETS = ['gentle', 'balanced', 'challenge'] as const;
export type PagePreset = (typeof PAGE_PRESETS)[number];

export const PAGE_PRESET_LABEL: Readonly<Record<PagePreset, string>> = {
  gentle: 'Gentle',
  balanced: 'Balanced',
  challenge: 'Challenge me',
};

export interface PresetValues {
  frequency: Frequency;
  mutedCategories: readonly Category[];
  depth: DepthSetting;
}

export const PRESET_VALUES: Readonly<Record<PagePreset, PresetValues>> = {
  gentle: { frequency: 'low', mutedCategories: ['performance', 'testing', 'design', 'naming', 'idiom', 'style'], depth: 'use' },
  /** Exactly the defaults. */
  balanced: { frequency: 'medium', mutedCategories: DEFAULT_MUTED, depth: 'auto' },
  challenge: { frequency: 'high', mutedCategories: ['style'], depth: 'internals' },
};

/** The preset the settings match, or `undefined` once the learner changed something. */
export function currentPreset(s: Pick<PonderSettings, 'frequency' | 'mutedCategories' | 'depth'>): PagePreset | undefined {
  return PAGE_PRESETS.find((p) => {
    const v = PRESET_VALUES[p];
    return (
      v.frequency === s.frequency &&
      v.depth === s.depth &&
      CATEGORIES.every((c) => v.mutedCategories.includes(c) === s.mutedCategories.includes(c))
    );
  });
}
