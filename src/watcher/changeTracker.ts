import * as vscode from 'vscode';
import { Trigger } from '../tutor/resultRecord';
import { readSettings, SECTION } from '../config';
import { Timing } from '../settings';
import { toPathGlob } from '../context/exclusions';
import { gitIgnoreStatus, GitIgnoreStatus } from '../context/gitIgnore';
import { AnalyzeOutcome, QuestionEngine } from '../tutor/questionEngine';
import { countPasted, EditRange, isExternalEdit, linesAfterEdit, mayBeReload, newPastedLines, sameAsDisk } from './editInfo';
import { Closed, MOVE_MS, pickResume, prune } from './fileMemory';
import { summarizeChange } from './lineDiff';
import { blockOpenAtEnd, completedBlock, indentMatters, isMidEdit, LineRange } from './syntaxHeuristics';
import {
  cooldownLeftMs,
  Decision,
  gate,
  INITIAL_STATE,
  judgeChange,
  MAX_LINES,
  PolicyState,
  recordAnswer,
  recordDismissal,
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
const QUIET_SKIPS = new Set<SkipReason>(['typing', 'not-code', 'disabled', 'language', 'excluded', 'too-large', 'debugging', 'answering']);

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
  /** What git said about the file, once it gave a final answer (checked before the first analysis). */
  gitIgnored?: Exclude<GitIgnoreStatus, 'retry'>;
  /** When this document was opened, and last saved. */
  openedAt: number;
  savedAt: number;
  /** A running check whether the last edit was a reload from disk; a pause waits for it. */
  reloadCheck?: Promise<void>;
}

/** After a possible reload matches the disk, wait this long for a save event that would explain the match. */
const SAVE_SETTLE_MS = 500;
/** A disk read slower than this (network drive, sleeping remote) leaves the edit counted. */
const RELOAD_READ_MS = 2_000;

/** "Ready for a question?" shown above the code Ponder isn't sure is finished (SPEC §5). */
export interface Offer {
  uri: vscode.Uri;
  /** 0-based line the offer sits above. */
  line: number;
}

/** What "Ask about this code now" did, so the command can say so. */
export type AskNowOutcome = AnalyzeOutcome | 'off' | 'excluded' | 'too-long' | 'git-retry' | 'cannot-check' | 'not-watched';

/** Fire just after the cooldown ends, not just before it. */
const COOLDOWN_MARGIN_MS = 250;

/**
 * Watches edits and, after each pause, asks the trigger policy whether to analyze the change;
 * if so, the question engine sends it to the model. Typing only restarts a timer; the diff runs
 * once per pause, so there is no lag.
 */
export class ChangeTracker implements vscode.Disposable {
  private readonly files = new Map<string, FileWatch>();
  /** Files whose document closed recently, so a reopen, rename or Save As can continue them. */
  private readonly closed = new Map<string, Closed<FileWatch>>();
  private state: PolicyState = INITIAL_STATE;
  private readonly disposables: vscode.Disposable[];
  /** Cancels a call in flight when the extension shuts down. */
  private readonly shutdown = new AbortController();
  private readonly offers = new vscode.EventEmitter<Offer | undefined>();
  /** An offer to show, or `undefined` when it no longer stands (typing resumed, a question came). */
  readonly onDidOffer = this.offers.event;
  private offer?: Offer;

  constructor(
    private readonly log: vscode.LogOutputChannel,
    private readonly engine: QuestionEngine,
  ) {
    for (const doc of vscode.workspace.textDocuments) this.track(doc);
    this.disposables = [
      vscode.workspace.onDidOpenTextDocument((doc) => this.track(doc)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.untrack(doc)),
      vscode.workspace.onDidChangeTextDocument((e) => this.onEdit(e)),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        const watch = this.files.get(key(doc));
        if (watch) watch.savedAt = Date.now();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration(`${SECTION}.enabled`)) return;
        // Off means off: an offer made before can't be accepted any more.
        if (!readSettings().enabled) this.setOffer(undefined);
        this.checkPending();
      }),
      // Edits made while debugging were skipped; look at them once the session ends.
      vscode.debug.onDidTerminateDebugSession(() => {
        if (vscode.debug.activeDebugSession === undefined) this.checkPending();
      }),
    ];
  }

  private track(doc: vscode.TextDocument): void {
    if (!WATCHED_SCHEMES.has(doc.uri.scheme) || this.files.has(key(doc))) return;
    const now = Date.now();
    const text = doc.getText();
    const prev = pickResume(this.closed.values(), key(doc), text, now);
    this.closed.delete(key(doc)); // either continued below, or stale: the file changed meanwhile
    if (prev) {
      this.closed.delete(prev.key);
      this.adopt(prev.state, doc, prev.key);
      return;
    }
    this.files.set(key(doc), {
      doc,
      baseline: text,
      pending: false,
      pasted: new Set(),
      lastEditAt: 0,
      lastEditLines: [],
      openedAt: now,
      savedAt: 0,
    });
    this.log.debug(`watching ${vscode.workspace.asRelativePath(doc.uri)} (${doc.languageId})`);
  }

  /**
   * Remembers a closing document: VS Code closes and reopens documents when their language
   * changes, on Save As and on rename, and the changes Ponder hasn't looked at must survive.
   */
  private untrack(doc: vscode.TextDocument): void {
    const watch = this.files.get(key(doc));
    if (!watch) return;
    clearTimeout(watch.timer);
    watch.timer = undefined;
    this.files.delete(key(doc));
    const now = Date.now();
    const text = doc.getText();

    // Save As or rename may open the new document first: hand over to it if it is that one,
    // opened moments ago with the same text and not edited yet.
    for (const [k, other] of this.files) {
      if (other.lastEditAt === 0 && now - other.openedAt <= MOVE_MS && text !== '' && other.doc.getText() === text) {
        this.files.delete(k);
        this.adopt(watch, other.doc, key(doc));
        return;
      }
    }
    this.closed.set(key(doc), { key: key(doc), text, closedAt: now, state: watch });
    prune(this.closed, now);
  }

  /** Continues `watch` in `doc`, which is the same file reopened or the file under its new name. */
  private adopt(watch: FileWatch, doc: vscode.TextDocument, fromKey: string): void {
    const moved = fromKey !== key(doc);
    watch.doc = doc;
    // A new path may be ignored by git where the old one wasn't (or was untitled).
    if (moved) watch.gitIgnored = undefined;
    this.files.set(key(doc), watch);
    const name = vscode.workspace.asRelativePath(doc.uri);
    this.log.debug(`continuing ${name} (${doc.languageId})${moved ? `, moved from ${fromKey}` : ''}`);
    const settings = readSettings();
    if (watch.pending && settings.enabled) this.schedule(watch, settings.timing.pauseMs);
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
    if (isExternalEdit(edits)) {
      // A formatter or replace-all isn't the learner's code: restart from here.
      this.resetBaseline(watch, 'a formatter, replace-all or rename changed many places at once');
      return;
    }
    const undoOrRedo = e.reason === vscode.TextDocumentChangeReason.Undo || e.reason === vscode.TextDocumentChangeReason.Redo;
    if (mayBeReload(e.document.isDirty, undoOrRedo, e.document.uri.scheme)) {
      // Counted as the learner's edit for now; undone only if the disk confirms a reload.
      watch.reloadCheck = this.checkReload(watch, e.document.version, Date.now());
    }
    // Pastes and completions count: the learner should understand code they bring in.
    // Their own code copied or moved within the file isn't marked as pasted.
    for (const line of newPastedLines(edits, e.document.getText())) watch.pasted.add(line);

    // An ignored offer disappears when typing resumes (SPEC §5).
    if (this.offer?.uri.toString() === key(e.document)) this.setOffer(undefined);
    watch.lastEditAt = Date.now();
    watch.lastEditLines = linesAfterEdit(edits);
    watch.pending = true;
    // While Ponder is off, edits only accumulate; turning it on schedules a check.
    const settings = readSettings();
    if (settings.enabled) this.schedule(watch, settings.timing.pauseMs);
  }

  /**
   * Restarts the count from the current text, so what just happened never counts as the
   * learner's change. Edits before it are folded in too.
   */
  private resetBaseline(watch: FileWatch, why: string): void {
    watch.baseline = watch.doc.getText();
    watch.pending = false;
    watch.pasted.clear();
    clearTimeout(watch.timer);
    this.log.info(`starting point reset for ${vscode.workspace.asRelativePath(watch.doc.uri)}: ${why}, not counted`);
  }

  /**
   * Reads the saved file and compares it with the editor. Equal: VS Code reloaded the file
   * (git checkout, revert, a change made outside VS Code), so it isn't the learner's change.
   * Different: a normal edit, which stays counted. If the learner typed meanwhile, it stays
   * counted too: Ponder can't tell which part was the reload.
   */
  private async checkReload(watch: FileWatch, version: number, editedAt: number): Promise<void> {
    const { doc } = watch;
    let disk: string | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
      // Decoded the way VS Code reads this file, so a non-UTF-8 file can match too.
      const read = Promise.resolve(vscode.workspace.fs.readFile(doc.uri)).then((bytes) =>
        vscode.workspace.decode(bytes, { encoding: doc.encoding }),
      );
      const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), RELOAD_READ_MS);
      });
      disk = await Promise.race([read, timeout]);
    } catch {
      return; // can't read or decode it (deleted, binary): keep the edit
    } finally {
      clearTimeout(timer);
    }
    if (disk === undefined) return; // too slow: keep the edit, and let the pause go ahead
    const stillSame = () => !doc.isClosed && this.files.get(key(doc)) === watch && doc.version === version;
    if (!stillSame() || !sameAsDisk(doc.getText(), disk)) return;
    // A save right after the edit (auto-save, Cmd+S) also makes the disk match. Give its save
    // event a moment to arrive: a save after the edit means it was the learner's edit after all.
    await new Promise((resolve) => setTimeout(resolve, SAVE_SETTLE_MS));
    if (!stillSame() || watch.savedAt >= editedAt) return;
    this.resetBaseline(watch, 'the file was reloaded from disk (git checkout, revert…)');
  }

  /** Schedules a check for every file with edits no check has looked at yet. */
  /**
   * Whether the learner is in the middle of answering a question. Automatic questions and offers
   * wait meanwhile, so a new question can't replace the one they're working on; Ask now still can.
   */
  isAnswering: () => boolean = () => false;

  /** The learner finished answering: changes made meanwhile are looked at now. */
  answeringEnded(): void {
    this.checkPending();
  }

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
    // A reload check still running decides whether the last edit counts: wait for it.
    if (watch.reloadCheck) await watch.reloadCheck;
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
        excluded: isExcluded(doc, settings.excludeGlobs) || watch.gitIgnored === 'ignored' || watch.gitIgnored === 'cannot-check',
        lineCount: doc.lineCount,
        debugging: vscode.debug.activeDebugSession !== undefined,
        answering: this.isAnswering(),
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
    if (decision.action === 'analyze') {
      const git = await this.gitCheck(watch);
      if (git === 'retry') {
        // Git isn't ready: look again after another pause rather than send a file it may ignore.
        this.schedule(watch, timing.pauseMs);
        return;
      }
      if (git !== 'not-ignored') return;
      this.report(doc, decision, pasted);
      await this.send(watch, version, text, change.addedLines, pasted, 'auto');
      return;
    }
    this.report(doc, decision, pasted);
    if (decision.action === 'offer') {
      // Above the code that changed, or where the learner last typed.
      const line = Math.min(...(change.addedLines.size > 0 ? change.addedLines : new Set(watch.lastEditLines.length ? watch.lastEditLines : [0])));
      this.setOffer({ uri: doc.uri, line });
      // Step 4 shows "Ready for a question?"; accepting it will analyze and start the cooldown.
      // Until then the change stays pending, and an ignored offer costs nothing.
      this.state = recordOffer(this.state, decidedAt);
    }
  }

  /**
   * Sends the change to the model. Afterwards the baseline moves on, so the same change is
   * never sent twice, unless the call failed: then it stays pending for the next pause. If
   * another call is running, the change is looked at again once the cooldown allows.
   */
  private async send(
    watch: FileWatch,
    version: number,
    text: string,
    addedLines: ReadonlySet<number>,
    pastedLines: number,
    trigger: Trigger,
    focus?: { startLine: number; endLine: number } | 'file',
    another = false,
  ): Promise<AnalyzeOutcome> {
    const outcome = await this.engine.analyze(
      { doc: watch.doc, before: watch.baseline, after: text, addedLines, pastedLines, focus, trigger, another },
      this.shutdown.signal,
      // The cooldown starts when a call really starts, so other files wait instead of calling
      // meanwhile. A reply of {"ask": false} keeps it running too: at most one call per window.
      () => (this.state = recordQuestion(this.state, Date.now())),
    );
    if (outcome === 'asked') this.setOffer(undefined);
    if (outcome === 'busy') {
      this.log.info(`skip ${vscode.workspace.asRelativePath(watch.doc.uri)}: another question is being prepared`);
      if (watch.pending) this.retryAfterCooldown(watch, readSettings().timing, Date.now());
    } else if (outcome !== 'failed' && this.files.get(key(watch.doc)) === watch) {
      watch.baseline = text;
      watch.pasted.clear();
      // Edits made during the call stay pending; their pause already scheduled a check.
      if (watch.doc.version === version) watch.pending = false;
    }
    return outcome;
  }

  private setOffer(offer: Offer | undefined): void {
    if (offer === undefined && this.offer === undefined) return;
    this.offer = offer;
    this.offers.fire(offer);
  }

  /**
   * "Ready for a question?" clicked: analyzes the change it was offered for. It was already
   * judged worth an offer, so the pause, threshold and cooldown don't apply again.
   */
  async acceptOffer(): Promise<AskNowOutcome> {
    const offer = this.offer;
    this.setOffer(undefined);
    if (!readSettings().enabled) return 'off';
    this.recordEngagement('accepted an offer');
    const watch = offer && this.files.get(offer.uri.toString());
    if (!watch) return 'not-watched';
    const doc = watch.doc;
    if (isExcluded(doc, readSettings().excludeGlobs)) return 'excluded';
    const git = await this.gitCheck(watch);
    if (git !== 'not-ignored') return git === 'ignored' ? 'excluded' : git === 'retry' ? 'git-retry' : 'cannot-check';
    const text = doc.getText();
    const change = summarizeChange(watch.baseline, text, indentMatters(doc.languageId));
    return this.send(watch, doc.version, text, change.addedLines, countPasted(text, change.addedLines, watch.pasted), 'offer');
  }

  /** The learner dismissed a question: three in a row double the cooldown (SPEC §5). */
  recordDismissal(): void {
    this.state = recordDismissal(this.state);
    this.log.info(`question dismissed (${this.state.dismissStreak} in a row)`);
  }

  /**
   * The learner engaged with Ponder (asked for a question, accepted an offer, opened one; from
   * step 5 also answered one): the dismissal streak starts over, so "three in a row" means it.
   */
  recordEngagement(why: string): void {
    if (this.state.dismissStreak === 0) return;
    this.state = recordAnswer(this.state);
    this.log.info(`dismissal streak reset: ${why}`);
  }

  /**
   * "Ponder: Ask about this code now": analyzes without waiting for a pause, a threshold or
   * the cooldown. With a selection the question is about those lines; without one, about the
   * whole file. Starts the cooldown like any question.
   */
  /**
   * `another`: "Ask me another" after a question ended. The selection is ignored (it is usually
   * the one the last question was asked about), and the model is told to ask about something else.
   */
  async askNow(editor: vscode.TextEditor, another = false): Promise<AskNowOutcome> {
    this.recordEngagement(another ? 'asked for another question' : 'asked for a question');
    const doc = editor.document;
    const watch = this.files.get(key(doc));
    if (!watch) return 'not-watched';
    if (doc.lineCount > MAX_LINES) return 'too-long';
    if (isExcluded(doc, readSettings().excludeGlobs)) return 'excluded';
    const git = await this.gitCheck(watch);
    if (git !== 'not-ignored') return git === 'ignored' ? 'excluded' : git === 'retry' ? 'git-retry' : 'cannot-check';

    const text = doc.getText();
    const change = summarizeChange(watch.baseline, text, indentMatters(doc.languageId));
    const sel = editor.selection;
    // A selection ending at the start of a line (whole lines selected) doesn't include that line.
    const lastLine = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line - 1 : sel.end.line;
    // Nothing selected means the whole file.
    const focus = sel.isEmpty || another ? ('file' as const) : { startLine: sel.start.line + 1, endLine: lastLine + 1 };
    // A file too long to send whole is cut around the latest change, else around the cursor.
    const lines = change.addedLines.size > 0 ? change.addedLines : new Set([sel.active.line]);
    return this.send(watch, doc.version, text, lines, countPasted(text, change.addedLines, watch.pasted), 'asked', focus, another);
  }

  /**
   * Asks git once per file whether it ignores it, and keeps a final answer. Only `not-ignored`
   * may be sent; `retry` is asked again next time.
   */
  private async gitCheck(watch: FileWatch): Promise<GitIgnoreStatus> {
    if (watch.gitIgnored === undefined) this.log.debug(`checking .gitignore for ${vscode.workspace.asRelativePath(watch.doc.uri)}`);
    const status = watch.gitIgnored ?? (await gitIgnoreStatus(watch.doc.uri));
    if (status !== 'retry') watch.gitIgnored = status;
    const detail: Record<GitIgnoreStatus, string | undefined> = {
      'not-ignored': undefined,
      ignored: 'git ignores this file',
      retry: "git isn't ready to say whether it ignores this file; trying again later",
      'cannot-check': "Ponder can't check .gitignore for a file on another machine, so it never sends it",
    };
    if (detail[status]) this.report(watch.doc, { action: 'skip', reason: 'excluded', detail: detail[status] });
    return status;
  }

  /** Look again when the cooldown ends, so a change made during it isn't lost. */
  private retryAfterCooldown(watch: FileWatch, timing: Timing, now: number): void {
    this.schedule(watch, cooldownLeftMs(this.state, timing, now) + COOLDOWN_MARGIN_MS);
  }

  private report(doc: vscode.TextDocument, d: Decision, pasted = 0): void {
    const name = vscode.workspace.asRelativePath(doc.uri);
    if (d.action !== 'skip') {
      const note = pasted > 0 ? `; ${pasted} pasted or completed line${pasted === 1 ? '' : 's'}` : '';
      // Offers become "Ready for a question?" in step 4.
      this.log.info(`${d.action === 'analyze' ? 'analyzing' : 'would offer'} ${name}: ${d.detail}${note}`);
    } else if (QUIET_SKIPS.has(d.reason)) {
      this.log.debug(`skip ${name}: ${d.reason} (${d.detail})`);
    } else {
      this.log.info(`skip ${name}: ${d.reason} (${d.detail})`);
    }
  }

  dispose(): void {
    this.shutdown.abort();
    this.offers.dispose();
    this.closed.clear();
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
