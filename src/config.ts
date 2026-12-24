import * as vscode from 'vscode';
import { frequencySync, normalizeSettings, PonderSettings, RawTiming, TIMING_KEYS } from './settings';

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
    allowFullSolutions: cfg.get('allowFullSolutions'),
    mutedCategories: cfg.get('mutedCategories'),
    categoryPriority: cfg.get('categoryPriority'),
    depth: cfg.get('depth'),
    mascot: cfg.get('mascot'),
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

/**
 * After a change to `ponder.frequency` or a timing setting, writes what keeps them in step
 * (see `frequencySync`). Events fired by these writes are ignored while they run; any that
 * arrive later see settings already in step and write nothing.
 */
let syncing = false;
export async function syncFrequency(changed: { frequency: boolean; timing: boolean }): Promise<void> {
  // User settings are shared by every open window. Only the one the learner is using syncs,
  // or another window could see the preset half-written and switch it to `custom`.
  if (syncing || !vscode.window.state.focused) return;
  const cfg = vscode.workspace.getConfiguration(SECTION);
  const raw: RawTiming = {};
  for (const key of TIMING_KEYS) raw[key] = explicitValue(cfg, key);
  const writes = frequencySync(changed, cfg.get('frequency'), raw);
  if (writes.length === 0) return;

  // Timing values go where the frequency is set, so a workspace frequency stays in that workspace.
  const frequencyInWorkspace = cfg.inspect('frequency')?.workspaceValue !== undefined;
  syncing = true;
  try {
    for (const { key, value } of writes) {
      const inWorkspace = cfg.inspect(key)?.workspaceValue !== undefined;
      if (value === undefined) {
        // Remove it everywhere, or a value in the other scope would show through.
        await cfg.update(key, undefined, vscode.ConfigurationTarget.Global);
        if (inWorkspace) await cfg.update(key, undefined, vscode.ConfigurationTarget.Workspace);
      } else {
        const workspace = inWorkspace || (key !== 'frequency' && frequencyInWorkspace);
        await cfg.update(key, value, workspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
      }
    }
  } finally {
    syncing = false;
  }
}
