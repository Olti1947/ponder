import * as vscode from 'vscode';
import { panelState } from '../tutor/panelState';
import { parseFromPanel, ToPanel } from './panel/protocol';
import { QuestionPresenter } from './questionPresenter';

/**
 * The side panel (SPEC §9): a webview view in Ponder's own activity-bar container. It shows the
 * waiting question and never opens or takes focus by itself; a badge on the icon says a
 * question is waiting. Answering and hints come in step 5 (#7).
 */
export class PanelView implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'ponder.panel';
  private view?: vscode.WebviewView;
  private readonly sessionStartedAt = Date.now();
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly presenter: QuestionPresenter,
  ) {
    this.disposables = [
      vscode.window.registerWebviewViewProvider(PanelView.viewId, this),
      presenter.onDidChangeQuestion(() => this.update()),
    ];
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    view.webview.options = { enableScripts: true, localResourceRoots: [dist] };
    view.webview.html = this.html(view.webview, dist);
    view.webview.onDidReceiveMessage((raw) => {
      const msg = parseFromPanel(raw);
      if (!msg) return;
      if (msg.type === 'ready') this.update();
      else if (msg.type === 'showInCode') void this.presenter.revealCode();
      else if (msg.type === 'dismiss') this.presenter.dismiss();
      // 'hint' and 'answer' arrive with step 5 (#7); the panel doesn't offer them yet.
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
    this.update();
  }

  /**
   * Opens the panel beside the code: only on a click (CodeLens, status bar, Show question).
   * Focus goes back to the editor the learner was in, so their typing isn't interrupted.
   */
  async show(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (this.view) this.view.show(true);
    else await vscode.commands.executeCommand(`${PanelView.viewId}.focus`);
    if (editor) await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
  }

  private update(): void {
    if (!this.view) return;
    const current = this.presenter.current;
    void this.view.webview.postMessage({ type: 'state', state: panelState(current, this.sessionStartedAt) } satisfies ToPanel);
    this.view.badge = current ? { value: 1, tooltip: '1 question' } : undefined;
  }

  private html(webview: vscode.Webview, dist: vscode.Uri): string {
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const script = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'panel.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(dist, 'panel.css'));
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
<title>Ponder</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
