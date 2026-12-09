import * as vscode from 'vscode';
import { readSettings, SECTION, syncFrequency, toggleEnabled, updateSetting } from './config';
import { isCopilotAvailable } from './llm/copilot';
import { providerChoices } from './llm/providerChoices';
import {
  ActiveProvider,
  NO_COPILOT_REASON,
  ProviderAvailability,
  resolveProvider,
  unavailableReason,
} from './llm/providerResolver';
import { ApiKeyStore } from './llm/secrets';
import { KeyVendor, PROVIDERS } from './llm/vendors';
import { pickProvider } from './ui/providerPicker';
import { TIMING_KEYS } from './settings';
import { PonderStatusBar } from './ui/statusBar';
import { escapeMarkdown } from './ui/statusBarView';
import { ChangeTracker } from './watcher/changeTracker';

const BASE_URL_SETTING = 'ponder.openaiCompatible.baseUrl';

/** Returns true if the user chose to open the setting. */
async function offerBaseUrlSetting(message: string): Promise<boolean> {
  if (!(await vscode.window.showInformationMessage(`Ponder: ${message}`, 'Open Settings'))) return false;
  void vscode.commands.executeCommand('workbench.action.openSettings', BASE_URL_SETTING);
  return true;
}

export function activate(context: vscode.ExtensionContext): void {
  const apiKeys = new ApiKeyStore(context.secrets);
  const statusBar = new PonderStatusBar();
  const log = vscode.window.createOutputChannel('Ponder', { log: true });

  const availability = async (compatibleBaseUrl: string): Promise<ProviderAvailability> => {
    const [copilotAvailable, keys] = await Promise.all([
      isCopilotAvailable(),
      // A failing keychain (e.g. no keyring on Linux) must not take Copilot down with it.
      apiKeys.storedVendors().catch((err: unknown) => {
        console.error('[Ponder] Could not read SecretStorage:', err);
        return undefined;
      }),
    ]);
    return {
      copilotAvailable,
      storedKeys: keys ?? new Set<KeyVendor>(),
      hasCompatibleBaseUrl: compatibleBaseUrl !== '',
      keychainUnavailable: keys === undefined,
    };
  };

  // Re-reads everything each time; cheap, and avoids stale state between sources.
  // A sequence number drops results from slower, older refreshes. Never rejects.
  let seq = 0;
  const refresh = async (): Promise<ActiveProvider> => {
    const mine = ++seq;
    const settings = readSettings();
    let provider: ActiveProvider;
    try {
      provider = resolveProvider(settings.provider, await availability(settings.compatibleBaseUrl));
    } catch (err) {
      console.error('[Ponder] Refresh failed:', err);
      provider = { kind: 'none', reason: `Ponder hit an unexpected error: ${escapeMarkdown(String(err))}` };
    }
    if (mine === seq) {
      statusBar.render({
        enabled: settings.enabled,
        frequency: settings.frequency,
        provider,
        models: settings.models,
        compatibleBaseUrl: settings.compatibleBaseUrl,
      });
    }
    return provider;
  };

  context.subscriptions.push(
    statusBar,
    log,
    new ChangeTracker(log),
    vscode.commands.registerCommand('ponder.showLog', () => log.show(true)),
    vscode.commands.registerCommand('ponder.toggle', async () => {
      await toggleEnabled();
      await refresh();
    }),

    vscode.commands.registerCommand('ponder.switchProvider', async () => {
      const settings = readSettings();
      const a = await availability(settings.compatibleBaseUrl);
      const choice = await pickProvider(providerChoices(settings.provider, a));
      if (!choice) return;

      // Finish the setup the chosen provider still needs. Switch only once that setup
      // goes ahead, so cancelling leaves the working provider in place.
      let proceed = true;
      if (choice !== 'auto' && unavailableReason(choice, a)) {
        if (choice === 'copilot') {
          vscode.window.showWarningMessage(`Ponder: ${NO_COPILOT_REASON}`);
        } else if (choice === 'openaiCompatible') {
          proceed = await offerBaseUrlSetting('Set the endpoint URL for your OpenAI-compatible server.');
        } else {
          proceed = (await apiKeys.promptAndStore(choice)) !== undefined;
        }
      }
      if (proceed) await updateSetting('provider', choice);
    }),

    vscode.commands.registerCommand('ponder.setApiKey', async () => {
      const vendor = await apiKeys.promptAndStore();
      if (!vendor) return;
      const label = PROVIDERS[vendor].label;
      const active = await refresh();

      if (vendor === 'openaiCompatible' && !readSettings().compatibleBaseUrl) {
        await offerBaseUrlSetting('Key saved. Now set the endpoint URL (ponder.openaiCompatible.baseUrl).');
        return;
      }
      if (active.kind === 'ready' && active.id === vendor) {
        vscode.window.showInformationMessage(`Ponder: ${label} key saved. Ponder is now using ${label}.`);
        return;
      }
      const using = active.kind === 'ready' ? PROVIDERS[active.id].label : 'no model';
      const choice = await vscode.window.showInformationMessage(
        `Ponder: ${label} key saved. Ponder is currently using ${using}.`,
        `Use ${label}`,
      );
      if (choice) await updateSetting('provider', vendor);
    }),

    vscode.commands.registerCommand('ponder.clearApiKey', async () => {
      const vendor = await apiKeys.promptAndClear();
      if (vendor) vscode.window.showInformationMessage(`Ponder: ${PROVIDERS[vendor].label} key removed.`);
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(SECTION)) return;
      const changed = {
        frequency: e.affectsConfiguration(`${SECTION}.frequency`),
        timing: TIMING_KEYS.some((k) => e.affectsConfiguration(`${SECTION}.${k}`)),
      };
      if (changed.frequency || changed.timing) {
        syncFrequency(changed).catch((err: unknown) => log.error(`Ponder: could not update the timing settings: ${String(err)}`));
      }
      void refresh();
    }),
    apiKeys.onDidChange(() => void refresh()),
    vscode.lm.onDidChangeChatModels(() => void refresh()),
  );

  void apiKeys
    .migrate()
    .catch((err: unknown) => console.error('[Ponder] Key migration failed:', err))
    .finally(() => void refresh());
}

export function deactivate(): void {}
