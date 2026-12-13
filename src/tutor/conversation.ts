import * as vscode from 'vscode';
import { readSettings } from '../config';
import { Question } from '../llm/prompts';
import { CurrentQuestion, QuestionPresenter } from '../ui/questionPresenter';
import { buildEvaluationPrompt } from './answerEvaluator';
import { addReview, answer, dispute, Ending, evaluated, evaluationFailed, Exchange, hint, needsReview, resultOf, startExchange } from './exchange';
import { PanelConversation } from './panelState';
import { QuestionEngine } from './questionEngine';
import { buildRecord, ResultRecord } from './resultRecord';
import { ResultStore } from './resultStore';
import { reviewTurn } from './reviewLinks';

interface Active {
  question: Question;
  uri: vscode.Uri;
  pasted: boolean;
  /** VS Code language ID of its file when it was asked. */
  language: string;
  /** The question's first line, 1-based, as last seen. */
  line: number;
  exchange: Exchange;
  /** Still waiting in the editor. */
  waiting: boolean;
  /** Its result is recorded (or it has none): nothing more is written, except "I disagree". */
  finished: boolean;
  /** The stored record, once written. */
  recorded?: Promise<ResultRecord | undefined>;
}

/**
 * The exchange about the current question (SPEC §3): answers checked by the model, hints from
 * the ladder, "I disagree", and the result record when it ends (SPEC §8). The side panel shows
 * it; the editor marker stays with `QuestionPresenter`.
 */
export class Conversation implements vscode.Disposable {
  private active?: Active;
  private readonly abort = new AbortController();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[];

  constructor(
    private readonly log: vscode.LogOutputChannel,
    private readonly presenter: QuestionPresenter,
    private readonly engine: QuestionEngine,
    private readonly store: ResultStore,
    /** The learner answered or took a hint: resets the dismissal streak. */
    private readonly onEngage: (why: string) => void,
  ) {
    this.disposables = [this.changed, presenter.onDidChangeQuestion(() => this.sync())];
  }

  /** What the side panel shows. */
  get view(): PanelConversation | undefined {
    const a = this.active;
    return a && { question: a.question, line: a.line, exchange: a.exchange, waiting: a.waiting };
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
        this.finish(a, 'cleared');
        this.active = undefined;
      }
    }
    this.changed.fire();
  }

  private start(q: CurrentQuestion): Active {
    const language = vscode.workspace.textDocuments.find((d) => d.uri.toString() === q.uri.toString())?.languageId ?? 'unknown';
    return {
      question: q.question,
      uri: q.uri,
      pasted: q.pasted,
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

  /** "I disagree" with the latest assessment: marks the result, stored or still to come. */
  async disagree(): Promise<void> {
    const a = this.active;
    if (!a || a.exchange.disputed || !a.exchange.verdict) return;
    a.exchange = dispute(a.exchange);
    this.changed.fire();
    const record = await a.recorded;
    if (record) await this.store.markDisputed(record);
  }

  /** Records the result, if the exchange has one (`resultOf`). Only once per question. */
  private finish(a: Active, ending: Ending): void {
    if (a.finished) return;
    a.finished = true;
    const result = resultOf(a.exchange, ending);
    if (!result) {
      this.log.debug(`no result recorded: the question ended (${ending}) without an answer`);
      return;
    }
    const record = buildRecord({
      question: a.question,
      ...result,
      pasted: a.pasted,
      language: a.language,
      at: new Date(),
    });
    a.recorded = this.store.add(record).then(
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
