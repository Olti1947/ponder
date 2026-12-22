import * as vscode from 'vscode';
import { readSettings } from '../config';
import { Question } from '../llm/prompts';
import { CurrentQuestion, QuestionPresenter } from '../ui/questionPresenter';
import { buildEvaluationPrompt } from './answerEvaluator';
import { Edit, followEdits, LineSpan } from './questionState';
import { addReview, answer, dispute, Ending, evaluated, evaluationFailed, Exchange, hint, needsReview, resultOf, startExchange } from './exchange';
import { PanelConversation } from './panelState';
import { QuestionEngine } from './questionEngine';
import { buildRecord, ResultRecord, Trigger } from './resultRecord';
import { ResultStore } from './resultStore';
import { reviewTurn } from './reviewLinks';
import { Session, sessionForQuestion } from './sessionSummary';
import { buildRating, RatingRecord, RatingValue } from './rating';
import { RatingStore } from './ratingStore';

interface Active {
  question: Question;
  uri: vscode.Uri;
  pasted: boolean;
  trigger: Trigger;
  /** VS Code language ID of its file when it was asked. */
  language: string;
  /** The question's first line, 1-based, as last seen. */
  line: number;
  exchange: Exchange;
  /** Still waiting in the editor. */
  waiting: boolean;
  /** Its result is recorded (or it has none): nothing more is written, except "I disagree". */
  finished: boolean;
  /** The session it was asked in: its result goes there, even if a new session has started since. */
  session: Session;
  /** Its rating slot in `session.ratings`. */
  ratingSlot: { value?: RatingValue };
  /** The stored rating, once written; each change chains on it. */
  rated?: Promise<RatingRecord | undefined>;
  by: CurrentQuestion['by'];
  /** Where its result is in `session.results`. */
  sessionIndex?: number;
  /** The stored record, once written; each change (dispute, fixed afterwards) chains on it. */
  recorded?: Promise<ResultRecord | undefined>;
}

/** After a question ends: its lines, to notice the learner changing them (`fixedAfter`). */
interface Watch {
  active: Active;
  uri: string;
  span: LineSpan;
  spanText: string[];
  until: number;
}

/** How long after a question ends a change to its lines still counts as fixing it. */
const FIX_WINDOW_MS = 30 * 60_000;

/**
 * The exchange about the current question (SPEC §3): answers checked by the model, hints from
 * the ladder, "I disagree", and the result record when it ends (SPEC §8). The side panel shows
 * it; the editor marker stays with `QuestionPresenter`.
 */
export class Conversation implements vscode.Disposable {
  private active?: Active;
  private currentSession?: Session;
  private watch?: Watch;
  private readonly abort = new AbortController();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly log: vscode.LogOutputChannel,
    private readonly presenter: QuestionPresenter,
    private readonly engine: QuestionEngine,
    private readonly store: ResultStore,
    private readonly ratings: RatingStore,
    /** The learner answered or took a hint: resets the dismissal streak. */
    private readonly onEngage: (why: string) => void,
  ) {
    this.disposables = [
      this.changed,
      presenter.onDidChangeQuestion(() => this.sync()),
      vscode.workspace.onDidChangeTextDocument((e) => this.watchEdits(e)),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (this.watch?.uri === doc.uri.toString()) this.watch = undefined;
      }),
    ];
  }

  /** The current session (SPEC §8), for the panel's header and the summary; none before the first question. */
  get session(): Readonly<Session> | undefined {
    return this.currentSession;
  }

  /** Reset profile: the session's results go too. */
  forgetSession(): void {
    // A new object: a question still open belongs to the old one, and its result with it.
    if (this.currentSession) this.currentSession = { ...this.currentSession, results: [], ratings: [] };
    if (this.active) {
      // Its stored rating is gone too.
      this.active.ratingSlot = {};
      this.active.rated = undefined;
      this.currentSession?.ratings.push(this.active.ratingSlot);
      if (this.active.finished) this.active.sessionIndex = undefined;
      else if (this.currentSession) this.active.session = this.currentSession;
    }
    this.changed.fire();
  }

  /** What the side panel shows. */
  get view(): PanelConversation | undefined {
    const a = this.active;
    return a && { question: a.question, line: a.line, exchange: a.exchange, waiting: a.waiting, rating: a.ratingSlot.value };
  }

  /** Where the current (or just finished) question is: its file and first line, for Back to the code. */
  get place(): { uri: vscode.Uri; line: number } | undefined {
    const a = this.active;
    return a && { uri: a.uri, line: a.line };
  }

  /** The learner answered or took a hint, and the exchange is still open (automatic questions wait). */
  get answering(): boolean {
    const a = this.active;
    if (!a || !a.waiting || a.finished) return false;
    const ex = a.exchange;
    return ex.checking || ex.answers > 0 || ex.hintsShown > 0 || ex.turns.length > 0;
  }

  /** The presenter's question appeared, moved, was replaced or went away. */
  private sync(): void {
    const current = this.presenter.current;
    const a = this.active;
    if (current && current.question !== a?.question) {
      if (a) this.finish(a, 'cleared');
      this.active = this.start(current);
    } else if (current && a) {
      a.line = current.line;
    } else if (!current && a) {
      a.waiting = false;
      // A finished exchange stays in the panel until the next question; an open one ends here.
      if (!a.finished) {
        // Its lines changed while they were answering: most likely they fixed it.
        this.finish(a, 'cleared', this.presenter.lastClearedByEdit);
        this.active = undefined;
      }
    }
    this.changed.fire();
  }

  private start(q: CurrentQuestion): Active {
    const language = vscode.workspace.textDocuments.find((d) => d.uri.toString() === q.uri.toString())?.languageId ?? 'unknown';
    this.currentSession = sessionForQuestion(this.currentSession, Date.now());
    const ratingSlot = {};
    this.currentSession.ratings.push(ratingSlot);
    return {
      session: this.currentSession,
      ratingSlot,
      by: q.by,
      question: q.question,
      uri: q.uri,
      pasted: q.pasted,
      trigger: q.trigger,
      language,
      line: q.line,
      exchange: startExchange(q.question.hints),
      waiting: true,
      finished: false,
    };
  }

  /** Not now (panel, CodeLens or hover). Runs before the presenter clears the question. */
  dismissed(): void {
    const a = this.active;
    if (!a || a.finished) return;
    this.finish(a, 'dismissed');
    this.active = undefined;
    this.changed.fire();
  }

  hint(): void {
    const a = this.active;
    if (!a?.waiting) return;
    const next = hint(a.exchange);
    if (next === a.exchange) return;
    a.exchange = next;
    this.onEngage('took a hint');
    this.changed.fire();
  }

  async answer(text: string): Promise<void> {
    const a = this.active;
    const current = this.presenter.current;
    if (!a?.waiting || !current || current.question !== a.question) return;
    const asked = answer(a.exchange, text);
    if (!asked) return;
    a.exchange = asked;
    this.onEngage('answered a question');
    this.changed.fire();

    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === current.uri.toString());
    const outcome = doc
      ? await this.engine.evaluate(
          buildEvaluationPrompt({
            path: vscode.workspace.asRelativePath(doc.uri),
            languageId: doc.languageId,
            lines: doc.getText().split('\n'),
            span: current.span,
            question: a.question,
            exchange: asked,
          }),
          readSettings().allowFullSolutions,
          this.abort.signal,
        )
      : { failed: "The question's file isn't open any more." };
    // The question went away (or was replaced) while the answer was being checked.
    if (this.active !== a || this.abort.signal.aborted) return;
    a.exchange = 'evaluation' in outcome ? evaluated(a.exchange, outcome.evaluation) : evaluationFailed(a.exchange, outcome.failed);
    // Out of answers and still not right: what to read up on, with links Ponder builds.
    if (needsReview(a.exchange)) a.exchange = addReview(a.exchange, reviewTurn(a.question, a.language, a.exchange.review));
    if (a.exchange.done) {
      this.finish(a, 'answered');
      // Answered: the question leaves the editor; the conversation stays in the panel.
      this.presenter.clear('answered');
    }
    this.changed.fire();
  }

  /** Whether the panel may open this URL: only a link Ponder built for the current conversation. */
  isOwnLink(url: string): boolean {
    return this.active?.exchange.turns.some((t) => t.kind === 'review' && t.links.some((l) => l.url === url)) ?? false;
  }

  /** 👍 / 👎 on the question in the panel. The same again takes it back; the other changes it. */
  rate(value: RatingValue): void {
    const a = this.active;
    if (!a) return;
    const next = a.ratingSlot.value === value ? undefined : value;
    a.ratingSlot.value = next;
    const rating = next && buildRating({ value: next, category: a.question.category, provider: a.by.provider, model: a.by.model, at: new Date() });
    // One after another: a quick change of mind replaces the stored rating, never adds a second.
    a.rated = (a.rated ?? Promise.resolve(undefined)).then(
      async (previous) => {
        if (rating) return this.ratings.put(rating, previous);
        if (previous) await this.ratings.remove(previous);
        return undefined;
      },
    ).catch((err) => {
      this.log.warn(`couldn't store a rating: ${String(err)}`);
      return undefined;
    });
    this.changed.fire();
  }

  /** "I disagree" with the latest assessment: marks the result, stored or still to come. */
  async disagree(): Promise<void> {
    const a = this.active;
    if (!a || a.exchange.disputed || !a.exchange.verdict) return;
    a.exchange = dispute(a.exchange);
    this.changed.fire();
    // A record still to come is written with `disputed` already; a stored one is updated.
    if (a.recorded) this.patch(a, { disputed: true });
  }

  private patch(a: Active, patch: Partial<Pick<ResultRecord, 'disputed' | 'fixedAfter'>>): void {
    if (a.sessionIndex !== undefined) {
      a.session.results[a.sessionIndex] = { ...a.session.results[a.sessionIndex], ...patch };
      this.changed.fire();
    }
    a.recorded = a.recorded?.then((r) => (r ? this.store.update(r, patch) : undefined));
  }

  /** The learner changed the lines of a question that ended: most likely they fixed it. */
  private watchEdits(e: vscode.TextDocumentChangeEvent): void {
    const w = this.watch;
    if (!w || e.contentChanges.length === 0 || e.document.uri.toString() !== w.uri) return;
    if (Date.now() > w.until) {
      this.watch = undefined;
      return;
    }
    const edits: Edit[] = e.contentChanges.map((c) => ({
      startLine: c.range.start.line,
      endLine: c.range.end.line,
      startChar: c.range.start.character,
      endChar: c.range.end.character,
      text: c.text,
    }));
    const next = followEdits(w.span, w.spanText, edits, e.document.getText().split('\n'));
    if (next !== 'stale') {
      w.span = next;
      return;
    }
    this.watch = undefined;
    this.log.debug('the lines of the last question changed after it ended: recorded as fixed afterwards');
    this.patch(w.active, { fixedAfter: true });
  }

  /** Records the result, if the exchange has one (`resultOf`). Only once per question. */
  private finish(a: Active, ending: Ending, fixed = false): void {
    if (a.finished) return;
    a.finished = true;
    const result = resultOf(a.exchange, ending);
    const record = buildRecord({
      question: a.question,
      ...result,
      trigger: a.trigger,
      pasted: a.pasted,
      language: a.language,
      at: new Date(),
    });
    // Watch its lines from here on: a change means they most likely fixed it.
    const current = this.presenter.current;
    this.watch =
      current && current.question === a.question
        ? {
            active: a,
            uri: current.uri.toString(),
            span: { start: current.span.startLine - 1, end: current.span.endLine - 1 },
            spanText: [...current.spanText],
            until: Date.now() + FIX_WINDOW_MS,
          }
        : undefined;
    const stored = fixed ? { ...record, fixedAfter: true } : record;
    a.sessionIndex = a.session.results.push(stored) - 1;
    a.session.lastActivityAt = Date.now();
    a.recorded = this.store.add(stored).then(
      (r) => r,
      (err) => {
        this.log.warn(`couldn't store a result: ${String(err)}`);
        return undefined;
      },
    );
  }

  dispose(): void {
    this.abort.abort();
    for (const d of this.disposables) d.dispose();
  }
}
