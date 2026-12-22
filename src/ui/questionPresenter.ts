import * as vscode from 'vscode';
import { Trigger } from '../tutor/resultRecord';
import { Question } from '../llm/prompts';
import { AskedQuestion } from '../tutor/questionEngine';
import { codeLensTitle, codeLensTooltip, Edit, followEdits, hoverMarkdown, LineSpan, OFFER_TITLE } from '../tutor/questionState';
import { Offer } from '../watcher/changeTracker';
import { MOVE_MS } from '../watcher/fileMemory';

/** The orange "?" in the margin (design/mockups.html `.owl`). */
const GUTTER_ICON = vscode.Uri.parse(
  'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><circle cx='8' cy='8' r='7' fill='#d9822b'/>" +
        "<text x='8' y='11.6' text-anchor='middle' font-family='Inter,Helvetica,Arial,sans-serif' font-weight='800' font-size='10.5' fill='#ffffff'>?</text></svg>",
    ),
);

const SELECTOR: vscode.DocumentSelector = [{ scheme: 'file' }, { scheme: 'untitled' }, { scheme: 'vscode-remote' }];

interface Shown {
  question: Question;
  uri: vscode.Uri;
  /** 0-based lines in the current document. */
  span: LineSpan;
  /** Those lines' text when the question was asked, to notice when they change. */
  spanText: string[];
  pasted: boolean;
  trigger: Trigger;
  by: AskedQuestion['by'];
}

/** The waiting question and where its lines are now. */
export interface CurrentQuestion {
  question: Question;
  uri: vscode.Uri;
  /** 1-based, inclusive: the question's lines now. */
  span: { startLine: number; endLine: number };
  /** Its current first line, 1-based. */
  line: number;
  pasted: boolean;
  trigger: Trigger;
  /** Who asked it, for its rating. */
  by: AskedQuestion['by'];
  /** Those lines' text when the question was asked. */
  spanText: readonly string[];
}

/**
 * Shows the waiting question in the editor (SPEC §9): a "?" in the margin with the line tinted,
 * a wavy underline, a CodeLens and a hover; and "Ready for a question?" for an offer. Nothing
 * here takes focus or moves the cursor on its own.
 */
export class QuestionPresenter implements vscode.Disposable {
  private shown?: Shown;
  private offer?: Offer;
  /**
   * The question's file just closed. VS Code closes and reopens a document on Save As, rename
   * and a language change; if the same text reopens within `MOVE_MS`, the question moves there.
   */
  private closing?: { text: string; timer: NodeJS.Timeout };
  /** When each document opened, to recognise the new one if it opened before the old closed. */
  private readonly openedAt = new Map<string, number>();
  private readonly marker = vscode.window.createTextEditorDecorationType({
    gutterIconPath: GUTTER_ICON,
    gutterIconSize: 'contain',
    isWholeLine: true,
    backgroundColor: 'rgba(217,130,43,.13)',
    overviewRulerColor: '#d9822b',
    overviewRulerLane: vscode.OverviewRulerLane.Right,
  });
  private readonly underline = vscode.window.createTextEditorDecorationType({
    textDecoration: 'underline wavy #e9a55c',
  });
  private readonly lensesChanged = new vscode.EventEmitter<void>();
  private readonly waitingChanged = new vscode.EventEmitter<void>();
  /** Fires when a question appears or goes away, for the status bar. */
  readonly onDidChangeWaiting = this.waitingChanged.event;
  private readonly questionChanged = new vscode.EventEmitter<void>();
  /** Fires when the question appears, goes away or moves to other lines, for the side panel. */
  readonly onDidChangeQuestion = this.questionChanged.event;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly log: vscode.LogOutputChannel,
    onAsk: vscode.Event<AskedQuestion>,
    onOffer: vscode.Event<Offer | undefined>,
    private readonly onDismiss: () => void,
  ) {
    this.disposables = [
      this.marker,
      this.underline,
      this.lensesChanged,
      this.waitingChanged,
      this.questionChanged,
      onAsk((a) => this.show(a)),
      onOffer((o) => {
        this.offer = o;
        this.lensesChanged.fire();
      }),
      vscode.workspace.onDidChangeTextDocument((e) => this.follow(e)),
      vscode.workspace.onDidOpenTextDocument((doc) => this.opened(doc)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.closed(doc)),
      vscode.window.onDidChangeVisibleTextEditors(() => this.paint()),
      vscode.languages.registerCodeLensProvider(SELECTOR, {
        onDidChangeCodeLenses: this.lensesChanged.event,
        provideCodeLenses: (doc) => this.lenses(doc),
      }),
      vscode.languages.registerHoverProvider(SELECTOR, { provideHover: (doc, pos) => this.hover(doc, pos) }),
    ];
  }

  private opened(doc: vscode.TextDocument): void {
    const now = Date.now();
    this.openedAt.set(doc.uri.toString(), now);
    for (const [k, t] of this.openedAt) if (now - t > MOVE_MS) this.openedAt.delete(k);
    if (this.closing && this.shown && doc.getText() === this.closing.text) this.moveTo(doc);
  }

  private closed(doc: vscode.TextDocument): void {
    this.openedAt.delete(doc.uri.toString());
    if (this.offer?.uri.toString() === doc.uri.toString()) this.offer = undefined;
    if (this.shown?.uri.toString() !== doc.uri.toString()) return;
    const text = doc.getText();
    // Save As or rename may open the new document first: it opened moments ago with the same text.
    const now = Date.now();
    const twin = vscode.workspace.textDocuments.find(
      (d) => d !== doc && !d.isClosed && text !== '' && now - (this.openedAt.get(d.uri.toString()) ?? 0) <= MOVE_MS && d.getText() === text,
    );
    if (twin) {
      this.moveTo(twin);
      return;
    }
    clearTimeout(this.closing?.timer);
    this.closing = { text, timer: setTimeout(() => this.clear('its file was closed'), MOVE_MS) };
  }

  /** The question's file reopened, or reopened under a new name: the question follows it. */
  private moveTo(doc: vscode.TextDocument): void {
    if (!this.shown) return;
    clearTimeout(this.closing?.timer);
    this.closing = undefined;
    const from = this.shown.uri;
    this.shown.uri = doc.uri;
    if (from.toString() !== doc.uri.toString()) this.log.debug(`question moved to ${vscode.workspace.asRelativePath(doc.uri)}`);
    this.paint();
    this.lensesChanged.fire();
  }

  /** The last question went away because the lines it was about changed. */
  lastClearedByEdit = false;

  /** A question is waiting. */
  get waiting(): boolean {
    return this.shown !== undefined;
  }

  /** The waiting question and where its lines are now, for the side panel and answer checking. */
  get current(): CurrentQuestion | undefined {
    const s = this.shown;
    return (
      s && {
        question: s.question,
        uri: s.uri,
        span: { startLine: s.span.start + 1, endLine: s.span.end + 1 },
        line: s.span.start + 1,
        pasted: s.pasted,
        trigger: s.trigger,
        by: s.by,
        spanText: s.spanText,
      }
    );
  }

  private show({ question, doc, text, pasted, trigger, by }: AskedQuestion): void {
    const span = { start: question.anchor.startLine - 1, end: question.anchor.endLine - 1 };
    // One question at a time: a new one replaces the old.
    clearTimeout(this.closing?.timer);
    this.closing = undefined;
    this.shown = { question, uri: doc.uri, span, spanText: text.split('\n').slice(span.start, span.end + 1), pasted, trigger, by };
    this.paint();
    this.lensesChanged.fire();
    this.waitingChanged.fire();
    this.questionChanged.fire();
  }

  /** Removes the question from the editor. */
  clear(why?: string): void {
    clearTimeout(this.closing?.timer);
    this.closing = undefined;
    if (!this.shown) return;
    if (why) this.log.info(`question cleared: ${why}`);
    this.shown = undefined;
    this.paint();
    this.lensesChanged.fire();
    this.waitingChanged.fire();
    this.questionChanged.fire();
  }

  /** "Dismiss": counts toward the back-off (three in a row double the cooldown). */
  dismiss(): void {
    if (!this.shown) return;
    // Before clearing: listeners learn it was dismissed, not that its lines changed.
    this.onDismiss();
    this.clear();
  }

  /** The question's lines move with edits above them, and the question goes when they change. */
  private follow(e: vscode.TextDocumentChangeEvent): void {
    if (!this.shown || e.contentChanges.length === 0 || e.document.uri.toString() !== this.shown.uri.toString()) return;
    const edits: Edit[] = e.contentChanges.map((c) => ({
      startLine: c.range.start.line,
      endLine: c.range.end.line,
      startChar: c.range.start.character,
      endChar: c.range.end.character,
      text: c.text,
    }));
    const next = followEdits(this.shown.span, this.shown.spanText, edits, e.document.getText().split('\n'));
    if (next === 'stale') {
      this.lastClearedByEdit = true;
      this.clear('the lines it was about changed');
      this.lastClearedByEdit = false;
      return;
    }
    if (next.start !== this.shown.span.start || next.end !== this.shown.span.end) {
      this.shown.span = next;
      this.lensesChanged.fire();
      this.questionChanged.fire();
    }
    this.paint();
  }

  private paint(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      const s = this.shown;
      if (!s || editor.document.uri.toString() !== s.uri.toString() || s.span.end >= editor.document.lineCount) {
        editor.setDecorations(this.marker, []);
        editor.setDecorations(this.underline, []);
        continue;
      }
      const first = editor.document.lineAt(s.span.start);
      const last = editor.document.lineAt(s.span.end);
      editor.setDecorations(this.marker, [first.range]);
      editor.setDecorations(this.underline, [
        new vscode.Range(first.range.start.translate(0, first.firstNonWhitespaceCharacterIndex), last.range.end),
      ]);
    }
  }

  private lenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    const lenses: vscode.CodeLens[] = [];
    const s = this.shown;
    if (s && doc.uri.toString() === s.uri.toString() && s.span.start < doc.lineCount) {
      const at = doc.lineAt(s.span.start).range;
      lenses.push(
        new vscode.CodeLens(at, { title: codeLensTitle(s.question), tooltip: codeLensTooltip(s.question), command: 'ponder.showQuestion' }),
        new vscode.CodeLens(at, { title: 'Dismiss', command: 'ponder.dismissQuestion' }),
      );
    }
    const o = this.offer;
    if (!s && o && doc.uri.toString() === o.uri.toString() && o.line < doc.lineCount) {
      lenses.push(new vscode.CodeLens(doc.lineAt(o.line).range, { title: OFFER_TITLE, command: 'ponder.acceptOffer' }));
    }
    return lenses;
  }

  private hover(doc: vscode.TextDocument, pos: vscode.Position): vscode.Hover | undefined {
    const s = this.shown;
    if (!s || doc.uri.toString() !== s.uri.toString() || pos.line < s.span.start || pos.line > s.span.end) return undefined;
    const md = new vscode.MarkdownString(hoverMarkdown(s.question));
    md.isTrusted = { enabledCommands: ['ponder.showQuestion', 'ponder.dismissQuestion', 'ponder.muteCategory'] };
    return new vscode.Hover(md);
  }

  /**
   * "Show in code": brings the question's lines into view, opening the file if needed. It only
   * runs because the learner clicked something; it doesn't change their selection.
   */
  async revealCode(): Promise<void> {
    const s = this.shown;
    if (!s) return;
    const range = new vscode.Range(s.span.start, 0, s.span.end, 0);
    try {
      const editor =
        vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === s.uri.toString()) ??
        (await vscode.window.showTextDocument(s.uri, { preview: false }));
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } catch {
      vscode.window.showWarningMessage("Ponder: the question's file can't be opened any more. Dismiss the question to clear it.");
    }
  }

  dispose(): void {
    clearTimeout(this.closing?.timer);
    for (const d of this.disposables) d.dispose();
  }
}
