import * as vscode from 'vscode';
import { readSettings, SECTION } from '../config';
import { summaryFacts, summaryPrompt } from '../llm/summary';
import { findPatterns } from '../tutor/patterns';
import { QuestionEngine } from '../tutor/questionEngine';
import { progressStats } from '../tutor/progressStats';
import { ResultStore } from '../tutor/resultStore';
import { SelfLevelStore } from '../tutor/selfLevelStore';
import { parseFromProgress, SummaryState, ToProgress } from './progress/protocol';

/**
 * Ponder: Show progress. An editor tab with how many questions Ponder asked, of which types,
 * and how the answers went (SPEC §8), computed from the result records by `progressStats`.
 * One tab at a time; it updates as results come in. Opens only when the learner asks.
 */
export class ProgressView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  /** The summary in words, for the facts it was written from: dropped when they change. */
  private summary?: { facts: string; state: SummaryState };
  private abort?: AbortController;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly store: ResultStore,
    private readonly selfLevel: SelfLevelStore,
    private readonly engine: QuestionEngine,
  ) {
    this.disposables = [
      store.onDidChange(() => this.update()),
      selfLevel.onDidChange(() => this.update()),
      // A muted type is no longer offered for muting; Pip can be switched off.
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.mutedCategories`) || e.affectsConfiguration(`${SECTION}.mascot`)) this.update();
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
      else if (msg?.type === 'summarize') void this.summarize();
    });
    panel.onDidDispose(() => {
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.abort?.abort();
      this.summary = undefined;
    });
  }

  /** What the tab shows now, and the facts a summary would be written from. */
  private current() {
    const records = this.store.all();
    const stats = progressStats(records);
    const declared = this.selfLevel.get();
    const patterns = findPatterns(records, readSettings().mutedCategories);
    return { stats, declared, patterns, facts: summaryFacts(stats, patterns, declared) };
  }

  /** "Summarize in words": one model call, only on this click. */
  private async summarize(): Promise<void> {
    if (this.summary?.state.kind === 'busy') return;
    const { stats, facts } = this.current();
    if (stats.overall.asked === 0) return;
    const key = facts.join('\n');
    this.summary = { facts: key, state: { kind: 'busy' } };
    this.update();
    this.abort = new AbortController();
    const outcome = await this.engine.summarize(summaryPrompt(facts), facts, this.abort.signal);
    // Results changed while it was being written: it would describe old numbers.
    if (this.summary?.facts !== key) return;
    this.summary = { facts: key, state: 'text' in outcome ? { kind: 'done', text: outcome.text } : { kind: 'failed', message: outcome.failed } };
    this.update();
  }

  private update(): void {
    if (!this.panel) return;
    const { stats, declared, patterns, facts } = this.current();
    if (this.summary && this.summary.facts !== facts.join('\n')) {
      this.abort?.abort();
      this.summary = undefined;
    }
    void this.panel.webview.postMessage({
      type: 'stats',
      stats,
      declared,
      patterns,
      mascot: readSettings().mascot,
      ...(this.summary ? { summary: this.summary.state } : {}),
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
    this.abort?.abort();
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
