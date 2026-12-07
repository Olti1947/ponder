import * as vscode from 'vscode';
import { readSettings } from '../config';
import { summarizeChange } from './lineDiff';
import { completedBlock, isMidEdit, LineRange } from './syntaxHeuristics';
import { Decision, gate, INITIAL_STATE, judgeChange, PolicyState, recordQuestion } from './triggerPolicy';

/** Editors Ponder watches: real files, unsaved files, remote files. Not output panels, diffs or git views. */
const WATCHED_SCHEMES = new Set(['file', 'untitled', 'vscode-remote']);

const BLOCK_SYMBOLS = new Set([
  vscode.SymbolKind.Function,
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Struct,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Enum,
]);

/** A slow language server must not hold up the decision. */
const SYMBOL_TIMEOUT_MS = 1_500;

interface FileWatch {
  /** The text at the last analysis (or when the file was opened). */
  baseline: string;
  timer?: NodeJS.Timeout;
  lastEditAt: number;
  lastEditLine: number;
}

/**
 * Watches edits and, after each pause, asks the trigger policy whether Ponder would analyze
 * the change. Typing only restarts a timer; the diff runs once per pause, so there is no lag.
 * Step 2 stops at logging the decision; step 3 sends the change to the model.
 */
export class ChangeTracker implements vscode.Disposable {
  private readonly files = new Map<string, FileWatch>();
  private state: PolicyState = INITIAL_STATE;
  private readonly disposables: vscode.Disposable[];

  constructor(private readonly log: vscode.LogOutputChannel) {
    for (const doc of vscode.workspace.textDocuments) this.track(doc);
    this.disposables = [
      vscode.workspace.onDidOpenTextDocument((doc) => this.track(doc)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.untrack(doc)),
      vscode.workspace.onDidChangeTextDocument((e) => this.onEdit(e)),
    ];
  }

  private track(doc: vscode.TextDocument): void {
    if (!WATCHED_SCHEMES.has(doc.uri.scheme) || this.files.has(key(doc))) return;
    this.files.set(key(doc), { baseline: doc.getText(), lastEditAt: 0, lastEditLine: 0 });
  }

  private untrack(doc: vscode.TextDocument): void {
    clearTimeout(this.files.get(key(doc))?.timer);
    this.files.delete(key(doc));
  }

  private onEdit(e: vscode.TextDocumentChangeEvent): void {
    if (e.contentChanges.length === 0) return;
    const watch = this.files.get(key(e.document));
    if (!watch) return;
    watch.lastEditAt = Date.now();
    watch.lastEditLine = e.contentChanges[0].range.start.line;
    // While Ponder is off, edits only accumulate against the baseline; nothing is scheduled.
    const settings = readSettings();
    if (settings.enabled) this.schedule(e.document, watch, settings.timing.pauseMs);
  }

  private schedule(doc: vscode.TextDocument, watch: FileWatch, delayMs: number): void {
    clearTimeout(watch.timer);
    watch.timer = setTimeout(() => {
      watch.timer = undefined;
      this.onPause(doc, watch).catch((err: unknown) => this.log.error(`Ponder: pause check failed: ${String(err)}`));
    }, delayMs);
  }

  private async onPause(doc: vscode.TextDocument, watch: FileWatch): Promise<void> {
    if (doc.isClosed || this.files.get(key(doc)) !== watch) return;
    const settings = readSettings();
    const { timing } = settings;
    const now = Date.now();

    const gated = gate(
      {
        enabled: settings.enabled,
        languageId: doc.languageId,
        languages: settings.languages,
        excluded: isExcluded(doc, settings.excludeGlobs),
        lineCount: doc.lineCount,
        debugging: vscode.debug.activeDebugSession !== undefined,
        msSinceLastEdit: now - watch.lastEditAt,
      },
      this.state,
      timing,
      now,
    );
    if (gated) {
      // The pause setting may have grown since the timer started: wait out the rest.
      if (gated.analyze === false && gated.reason === 'typing') {
        this.schedule(doc, watch, timing.pauseMs - (now - watch.lastEditAt));
      }
      this.report(doc, gated);
      return;
    }

    const version = doc.version;
    const text = doc.getText();
    const change = summarizeChange(watch.baseline, text);
    const midEdit = isMidEdit(text, doc.languageId) || hasErrorOnLine(doc.uri, watch.lastEditLine);

    // Symbols cost a language-server round trip: only ask when they could change the answer.
    let completed = false;
    if (change.changedLines > 0 && !midEdit && change.changedLines < timing.minChangedLines) {
      const symbolRanges = await blockSymbolRanges(doc.uri);
      if (doc.version !== version) return; // typed again meanwhile; that edit scheduled a new check
      completed = completedBlock({ text, languageId: doc.languageId, addedLines: change.addedLines, symbolRanges });
    }

    const decision = judgeChange({ changedLines: change.changedLines, completedBlock: completed, midEdit }, timing);
    this.report(doc, decision);
    if (decision.analyze) {
      watch.baseline = text;
      // Until step 3 shows real questions, every "would analyze" counts as one for the cooldown.
      this.state = recordQuestion(this.state, now);
    }
  }

  private report(doc: vscode.TextDocument, d: Decision): void {
    const name = vscode.workspace.asRelativePath(doc.uri);
    if (d.analyze) {
      this.log.info(`would analyze ${name}: ${d.detail}`);
    } else if (d.reason === 'typing' || d.reason === 'not-code' || d.reason === 'disabled') {
      this.log.debug(`skip ${name}: ${d.reason} (${d.detail})`);
    } else {
      this.log.info(`skip ${name}: ${d.reason} (${d.detail})`);
    }
  }

  dispose(): void {
    for (const watch of this.files.values()) clearTimeout(watch.timer);
    this.files.clear();
    for (const d of this.disposables) d.dispose();
  }
}

const key = (doc: vscode.TextDocument) => doc.uri.toString();

/** A pattern without `/` (e.g. `.env*`) matches the file name in any folder. */
function isExcluded(doc: vscode.TextDocument, globs: readonly string[]): boolean {
  return globs.some((g) => vscode.languages.match({ pattern: g.includes('/') ? g : `**/${g}` }, doc) > 0);
}

function hasErrorOnLine(uri: vscode.Uri, line: number): boolean {
  return vscode.languages
    .getDiagnostics(uri)
    .some((d) => d.severity === vscode.DiagnosticSeverity.Error && d.range.start.line <= line && d.range.end.line >= line);
}

async function blockSymbolRanges(uri: vscode.Uri): Promise<LineRange[]> {
  type Sym = vscode.DocumentSymbol | vscode.SymbolInformation;
  const request = Promise.resolve(
    vscode.commands.executeCommand<Sym[] | undefined>('vscode.executeDocumentSymbolProvider', uri),
  ).catch(() => undefined);
  const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), SYMBOL_TIMEOUT_MS));
  const symbols = (await Promise.race([request, timeout])) ?? [];

  const out: LineRange[] = [];
  const visit = (s: Sym) => {
    const range = 'location' in s ? s.location.range : s.range;
    if (BLOCK_SYMBOLS.has(s.kind)) out.push({ start: range.start.line, end: range.end.line });
    if ('children' in s) s.children.forEach(visit);
  };
  symbols.forEach(visit);
  return out;
}
