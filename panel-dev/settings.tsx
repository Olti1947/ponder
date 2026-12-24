// Dev page: the settings page with mock data (npm run panel:dev, then /settings.html). Each one
// works: a change goes through the real message check, settings writes and clean-up, as in VS Code.
// `?view=<n>` shows one view on its own.

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ProviderAvailability } from '../src/llm/providerResolver';
import { FREQUENCY_PRESETS, frequencySync, normalizeSettings, RawTiming } from '../src/settings';
import { SelfLevel } from '../src/tutor/learnerProfile';
import { normalizeGoal } from '../src/tutor/sessionGoal';
import { FromSettings, parseFromSettings, SettingsState, writesFor } from '../src/ui/settings/protocol';
import { Settings } from '../src/ui/settings/Settings';
import { settingsState } from '../src/ui/settings/state';
import '../src/ui/settings/settings.css';

interface Mock {
  /** What settings.json would hold. */
  raw: Record<string, unknown>;
  /** `undefined`: still checking. */
  available?: Partial<ProviderAvailability>;
  declared?: SelfLevel;
  goal?: string;
}

function stateOf({ raw, available, declared, goal }: Mock): SettingsState {
  const settings = normalizeSettings({ ...raw, compatibleBaseUrl: raw['openaiCompatible.baseUrl'] });
  return settingsState({
    settings,
    availability: available && {
      copilotAvailable: true,
      storedKeys: new Set(),
      ...available,
      hasCompatibleBaseUrl: settings.compatibleBaseUrl !== '',
    },
    copilotModels: available?.copilotAvailable === false ? [] : ['gpt-5-mini', 'gpt-4.1', 'gpt-4o'],
    learner: declared && { declared, weak: [], solid: [] },
    declared,
    goal,
  });
}

function apply(mock: Mock, msg: FromSettings): Mock {
  if (msg.type === 'goal') return { ...mock, goal: normalizeGoal(msg.goal) };
  const raw = { ...mock.raw };
  for (const { key, value } of writesFor(msg, normalizeSettings(raw))) raw[key] = value;
  // What `syncFrequency` does in VS Code.
  const changed = { frequency: msg.type === 'frequency' || msg.type === 'preset', timing: msg.type === 'timing' };
  for (const { key, value } of frequencySync(changed, raw.frequency ?? 'medium', raw as RawTiming)) raw[key] = value;
  return { ...mock, raw };
}

function Page({ mock }: { mock: Mock }) {
  const [now, setNow] = useState(mock);
  return (
    <Settings
      state={stateOf(now)}
      send={(m) => {
        const msg = parseFromSettings(m);
        console.log('[settings → extension]', JSON.stringify(m), msg ? '' : 'REFUSED');
        if (msg) setNow((n) => apply(n, msg));
      }}
    />
  );
}

const high = FREQUENCY_PRESETS.high;
const views: [string, Mock, number?][] = [
  ['Defaults', { raw: {}, available: {}, declared: 'intermediate', goal: 'Understand React effects' }],
  [
    'Changed',
    {
      raw: {
        frequency: 'custom',
        pauseSeconds: 15,
        cooldownMinutes: 6,
        minChangedLines: high.minChangedLines,
        mutedCategories: ['complexity', 'naming', 'idiom', 'style'],
        categoryPriority: ['depth', 'bugs', 'advice'],
        depth: 'internals',
        allowFullSolutions: true,
        mascot: 'off',
        provider: 'anthropic',
      },
      available: { storedKeys: new Set(['anthropic', 'gemini']) },
      declared: 'advanced',
    },
  ],
  [
    'Nothing set up, every type off',
    {
      raw: {
        mutedCategories: ['bug', 'security', 'edge_case', 'concept', 'prediction', 'complexity', 'performance', 'testing', 'design', 'naming', 'idiom', 'style'],
        provider: 'openaiCompatible',
      },
      available: { copilotAvailable: false, keychainUnavailable: true },
    },
  ],
  ['Just opened, checking providers', { raw: {}, declared: 'beginner' }],
  ['Narrow', { raw: {}, available: {}, declared: 'beginner' }, 400],
];

const only = new URLSearchParams(location.search).get('view');
createRoot(document.getElementById('root')!).render(
  <div className="dev">
    {(['dark', 'light'] as const)
      .flatMap((theme) => views.map(([name, mock, width = 900]) => ({ theme, name, mock, width })))
      .filter((_, i) => only === null || i === Number(only))
      .map(({ theme, name, mock, width }) => (
        <figure key={theme + name}>
          <figcaption>
            {name} · {theme}
          </figcaption>
          <div className={`tab theme-${theme}`} style={{ width }}>
            <Page mock={mock} />
          </div>
        </figure>
      ))}
  </div>,
);
