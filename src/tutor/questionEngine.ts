import * as vscode from 'vscode';
import { buildContext } from '../context/contextBuilder';
import { parseEvaluation } from '../llm/evaluation';
import { parseSummary } from '../llm/summary';
import { TimedOut, withDeadline } from '../llm/deadline';
import { Analysis, parseAnalysis, Question } from '../llm/prompts';
import { LLMProvider, ProviderFailure } from '../llm/provider';
import { FailureKind } from '../llm/requests';
import { ProviderId } from '../llm/vendors';
import { readSettings } from '../config';
import { allowedCategories } from './categories';
import { resolveDepth } from './depth';
import { LearnerSummary } from './learnerProfile';
import { DueConcept } from './repetition';
import { Evaluation } from './exchange';
import { AskedBefore, isRepeat } from './repeats';
import { Trigger } from './resultRecord';

/** How an analysis ended. `asked` and `declined` both start the cooldown and move the baseline. */
export type AnalyzeOutcome = 'asked' | 'declined' | 'stale' | 'failed' | 'busy';

export interface AnalyzeRequest {
  doc: vscode.TextDocument;
  /** The text at the last analysis, and the text being analyzed now. */
  before: string;
  after: string;
  addedLines: ReadonlySet<number>;
  pastedLines: number;
  /** What the learner asked about: the lines they selected, or the whole file. */
  focus?: { startLine: number; endLine: number } | 'file';
  /** How the question came: Ponder on its own, an accepted offer, or Ask now (for the result record). */
  trigger: Trigger;
  /** "Ask me another": something other than the last question in this file. */
  another?: boolean;
}

/** A provider ready to call, or why there is none. */
export type ProviderLookup = { provider: LLMProvider } | { reason: string };

/** A call failed in a way the learner can fix; `undefined` once a call works again. */
export type Problem = { provider: ProviderId; kind: FailureKind; message: string } | undefined;

/** A question the model asked: shown in the editor by `QuestionPresenter`. */
export interface AskedQuestion {
  question: Question;
  doc: vscode.TextDocument;
  /** The text the question was asked about; its anchor refers to these lines. */
  text: string;
  /** Some of the changed lines were pasted or completed rather than typed (for the result record). */
  pasted: boolean;
  trigger: Trigger;
  /** Who asked it, for its 👍 / 👎 rating. */
  by: { provider: ProviderId; model: string };
}

/** A checked answer, or what to tell the learner when it couldn't be checked. */
export type EvaluateOutcome = { evaluation: Evaluation } | { failed: string };
export type SummarizeOutcome = { text: string } | { failed: string };

/** Preparing the model: Copilot's model list (35 s at most; a second look is quick once it has loaded) or the keychain (10 s), plus room. */
const LOOKUP_TIMEOUT_MS = 50_000;
/** A provider's own timeout is 30 s (Copilot: 60 s, retry included), and an SDK may retry once: past this, Ponder ends the call. */
const PROVIDER_DEADLINE_MS = 75_000;

/** "4.3 s" since `started`, for the log. */
const seconds = (started: number) => `${((Date.now() - started) / 1000).toFixed(1)} s`;

/** Questions shown to the model so it doesn't repeat them (SPEC §6). */
const RECENT_QUESTIONS = 5;
/** Questions Ponder itself checks new ones against: a session's worth. */
const REMEMBERED_QUESTIONS = 30;
/** Failures in a row, of any kind, before the status bar shows a problem: Ponder isn't working. */
const FAILURES_BEFORE_PROBLEM = 3;

/**
 * decide → ask → store (SPEC §11). Builds the context, calls the provider, validates the reply
 * and keeps the last questions. Step 4 shows the question; until then it goes to the log.
 */
export class QuestionEngine {
  /** Earlier questions this session, most recent last. */
  private readonly recent: AskedBefore[] = [];
  private busy = false;
  private failures = 0;
  private readonly asked = new vscode.EventEmitter<AskedQuestion>();
  /** Fires for every question that passed validation and still fits the code. */
  readonly onDidAsk = this.asked.event;
  private readonly thinking = new vscode.EventEmitter<boolean>();
  /** `true` when the model starts deciding whether to ask, `false` when it is done. */
  readonly onDidChangeThinking = this.thinking.event;

  constructor(
    private readonly log: vscode.LogOutputChannel,
    private readonly getProvider: () => Promise<ProviderLookup>,
    private readonly onProblem: (problem: Problem) => void,
    /** What to tell the model about the learner (labels only), or nothing yet. */
    private readonly learner: () => LearnerSummary | undefined = () => undefined,
    /** Their goal for the session, in their own words, or none. */
    private readonly goal: () => string | undefined = () => undefined,
    /** Concepts due again (spaced repetition), most overdue first. */
    private readonly due: () => DueConcept[] = () => [],
  ) {}

  /** `onStart` runs when the model call really starts (not when it's busy or there's no model). */
  async analyze(req: AnalyzeRequest, signal: AbortSignal, onStart: () => void = () => {}): Promise<AnalyzeOutcome> {
    // One call at a time: a question about one file at a time, and no burst of calls.
    if (this.busy) return 'busy';
    this.busy = true;
    let started = false;
    try {
      return await this.run(req, signal, () => {
        started = true;
        onStart();
        this.thinking.fire(true);
      });
    } finally {
      this.busy = false;
      if (started) this.thinking.fire(false);
    }
  }

  /**
   * The provider to call, or why there is none. Bounded: a step that never answers (a model
   * list, the keychain) must not leave "Ponder is thinking…" up for good, nor the engine busy.
   */
  private async lookup(): Promise<ProviderLookup> {
    this.log.debug('preparing the model');
    let lookup: ProviderLookup;
    try {
      lookup = await withDeadline(this.getProvider(), LOOKUP_TIMEOUT_MS);
    } catch (err) {
      lookup = {
        reason: err instanceof TimedOut ? `preparing the model took over ${err.ms / 1000} s` : `couldn't prepare the model: ${String(err)}`,
      };
    }
    this.log.debug('reason' in lookup ? `no model: ${lookup.reason}` : `model ready: ${lookup.provider.id} · ${lookup.provider.model}`);
    return lookup;
  }

  /**
   * A provider call, ended by Ponder if the provider's own timeout doesn't (an SDK retry after a
   * timeout can take twice as long). Logs when the reply came.
   */
  private async bounded(provider: LLMProvider, call: Promise<string>): Promise<string> {
    const started = Date.now();
    try {
      const reply = await withDeadline(call, PROVIDER_DEADLINE_MS);
      this.log.debug(`reply from ${provider.id} after ${seconds(started)}`);
      return reply;
    } catch (err) {
      if (err instanceof TimedOut) throw new ProviderFailure('timeout', `${provider.id} didn't answer within ${err.ms / 1000} s`);
      throw err;
    }
  }

  /** Logs a failed call; problems the learner can fix, or that keep happening, reach the status bar. */
  private fail(llm: LLMProvider, f: ProviderFailure, started?: number): AnalyzeOutcome {
    const provider: ProviderId = llm.id;
    this.failures++;
    this.log.warn(`${provider} · ${llm.model} call failed (${f.kind}${started === undefined ? '' : `, ${seconds(started)}`}): ${f.message}`);
    // A Copilot call that never answers may be waiting for the consent prompt, or Copilot is slow:
    // say so at once, since the learner can allow it or try again.
    const copilotSilent = f.kind === 'timeout' && provider === 'copilot';
    if (f.kind === 'auth' || f.kind === 'quota' || f.kind === 'model' || f.kind === 'endpoint' || copilotSilent) {
      this.onProblem({ provider, kind: f.kind, message: f.message });
    } else if (this.failures >= FAILURES_BEFORE_PROBLEM) {
      // Any failure that keeps happening (a rejected request, an unreachable server, replies
      // that aren't JSON) means no questions at all; the learner should see that.
      this.onProblem({ provider, kind: 'other', message: `${this.failures} calls in a row failed. Last: ${f.message}` });
    }
    return 'failed';
  }

  private async run(req: AnalyzeRequest, signal: AbortSignal, onStart: () => void): Promise<AnalyzeOutcome> {
    const name = vscode.workspace.asRelativePath(req.doc.uri);
    // Muted types are listed as not allowed in the prompt, and a reply using one is discarded.
    const settings = readSettings();
    const categories = allowedCategories(settings.mutedCategories, settings.categoryPriority);
    if (categories.length === 0) {
      this.log.info(`not asking about ${name}: every question type is muted (ponder.mutedCategories)`);
      return 'declined';
    }
    const lookup = await this.lookup();
    if ('reason' in lookup) {
      this.log.info(`no model to ask: ${lookup.reason}`);
      return 'failed';
    }
    const { provider } = lookup;

    const due = this.due();
    // How many, never which: concepts are free text.
    if (due.length > 0) this.log.debug(`${due.length} ${due.length === 1 ? 'concept is' : 'concepts are'} due for another look`);
    const learner = this.learner();
    const context = buildContext({
      path: name,
      languageId: req.doc.languageId,
      before: req.before,
      after: req.after,
      addedLines: req.addedLines,
      pastedLines: req.pastedLines,
      recentQuestions: this.recent.slice(-RECENT_QUESTIONS),
      another: req.another ? [...this.recent].reverse().find((q) => q.path === name) : undefined,
      categories,
      focus: req.focus,
      learner,
      depth: resolveDepth(settings.depth, learner),
      goal: this.goal(),
      revisit: due.map((d) => d.concept),
    });
    // Sizes and ranges only: the code itself never goes to the log.
    this.log.debug(
      `sending ${name} lines ${context.window.startLine}–${context.window.endLine} (${context.prompt.length} chars) to ${provider.id} · ${provider.model}`,
    );

    let analysis: Analysis;
    const started = Date.now();
    onStart();
    try {
      analysis = parseAnalysis(await this.bounded(provider, provider.analyze(context.prompt, signal)), context.window, categories);
    } catch (err) {
      const f = err instanceof ProviderFailure ? err : new ProviderFailure('other', String(err));
      if (f.kind === 'cancelled') {
        this.log.debug(`${provider.id} call cancelled`);
        return 'failed';
      }
      return this.fail(provider, f, started);
    }
    // A reply that isn't the JSON Ponder asked for: the model isn't working for Ponder, so it
    // counts as a failure, and the change stays pending.
    if (!analysis.ask && analysis.malformed) {
      return this.fail(provider, new ProviderFailure('other', `the model's reply wasn't usable: ${analysis.reason}`));
    }
    this.failures = 0;
    this.onProblem(undefined);
    const took = `${provider.id} · ${provider.model}, ${seconds(started)}`;

    if (!analysis.ask) {
      this.log.info(`model declined ${name} (${took})${analysis.reason ? `: reply discarded, ${analysis.reason}` : ''}`);
      return 'declined';
    }
    if (anchorChanged(req.after, req.doc.getText(), analysis.anchor)) {
      this.log.info(`dropped a question on ${name}: lines ${analysis.anchor.startLine}–${analysis.anchor.endLine} changed meanwhile`);
      return 'stale';
    }

    // A reworded repeat is dropped, unless the learner selected those lines on purpose.
    const chosenLines = req.focus !== undefined && req.focus !== 'file';
    const repeated = chosenLines ? undefined : isRepeat(analysis, name, this.recent);
    if (repeated) {
      this.log.info(
        `dropped a repeat on ${name}: ${analysis.category} · ${analysis.concept} (lines ${analysis.anchor.startLine}–${analysis.anchor.endLine}) ` +
          `repeats ${repeated.category} · ${repeated.concept} (lines ${repeated.anchor.startLine}–${repeated.anchor.endLine})`,
      );
      return 'declined';
    }

    this.recent.push({ path: name, category: analysis.category, concept: analysis.concept, anchor: analysis.anchor, question: analysis.question });
    if (this.recent.length > REMEMBERED_QUESTIONS) this.recent.shift();
    const { anchor } = analysis;
    // Not the question or its hints: they name the learner's code, and the log is a file on disk.
    this.log.info(`question on ${name}:${anchor.startLine}–${anchor.endLine} [${analysis.category}, ${analysis.severity}] (${took})`);
    this.asked.fire({ question: analysis, doc: req.doc, text: req.after, pasted: req.pastedLines > 0, trigger: req.trigger, by: { provider: provider.id, model: provider.model } });
    return 'asked';
  }

  /**
   * Checks the learner's answer (SPEC §7). Failures are reported like an analysis's (status bar
   * for a problem the learner can fix); the learner can send the answer again.
   */
  async evaluate(prompt: string, allowFullSolutions: boolean, signal: AbortSignal): Promise<EvaluateOutcome> {
    const lookup = await this.lookup();
    if ('reason' in lookup) {
      this.log.info(`no model to check an answer: ${lookup.reason}`);
      return { failed: `Ponder has no model to check your answer right now. ${lookup.reason}` };
    }
    const { provider } = lookup;
    // Sizes only: the answer and the code never go to the log.
    this.log.debug(`checking an answer (${prompt.length} chars) with ${provider.id} · ${provider.model}`);
    const started = Date.now();
    let raw: string;
    try {
      raw = await this.bounded(provider, provider.evaluate(prompt, signal, allowFullSolutions));
    } catch (err) {
      const f = err instanceof ProviderFailure ? err : new ProviderFailure('other', String(err));
      if (f.kind !== 'cancelled') this.fail(provider, f, started);
      return { failed: `Couldn't check your answer (${f.message}). Send it again to retry.` };
    }
    const reply = parseEvaluation(raw);
    if (!reply.ok) {
      this.fail(provider, new ProviderFailure('other', `the model's reply wasn't usable: ${reply.reason}`));
      return { failed: "Couldn't check your answer: the model's reply wasn't usable. Send it again to retry." };
    }
    this.failures = 0;
    this.onProblem(undefined);
    this.log.info(`answer checked: ${reply.evaluation.correct} (${provider.id} · ${provider.model}, ${seconds(started)})`);
    return { evaluation: reply.evaluation };
  }

  /**
   * "Summarize in words": the model phrases `facts`, and `parseSummary` checks the reply against
   * them. Only when the learner asks; a reply that fails the check is never shown.
   */
  async summarize(prompt: string, facts: readonly string[], signal: AbortSignal): Promise<SummarizeOutcome> {
    const couldnt = "Couldn't put this into words. The numbers on this page are the full picture.";
    const lookup = await this.lookup();
    if ('reason' in lookup) {
      this.log.info(`no model to write a summary: ${lookup.reason}`);
      return { failed: `Ponder has no model to write a summary right now. ${lookup.reason}` };
    }
    const { provider } = lookup;
    this.log.debug(`writing a summary (${prompt.length} chars) with ${provider.id} · ${provider.model}`);
    let raw: string;
    const started = Date.now();
    try {
      raw = await this.bounded(provider, provider.summarize(prompt, signal));
    } catch (err) {
      const f = err instanceof ProviderFailure ? err : new ProviderFailure('other', String(err));
      if (f.kind === 'cancelled') return { failed: couldnt };
      this.fail(provider, f, started);
      return { failed: `${couldnt} (${f.message})` };
    }
    const reply = parseSummary(raw, facts);
    if (!reply.ok) {
      // The model answered, but not within the facts: not a provider problem, just not shown.
      this.log.info(`summary not shown: ${reply.reason}`);
      return { failed: couldnt };
    }
    this.failures = 0;
    this.onProblem(undefined);
    this.log.info('summary written');
    return { text: reply.text };
  }

  dispose(): void {
    this.asked.dispose();
  }
}

/** The learner kept typing during the call: a question about lines that changed would point at stale code. */
function anchorChanged(sent: string, now: string, anchor: { startLine: number; endLine: number }): boolean {
  const slice = (text: string) => text.split('\n').slice(anchor.startLine - 1, anchor.endLine).join('\n');
  return slice(sent) !== slice(now);
}
