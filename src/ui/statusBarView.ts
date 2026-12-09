// What the status bar item shows. Pure, so it is unit-testable; statusBar.ts applies it.

import { ActiveProvider } from '../llm/providerResolver';
import { destinationOf, PROVIDERS } from '../llm/vendors';
import { Frequency, ModelMap, modelFor } from '../settings';

export interface StatusBarState {
  enabled: boolean;
  frequency: Frequency;
  provider: ActiveProvider;
  /** `ponder.models`; a missing entry = provider default. */
  models: ModelMap;
  compatibleBaseUrl: string;
}

export interface StatusBarView {
  text: string;
  /** Markdown with command links. */
  tooltip: string;
  /** VS Code only allows warning/error backgrounds on status bar items, not the brand orange. */
  warning: boolean;
  /** What clicking the item runs: toggle normally, the provider switcher when setup is needed. */
  command: 'ponder.toggle' | 'ponder.switchProvider';
}

const FREQUENCY_LABEL: Record<Frequency, string> = { low: 'Low', medium: 'Medium', high: 'High', custom: 'Custom' };

/** Escapes Markdown so a setting value can't add links or formatting to the trusted tooltip. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()<>#+\-.!|~]/g, '\\$&');
}

export function statusBarView(s: StatusBarState): StatusBarView {
  const links = [
    `[${s.enabled ? 'Turn off' : 'Turn on'}](command:ponder.toggle)`,
    '[Switch provider](command:ponder.switchProvider)',
    '[Set API key](command:ponder.setApiKey)',
    '[Settings](command:workbench.action.openSettings?%22ponder%22)',
  ].join(' · ');

  if (!s.enabled) {
    return {
      text: '🦉 Ponder · Off',
      tooltip: `**Ponder is off.** It won't ask questions.\n\n${links}`,
      warning: false,
      command: 'ponder.toggle',
    };
  }

  if (s.provider.kind === 'none') {
    return {
      text: '🦉 Ponder · Set up',
      tooltip: `**Ponder needs a model.** ${s.provider.reason}\n\n${links}`,
      warning: true,
      command: 'ponder.switchProvider',
    };
  }

  const { id } = s.provider;
  const configured = modelFor(s.models, id);
  const model = configured ? escapeMarkdown(configured) : 'default model';
  return {
    text: `🦉 Ponder · ${FREQUENCY_LABEL[s.frequency]}`,
    tooltip:
      `**Ponder is on** · ${FREQUENCY_LABEL[s.frequency]} frequency\n\n` +
      `Model: ${PROVIDERS[id].label} · ${model}\n\n` +
      `${destinationOf(id, s.compatibleBaseUrl)}\n\n[Ask about this code now](command:ponder.askNow) · ${links}`,
    warning: false,
    command: 'ponder.toggle',
  };
}
