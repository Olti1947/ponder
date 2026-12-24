// Builds what the settings page shows. Pure: used by the extension and the dev page.

import { providerChoices } from '../../llm/providerChoices';
import { ProviderAvailability, resolveProvider } from '../../llm/providerResolver';
import type { PonderSettings } from '../../settings';
import { resolveDepth } from '../../tutor/depth';
import type { LearnerSummary, SelfLevel } from '../../tutor/learnerProfile';
import type { SettingsState } from './protocol';

export interface StateInput {
  settings: PonderSettings;
  /** `undefined` while Ponder is still finding out: listing Copilot's models can take half a minute. */
  availability?: ProviderAvailability;
  copilotModels: readonly string[];
  learner?: LearnerSummary;
  declared?: SelfLevel;
  goal?: string;
}

const UNKNOWN: ProviderAvailability = { copilotAvailable: false, storedKeys: new Set(), hasCompatibleBaseUrl: false };

export function settingsState({ settings, availability, copilotModels, learner, declared, goal }: StateInput): SettingsState {
  const a = availability ?? UNKNOWN;
  const choices = providerChoices(settings.provider, a);
  const active = resolveProvider(settings.provider, a);
  const { frequency, timing, mutedCategories, categoryPriority, depth, allowFullSolutions, mascot, provider, models, compatibleBaseUrl } = settings;
  return {
    settings: { frequency, timing, mutedCategories, categoryPriority, depth, allowFullSolutions, mascot, provider, models, compatibleBaseUrl },
    autoDepth: resolveDepth('auto', learner),
    declared,
    goal,
    checking: availability === undefined,
    // Not known yet isn't "not available": no warning until Ponder has looked.
    providers: availability ? choices : choices.map((c) => ({ ...c, status: 'checking…', ready: true })),
    active: availability && active.kind === 'ready' ? active.id : undefined,
    copilotModels: [...new Set(copilotModels)],
    savedKeys: availability && !availability.keychainUnavailable ? [...availability.storedKeys] : undefined,
  };
}
