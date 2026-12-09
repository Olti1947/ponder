import * as vscode from 'vscode';
import { readSettings, SECTION } from '../config';
import { Timing } from '../settings';
import { toPathGlob } from '../context/exclusions';
import { countPasted, EditRange, isExternalEdit, linesAfterEdit, newPastedLines } from './editInfo';
import { summarizeChange } from './lineDiff';
import { blockOpenAtEnd, completedBlock, indentMatters, isMidEdit, LineRange } from './syntaxHeuristics';
import {
  cooldownLeftMs,
  Decision,
  gate,
  INITIAL_STATE,
  judgeChange,
  PolicyState,
  recordOffer,
  recordQuestion,
  SkipReason,
} from './triggerPolicy';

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

/** Skips that are expected all the time; logged at debug level so the channel stays readable. */
const QUIET_SKIPS = new Set<SkipReason>(['typing', 'not-code', 'disabled', 'language', 'excluded', 'too-large', 'debugging']);

/** A slow language server must not hold up the decision. */
const SYMBOL_TIMEOUT_MS = 1_500;

interface FileWatch {
  doc: vscode.TextDocument;
  /** The text at the last analysis, when the file was opened, or after a reload or formatter. */
  baseline: string;
  /** Edits since the baseline that no check has looked at yet. */
  pending: boolean;
  /** Lines (trimmed) pasted or completed since the baseline. */
  pasted: Set<string>;
  timer?: NodeJS.Timeout;
  lastEditAt: number;
  /** Lines the last edit ended on, after the edit. */
  lastEditLines: number[];
}

/** Fire just after the cooldown ends, not just before it. */
const COOLDOWN_MARGIN_MS = 250;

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
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(`${SECTION}.enabled`)) this.checkPending();
      }),
      // Edits made while debugging were skipped; look at them once the session ends.
      vscode.debug.onDidTerminateDebugSession(() => {
        if (vscode.debug.activeDebugSession === undefined) this.checkPending();
      }),
    ];
  }

  private track(doc: vscode.TextDocument): void {
    if (!WATCHED_SCHEMES.has(doc.uri.scheme) || this.files.has(key(doc))) return;
    this.files.set(key(doc), { doc, baseline: doc.getText(), pending: false, pasted: new Set(), lastEditAt: 0, lastEditLines: [] });
  }

  private untrack(doc: vscode.TextDocument): void {
    clearTimeout(this.files.get(key(doc))?.timer);
    this.files.delete(key(doc));
  }

  private onEdit(e: vscode.TextDocumentChangeEvent): void {
    if (e.contentChanges.length === 0) return;
    const watch = this.files.get(key(e.document));
    if (!watch) return;
    watch.doc = e.document;

    const edits: EditRange[] = e.contentChanges.map((c) => ({
      startLine: c.range.start.line,
      endLine: c.range.end.line,
      text: c.text,
    }));
    const undoOrRedo = e.reason === vscode.TextDocumentChangeReason.Undo || e.reason === vscode.TextDocumentChangeReason.Redo;
    if (isExternalEdit(edits, e.document.isDirty, undoOrRedo)) {
      // A reload or formatter isn't the learner's code: restart from here, so it never counts
      // as their change. Edits before it are folded in too.
      watch.baseline = e.document.getText();
      watch.pending = false;
      watch.pasted.clear();
      clearTimeout(watch.timer);
      this.log.debug(`baseline reset ${vscode.workspace.asRelativePath(e.document.uri)}: reload or formatter, not counted`);
      return;
    }
    // Pastes and completions count: the learner should understand code they bring in.
    // Their own code copied or moved within the file isn't marked as pasted.
    for (const line of newPastedLines(edits, e.document.getText())) watch.pasted.add(line);

    watch.lastEditAt = Date.now();
    watch.lastEditLines = linesAfterEdit(edits);
    watch.pending = true;
    // While Ponder is off, edits only accumulate; turning it on schedules a check.
    const settings = readSettings();
    if (settings.enabled) this.schedule(watch, settings.timing.pauseMs);
  }

  /** Schedules a check for every file with edits no check has looked at yet. */
  private checkPending(): void {
    const settings = readSettings();
    if (!settings.enabled) return;
    for (const watch of this.files.values()) {
      if (watch.pending) this.schedule(watch, settings.timing.pauseMs);
    }
  }

  private schedule(watch: FileWatch, delayMs: number): void {
    clearTimeout(watch.timer);
    watch.timer = setTimeout(() => {
      watch.timer = undefined;
      this.onPause(watch).catch((err: unknown) => this.log.error(`Ponder: pause check failed: ${String(err)}`));
    }, delayMs);
  }

  private async onPause(watch: FileWatch): Promise<void> {
    const { doc } = watch;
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
      if (gated.action === 'skip' && gated.reason === 'typing') {
        // The pause setting may have grown since the timer started: wait out the rest.
        this.schedule(watch, timing.pauseMs - (now - watch.lastEditAt));
      } else if (gated.action === 'skip' && gated.reason === 'cooldown') {
        this.retryAfterCooldown(watch, timing, now);
      }
      this.report(doc, gated);
      return;
    }

    const version = doc.version;
    const text = doc.getText();
    const change = summarizeChange(watch.baseline, text, indentMatters(doc.languageId));
    const midEdit = isMidEdit(text, doc.languageId, watch.baseline) || hasErrorOnLines(doc.uri, watch.lastEditLines);

    // Symbols cost a language-server round trip: only ask when they could change the answer.
    const block = { text, languageId: doc.languageId, addedLines: change.addedLines };
    let completed = false;
    let decidedAt = now;
    if (change.changedLines > 0 && !midEdit && change.changedLines < timing.minChangedLines) {
      const symbolRanges = await blockSymbolRanges(doc.uri);
      // The world may have moved on during the lookup.
      if (doc.isClosed || this.files.get(key(doc)) !== watch) return;
      if (doc.version !== version) return; // typed again; that edit scheduled a new check
      decidedAt = Date.now();
      // Another file may have used the cooldown meanwhile: the state is shared.
      if (cooldownLeftMs(this.state, timing, decidedAt) > 0) {
        this.retryAfterCooldown(watch, timing, decidedAt);
        this.report(doc, { action: 'skip', reason: 'cooldown', detail: 'another file was analyzed meanwhile' });
        return;
      }
      completed = completedBlock({ ...block, symbolRanges });
    }

    const decision = judgeChange(
      { changedLines: change.changedLines, completedBlock: completed, midEdit, openBlockAtEnd: blockOpenAtEnd(block) },
      timing,
      this.state,
      decidedAt,
    );
    const pasted = countPasted(text, change.addedLines, watch.pasted);
    // Step 3 passes this to contextBuilder, so the model asks whether they understand that code.
    this.report(doc, decision, pasted);
    if (decision.action === 'analyze') {
      watch.baseline = text;
      watch.pending = false;
      watch.pasted.clear();
      // Until step 3 shows real questions, every "would analyze" counts as one for the cooldown.
      this.state = recordQuestion(this.state, decidedAt);
    } else if (decision.action === 'offer') {
      // Step 4 shows "Ready for a question?"; accepting it will analyze and start the cooldown.
      // Until then the change stays pending, and an ignored offer costs nothing.
      this.state = recordOffer(this.state, decidedAt);
    }
  }

  /** Look again when the cooldown ends, so a change made during it isn't lost. */
  private retryAfterCooldown(watch: FileWatch, timing: Timing, now: number): void {
    this.schedule(watch, cooldownLeftMs(this.state, timing, now) + COOLDOWN_MARGIN_MS);
  }

  private report(doc: vscode.TextDocument, d: Decision, pasted = 0): void {
    const name = vscode.workspace.asRelativePath(doc.uri);
    if (d.action !== 'skip') {
      const note = pasted > 0 ? `; ${pasted} pasted or completed line${pasted === 1 ? '' : 's'}` : '';
      this.log.info(`would ${d.action} ${name}: ${d.detail}${note}`);
    } else if (QUIET_SKIPS.has(d.reason)) {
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

function isExcluded(doc: vscode.TextDocument, globs: readonly string[]): boolean {
  return globs.some((g) => vscode.languages.match({ pattern: toPathGlob(g) }, doc) > 0);
}

/**
 * An error where the learner just typed means they are mid-edit. Errors elsewhere (say, a
 * type error they can't fix yet) don't block Ponder.
 */
function hasErrorOnLines(uri: vscode.Uri, lines: readonly number[]): boolean {
  return vscode.languages
    .getDiagnostics(uri)
    .some(
      (d) =>
        d.severity === vscode.DiagnosticSeverity.Error &&
        lines.some((line) => d.range.start.line <= line && d.range.end.line >= line),
    );
}

async function blockSymbolRanges(uri: vscode.Uri): Promise<LineRange[]> {
  type Sym = vscode.DocumentSymbol | vscode.SymbolInformation;
  const request = Promise.resolve(
    vscode.commands.executeCommand<Sym[] | undefined>('vscode.executeDocumentSymbolProvider', uri),
  ).catch(() => undefined);
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), SYMBOL_TIMEOUT_MS);
  });
  const symbols = (await Promise.race([request, timeout]).finally(() => clearTimeout(timer))) ?? [];

  const out: LineRange[] = [];
  const visit = (s: Sym) => {
    const range = 'location' in s ? s.location.range : s.range;
    if (BLOCK_SYMBOLS.has(s.kind)) out.push({ start: range.start.line, end: range.end.line });
    if ('children' in s) s.children.forEach(visit);
  };
  symbols.forEach(visit);
  return out;
}
