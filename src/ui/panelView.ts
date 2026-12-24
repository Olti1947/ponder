import * as vscode from 'vscode';
import { readSettings, SECTION } from '../config';
import { Conversation } from '../tutor/conversation';
import { panelState } from '../tutor/panelState';
import { GoalStore } from '../tutor/goalStore';
import { sessionMarkdown, SessionSummary, summarizeSession } from '../tutor/sessionSummary';
import { PanelStatus, parseFromPanel, ToPanel } from './panel/protocol';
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
/** Reopens an area closed by mistake while looking for the panel's (it reopens on the same view). */
const REOPEN_COMMAND: Record<PanelLocation, string> = {
  sidebar: 'workbench.action.toggleSidebarVisibility',
  secondary: 'workbench.action.toggleAuxiliaryBar',
  panel: 'workbench.action.togglePanel',
};

export class PanelView implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewId = 'ponder.panel';
  private view?: vscode.WebviewView;
  /** The learner opened the session summary; it stays, up to date, until they go back. */
  private showingSummary = false;
  private status: PanelStatus = { kind: 'ready' };
  /** The model is deciding whether to ask. */
  private thinking = false;
  /** × was clicked while a question waits: where to close once the learner agrees to dismiss it. */
  private closing?: PanelLocation;
  /**
   * Where the panel is, once known: from − or × (their menu entries know), or found by Back to
   * the code. VS Code has no API to ask, and no command to close "the area this view is in".
   */
  private location?: PanelLocation;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly presenter: QuestionPresenter,
    private readonly conversation: Conversation,
    /** The learner opened the question's code: counts as engagement (resets the dismissal streak). */
    private readonly onEngage: () => void,
    private readonly goals: GoalStore,
    onDidChangeThinking: vscode.Event<boolean>,
  ) {
    this.disposables = [
      onDidChangeThinking((thinking) => {
        this.thinking = thinking;
        this.update();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.mascot`)) this.update();
      }),
      goals.onDidChange(() => this.update()),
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
    this.location = where;
    await vscode.commands.executeCommand(CLOSE_COMMAND[where]);
  }

  /**
   * Close (×): with a question waiting, the panel first asks (inline, not a modal dialog) whether
   * to dismiss it; without one, it just hides the panel's area.
   */
  async close(where: PanelLocation): Promise<void> {
    this.location = where;
    if (!this.presenter.waiting) {
      await this.minimize(where);
      return;
    }
    this.closing = where;
    // The confirmation is about the question, so show the question.
    this.showingSummary = false;
    this.update();
  }

  /** `Ponder: Summarize session`: the summary in the panel, beside the code. A waiting question stays. */
  async showSummary(): Promise<void> {
    this.closing = undefined;
    this.showingSummary = true;
    this.update();
    await this.open();
  }

  private get summary(): SessionSummary | undefined {
    return summarizeSession(this.conversation.session, Date.now(), this.goals.get());
  }

  /** Opens the summary as a new, unsaved Markdown file: the learner reads it, then saves it or not. */
  private async exportSummary(): Promise<void> {
    const summary = this.summary;
    if (!summary) return;
    const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: sessionMarkdown(summary, Date.now()) });
    await vscode.window.showTextDocument(doc, { preview: false });
  }

  /** The exchange is over: back to the question's code, with the panel out of the way. */
  private async backToCode(): Promise<void> {
    await this.showQuestionCode();
    await this.closeOwnArea();
  }

  /** "Ask me another": a new question about the same file, like Ask about this code now. */
  private async askAnother(): Promise<void> {
    await this.showQuestionCode();
    await vscode.commands.executeCommand('ponder.askAnother');
  }

  /** Focuses the editor with the last question's file, its lines in view. The selection stays. */
  private async showQuestionCode(): Promise<void> {
    const place = this.conversation.place;
    if (!place) return;
    try {
      const visible = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === place.uri.toString());
      const options = { viewColumn: visible?.viewColumn, preserveFocus: false, preview: false };
      const editor = visible
        ? await vscode.window.showTextDocument(visible.document, options)
        : await vscode.window.showTextDocument(place.uri, options);
      const line = Math.min(place.line - 1, editor.document.lineCount - 1);
      editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } catch {
      // The file is gone: closing the panel is still what the learner asked for.
    }
  }

  /**
   * Closes the area the panel is in. Unknown yet: try each and check whether the panel went;
   * an area closed by mistake is reopened at once, on the view it showed. Remembered afterwards.
   */
  private async closeOwnArea(): Promise<void> {
    if (this.location) {
      await vscode.commands.executeCommand(CLOSE_COMMAND[this.location]);
      return;
    }
    for (const where of PANEL_LOCATIONS) {
      if (!this.view?.visible) return;
      await vscode.commands.executeCommand(CLOSE_COMMAND[where]);
      if (!(await this.stillVisible())) {
        this.location = where;
        return;
      }
      await vscode.commands.executeCommand(REOPEN_COMMAND[where]);
    }
  }

  /** Whether the panel is still showing a moment after a close command. */
  private stillVisible(): Promise<boolean> {
    const view = this.view;
    if (!view?.visible) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        sub.dispose();
        resolve(view.visible);
      }, 300);
      const sub = view.onDidChangeVisibility(() => {
        if (view.visible) return;
        clearTimeout(timer);
        sub.dispose();
        resolve(false);
      });
    });
  }

  private questionChanged(): void {
    // The question went away by itself: nothing left to confirm.
    if (!this.presenter.waiting) this.closing = undefined;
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
      else if (msg.type === 'showProgress') void vscode.commands.executeCommand('ponder.showProgress');
      else if (msg.type === 'showSummary' || msg.type === 'closeSummary') {
        this.showingSummary = msg.type === 'showSummary';
        this.update();
      } else if (msg.type === 'exportSummary') void this.exportSummary();
      else if (msg.type === 'setGoal') void this.goals.set(msg.goal);
      else if (msg.type === 'rate') this.conversation.rate(msg.value);
      else if (msg.type === 'mute') void vscode.commands.executeCommand('ponder.muteCategory');
      else if (msg.type === 'turnOn') void vscode.commands.executeCommand('ponder.toggle');
      else if (msg.type === 'setUp') void vscode.commands.executeCommand('ponder.switchProvider');
      else if (msg.type === 'hint') this.conversation.hint();
      else if (msg.type === 'answer') void this.conversation.answer(msg.text);
      else if (msg.type === 'disagree') void this.conversation.disagree();
      else if (msg.type === 'backToCode') void this.backToCode();
      else if (msg.type === 'askAnother') void this.askAnother();
      else if (msg.type === 'openLink') {
        // Only links Ponder built itself (https, fixed documentation sites), never one from elsewhere.
        const inSummary = this.summary?.review.some((r) => r.links.some((l) => l.url === msg.url)) ?? false;
        if (inSummary || this.conversation.isOwnLink(msg.url)) void vscode.env.openExternal(vscode.Uri.parse(msg.url, true));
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
    // They came for the question.
    if (this.showingSummary) {
      this.showingSummary = false;
      this.update();
    }
    await this.open();
  }

  private async open(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (this.view) this.view.show(true);
    else await vscode.commands.executeCommand(`${PanelView.viewId}.focus`);
    if (editor) await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
  }

  private update(): void {
    if (!this.view) return;
    const summary = this.summary;
    void this.view.webview.postMessage({
      type: 'state',
      state: {
        ...panelState(this.conversation.view, this.conversation.session?.startedAt, this.status),
        mascot: readSettings().mascot,
        ...(this.thinking ? { thinking: true } : {}),
        ...(this.closing ? { confirmingClose: true } : {}),
        ...(summary ? { canSummarize: true } : {}),
        ...(this.goals.get() ? { goal: this.goals.get() } : {}),
        ...(this.showingSummary ? { summary: summary ?? 'empty' } : {}),
      },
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
