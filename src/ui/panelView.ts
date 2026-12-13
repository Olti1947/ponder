import * as vscode from 'vscode';
import { Conversation } from '../tutor/conversation';
import { panelState } from '../tutor/panelState';
import { PanelStatus, parseFromPanel, sessionAfterQuestion, ToPanel } from './panel/protocol';
import { Question } from '../llm/prompts';
import { QuestionPresenter } from './questionPresenter';

/**
 * The side panel (SPEC §9): a webview view in Ponder's own activity-bar container. It shows the
 * waiting question and never opens or takes focus by itself; a badge on the icon says a
 * question is waiting. The learner answers, takes hints and disagrees here (`Conversation`).
 */
/** Where the learner put the panel: the primary or secondary sidebar, or the bottom panel. */
export type PanelLocation = 'sidebar' | 'secondary' | 'panel';
export const PANEL_LOCATIONS: readonly PanelLocation[] = ['sidebar', 'secondary', 'panel'];
const CLOSE_COMMAND: Record<PanelLocation, string> = {
  sidebar: 'workbench.action.closeSidebar',
  secondary: 'workbench.action.closeAuxiliaryBar',
  panel: 'workbench.action.closePanel',
};

export class PanelView implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'ponder.panel';
  private view?: vscode.WebviewView;
  /** The session starts with the first question, and again after an hour without one. */
  private sessionStartedAt?: number;
  private lastQuestionAt?: number;
  private lastQuestion?: Question;
  private status: PanelStatus = { kind: 'ready' };
  /** × was clicked while a question waits: where to close once the learner agrees to dismiss it. */
  private closing?: PanelLocation;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly presenter: QuestionPresenter,
    private readonly conversation: Conversation,
    /** The learner opened the question's code: counts as engagement (resets the dismissal streak). */
    private readonly onEngage: () => void,
  ) {
    this.disposables = [
      vscode.window.registerWebviewViewProvider(PanelView.viewId, this),
      // The conversation follows the presenter's question, so this fires for both.
      conversation.onDidChange(() => this.questionChanged()),
    ];
  }

  /** Whether Ponder can ask right now (on, off, or needing a model), so the empty panel's advice fits. */
  setStatus(status: PanelStatus): void {
    if (JSON.stringify(status) === JSON.stringify(this.status)) return;
    this.status = status;
    this.update();
  }

  /** Minimize (−): hides the panel's area. The question stays in the editor, status bar and badge. */
  async minimize(where: PanelLocation): Promise<void> {
    this.closing = undefined;
    await vscode.commands.executeCommand(CLOSE_COMMAND[where]);
  }

  /**
   * Close (×): with a question waiting, the panel first asks (inline, not a modal dialog) whether
   * to dismiss it; without one, it just hides the panel's area.
   */
  async close(where: PanelLocation): Promise<void> {
    if (!this.presenter.waiting) {
      await this.minimize(where);
      return;
    }
    this.closing = where;
    this.update();
  }

  private questionChanged(): void {
    // The question went away by itself: nothing left to confirm.
    if (!this.presenter.waiting) this.closing = undefined;
    const question = this.presenter.current?.question;
    if (question && question !== this.lastQuestion) {
      const now = Date.now();
      this.sessionStartedAt = sessionAfterQuestion(this.sessionStartedAt, this.lastQuestionAt, now);
      this.lastQuestionAt = now;
    }
    this.lastQuestion = question;
    this.update();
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
      else if (msg.type === 'showInCode') {
        if (this.presenter.waiting) this.onEngage();
        void this.presenter.revealCode();
      } else if (msg.type === 'dismiss') this.presenter.dismiss();
      else if (msg.type === 'turnOn') void vscode.commands.executeCommand('ponder.toggle');
      else if (msg.type === 'setUp') void vscode.commands.executeCommand('ponder.switchProvider');
      else if (msg.type === 'hint') this.conversation.hint();
      else if (msg.type === 'answer') void this.conversation.answer(msg.text);
      else if (msg.type === 'disagree') void this.conversation.disagree();
      else if (msg.type === 'openLink') {
        // Only links Ponder built itself (https, fixed documentation sites), never one from elsewhere.
        if (this.conversation.isOwnLink(msg.url)) void vscode.env.openExternal(vscode.Uri.parse(msg.url, true));
      } else if (msg.type === 'cancelClose') {
        this.closing = undefined;
        this.update();
      } else if (msg.type === 'confirmClose' && this.closing) {
        const where = this.closing;
        this.closing = undefined;
        this.presenter.dismiss();
        void vscode.commands.executeCommand(CLOSE_COMMAND[where]);
      }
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
    void this.view.webview.postMessage({
      type: 'state',
      state: { ...panelState(this.conversation.view, this.sessionStartedAt, this.status), ...(this.closing ? { confirmingClose: true } : {}) },
    } satisfies ToPanel);
    this.view.badge = this.presenter.waiting ? { value: 1, tooltip: '1 question' } : undefined;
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
