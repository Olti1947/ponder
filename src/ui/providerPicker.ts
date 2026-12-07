import * as vscode from 'vscode';
import { ProviderChoice } from '../llm/providerChoices';
import { ProviderSetting } from '../settings';

/** Shows the provider quick pick. Returns the chosen `ponder.provider` value. */
export async function pickProvider(choices: ProviderChoice[]): Promise<ProviderSetting | undefined> {
  const picked = await vscode.window.showQuickPick(
    choices.map((c) => ({
      label: `${c.current ? '$(check)' : '$(blank)'} ${c.label}`,
      description: c.ready ? c.status : `$(warning) ${c.status}`,
      detail: c.detail,
      setting: c.setting,
    })),
    { title: 'Ponder: Which model should Ponder use?', ignoreFocusOut: true },
  );
  return picked?.setting;
}
