import * as vscode from 'vscode';
import { readSettings, SECTION } from '../config';
import { findPatterns } from '../tutor/patterns';
import { progressStats } from '../tutor/progressStats';
import { ResultStore } from '../tutor/resultStore';
import { SelfLevelStore } from '../tutor/selfLevelStore';
import { parseFromProgress, ToProgress } from './progress/protocol';

/**
 * Ponder: Show progress. An editor tab with how many questions Ponder asked, of which types,
 * and how the answers went (SPEC §8), computed from the result records by `progressStats`.
 * One tab at a time; it updates as results come in. Opens only when the learner asks.
 */
export class ProgressView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly store: ResultStore,
    private readonly selfLevel: SelfLevelStore,
  ) {
    this.disposables = [
      store.onDidChange(() => this.update()),
      selfLevel.onDidChange(() => this.update()),
      // A muted type is no longer offered for muting.
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.mutedCategories`)) this.update();
      }),
    ];
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal();
      return;
    }
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    const panel = vscode.window.createWebviewPanel('ponder.progress', 'Ponder: Progress', vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [dist],
    });
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'ponder.svg');
    panel.webview.html = this.html(panel.webview, dist);
    panel.webview.onDidReceiveMessage((raw) => {
      const msg = parseFromProgress(raw);
      if (msg?.type === 'ready') this.update();
      else if (msg?.type === 'resetProfile') void vscode.commands.executeCommand('ponder.resetProfile');
      else if (msg?.type === 'setLevel') void this.selfLevel.pick();
      else if (msg?.type === 'mute') void vscode.commands.executeCommand('ponder.muteCategory', msg.category);
    });
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined;
    });
  }

  private update(): void {
    if (!this.panel) return;
    const records = this.store.all();
    void this.panel.webview.postMessage({
      type: 'stats',
      stats: progressStats(records),
      declared: this.selfLevel.get(),
      patterns: findPatterns(records, readSettings().mutedCategories),
    } satisfies ToProgress);
  }

  private html(webview: vscode.Webview, dist: vscode.Uri): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'progress.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'progress.css'));
    // Only Ponder's own bundled script and stylesheet; nothing from the internet.
    const csp = [
      "default-src 'none'",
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
<title>Ponder: Progress</title>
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
