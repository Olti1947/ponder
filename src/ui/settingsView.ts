import * as vscode from 'vscode';
import { readSettings, SECTION, updateSetting } from '../config';
import { copilotFamilies } from '../llm/copilot';
import type { ProviderAvailability } from '../llm/providerResolver';
import { ApiKeyStore } from '../llm/secrets';
import { GoalStore } from '../tutor/goalStore';
import type { LearnerSummary } from '../tutor/learnerProfile';
import { ResultStore } from '../tutor/resultStore';
import { SelfLevelStore } from '../tutor/selfLevelStore';
import { FromSettings, parseFromSettings, ToSettings, writesFor } from './settings/protocol';
import { settingsState } from './settings/state';

export interface SettingsSources {
  apiKeys: ApiKeyStore;
  goals: GoalStore;
  selfLevel: SelfLevelStore;
  results: ResultStore;
  learner: () => LearnerSummary | undefined;
  availability: (compatibleBaseUrl: string) => Promise<ProviderAvailability>;
}

/**
 * Ponder: Open Settings (SPEC §10b). An editor tab that shows and writes the `ponder.*` settings;
 * a change made elsewhere shows up here too. One tab at a time, opened only on request. It learns
 * which vendors have a key, never a key: keys are set by the existing commands.
 */
export class SettingsView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private known?: { availability: ProviderAvailability; copilotModels: string[] };
  /** Drops the result of an older, slower check. */
  private check = 0;
  /** Changes are saved one after another, so each starts from the one before. */
  private saving: Promise<void> = Promise.resolve();
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly log: vscode.LogOutputChannel,
    private readonly from: SettingsSources,
  ) {
    this.disposables = [
      from.goals.onDidChange(() => this.post()),
      from.selfLevel.onDidChange(() => this.post()),
      from.results.onDidChange(() => this.post()),
      from.apiKeys.onDidChange(() => void this.lookAgain()),
      vscode.lm.onDidChangeChatModels(() => void this.lookAgain()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(SECTION)) return;
        this.post();
        if (e.affectsConfiguration(`${SECTION}.openaiCompatible.baseUrl`)) void this.lookAgain();
      }),
    ];
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      return;
    }
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    const panel = vscode.window.createWebviewPanel('ponder.settings', 'Ponder Settings', vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [dist],
    });
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'ponder.svg');
    panel.webview.onDidReceiveMessage((raw) => {
      const msg = parseFromSettings(raw);
      if (msg) this.handle(msg);
    });
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined;
    });
    panel.webview.html = this.html(panel.webview, dist);
  }

  private handle(msg: FromSettings): void {
    switch (msg.type) {
      case 'ready':
        // Shows the settings at once; the providers follow when Copilot and the keychain answer.
        this.post();
        void this.lookAgain();
        return;
      case 'setApiKey':
        void vscode.commands.executeCommand('ponder.setApiKey');
        return;
      case 'clearApiKey':
        void vscode.commands.executeCommand('ponder.clearApiKey');
        return;
      case 'setLevel':
        void this.from.selfLevel.pick();
        return;
      case 'allSettings':
        void vscode.commands.executeCommand('workbench.action.openSettings', SECTION);
        return;
      default:
        this.saving = this.saving.then(() => this.save(msg));
    }
  }

  private async save(msg: FromSettings): Promise<void> {
    try {
      if (msg.type === 'goal') await this.from.goals.set(msg.goal);
      else for (const { key, value } of writesFor(msg, readSettings())) await updateSetting(key, value);
    } catch (err) {
      // E.g. settings.json has a syntax error or unsaved changes.
      this.log.error(`Ponder: could not save from the settings page (${msg.type}): ${String(err)}`);
      void vscode.window.showErrorMessage("Ponder: couldn't save that setting. Check that your settings.json has no errors or unsaved changes.");
      this.post(true);
    }
  }

  private async lookAgain(): Promise<void> {
    if (!this.panel) {
      // Looked up afresh when the page opens.
      this.known = undefined;
      return;
    }
    const mine = ++this.check;
    const [availability, copilotModels] = await Promise.all([
      this.from.availability(readSettings().compatibleBaseUrl),
      copilotFamilies(),
    ]);
    if (mine !== this.check) return;
    this.known = { availability, copilotModels };
    this.post();
  }

  private post(reset = false): void {
    if (!this.panel) return;
    const state = settingsState({
      settings: readSettings(),
      availability: this.known?.availability,
      copilotModels: this.known?.copilotModels ?? [],
      learner: this.from.learner(),
      declared: this.from.selfLevel.get(),
      goal: this.from.goals.get(),
    });
    void this.panel.webview.postMessage({ type: 'state', state, ...(reset ? { reset } : {}) } satisfies ToSettings);
  }

  private html(webview: vscode.Webview, dist: vscode.Uri): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'settings.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'settings.css'));
    // Only Ponder's own bundled script and stylesheet; nothing from the internet.
    const csp = [
      "default-src 'none'",
      // The sliders set their fill with an inline style, which React applies through the DOM (allowed).
      `style-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `img-src ${webview.cspSource} data:`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${style}">
<title>Ponder Settings</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }

  dispose(): void {
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
