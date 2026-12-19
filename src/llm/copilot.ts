import * as vscode from 'vscode';
import { COPILOT_LIST_TIMEOUT_MS } from './copilotRetry';
import { withDeadline } from './deadline';

/**
 * True if GitHub Copilot exposes at least one chat model through the VS Code
 * Language Model API. This does not trigger the consent prompt — that only
 * happens on the first `sendRequest` (step 3). A check that doesn't answer within
 * `COPILOT_LIST_TIMEOUT_MS` counts as unavailable, so the status bar never waits for good.
 */
export async function isCopilotAvailable(): Promise<boolean> {
  try {
    const models = await withDeadline(Promise.resolve(vscode.lm.selectChatModels({ vendor: 'copilot' })), COPILOT_LIST_TIMEOUT_MS);
    return models.length > 0;
  } catch {
    return false;
  }
}
