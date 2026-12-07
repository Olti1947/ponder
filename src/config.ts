import * as vscode from 'vscode';
import { normalizeSettings, PonderSettings } from './settings';

export const SECTION = 'ponder';

export function readSettings(): PonderSettings {
  const cfg = vscode.workspace.getConfiguration(SECTION);
  return normalizeSettings({
    enabled: cfg.get('enabled'),
    frequency: cfg.get('frequency'),
    pauseSeconds: explicitValue(cfg, 'pauseSeconds'),
    minChangedLines: explicitValue(cfg, 'minChangedLines'),
    cooldownMinutes: explicitValue(cfg, 'cooldownMinutes'),
    provider: cfg.get('provider'),
    models: cfg.get('models'),
    compatibleBaseUrl: cfg.get('openaiCompatible.baseUrl'),
    languages: cfg.get('languages'),
    excludeGlobs: cfg.get('excludeGlobs'),
  });
}

/**
 * The value the user set, ignoring the package.json default. Timing settings override the
 * frequency preset only when set, so `get()` (which falls back to the default) won't do.
 */
function explicitValue(cfg: vscode.WorkspaceConfiguration, key: string): unknown {
  const i = cfg.inspect(key);
  return i?.workspaceValue ?? i?.globalValue;
}

/**
 * `"scope": "machine"` in package.json: only user settings may set these, so a cloned
 * repository's `.vscode/settings.json` can't redirect the learner's code or key.
 */
const USER_ONLY_KEYS = new Set(['provider', 'models', 'openaiCompatible.baseUrl']);

/**
 * Writes `ponder.<key>`. Goes to user settings, unless the workspace already overrides
 * the value — then it writes there, otherwise the change would have no effect.
 * Ponder's settings use the default "window" scope, which VS Code never reads from
 * folder settings, so there is no folder level to consider.
 */
export async function updateSetting(key: string, value: unknown): Promise<void> {
  const cfg = vscode.workspace.getConfiguration(SECTION);
  const workspaceOverrides = !USER_ONLY_KEYS.has(key) && cfg.inspect(key)?.workspaceValue !== undefined;
  await cfg.update(key, value, workspaceOverrides ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
}

/** Flips `ponder.enabled` and returns the new value. */
export async function toggleEnabled(): Promise<boolean> {
  const next = !readSettings().enabled;
  await updateSetting('enabled', next);
  return next;
}
