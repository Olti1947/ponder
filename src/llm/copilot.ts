import * as vscode from 'vscode';

/**
 * True if GitHub Copilot exposes at least one chat model through the VS Code
 * Language Model API. This does not trigger the consent prompt — that only
 * happens on the first `sendRequest` (step 3).
 */
export async function isCopilotAvailable(): Promise<boolean> {
  try {
    const models = await vscode.lm.selectChatModels({ vendor: 'copilot' });
    return models.length > 0;
  } catch {
    return false;
  }
}
