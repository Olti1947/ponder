import * as vscode from 'vscode';
import { describeRecord, parseStoredResults, ResultRecord, RESULTS_VERSION, StoredResults } from './resultRecord';

const KEY = 'ponder.results';
/** Oldest results go first past this many: years of questions, a few hundred KB. */
export const MAX_RESULTS = 5_000;

/**
 * Result records (SPEC §8) in the extension's `globalState`: on this computer only, kept across
 * restarts, never synced (`setKeysForSync` isn't called) and never sent anywhere.
 */
export class ResultStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  /** A record was added, changed, or all were deleted: the progress tab refreshes. */
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly state: vscode.Memento,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  all(): ResultRecord[] {
    return parseStoredResults(this.state.get(KEY));
  }

  /** Stores a record. Returns it, to mark it disputed later. */
  async add(record: ResultRecord): Promise<ResultRecord> {
    const results = [...this.all(), record].slice(-MAX_RESULTS);
    await this.save(results);
    this.log.info(`result recorded: ${describeRecord(record)}`);
    return record;
  }

  /**
   * Changes a stored record ("I disagree", fixed afterwards). Returns the record as stored now,
   * or `undefined` if it is gone (reset, or pushed out).
   */
  async update(record: ResultRecord, patch: Partial<Pick<ResultRecord, 'disputed' | 'fixedAfter'>>): Promise<ResultRecord | undefined> {
    const results = this.all();
    // The newest equal record: records hold no IDs, and equal records are interchangeable.
    const i = results.map((r) => JSON.stringify(r)).lastIndexOf(JSON.stringify(record));
    if (i === -1) return undefined;
    results[i] = { ...results[i], ...patch };
    await this.save(results);
    this.log.info(`result updated: ${describeRecord(results[i])}`);
    return results[i];
  }

  /** `Ponder: Reset profile`. Returns how many results were deleted. */
  async reset(): Promise<number> {
    const n = this.all().length;
    await this.state.update(KEY, undefined);
    this.changed.fire();
    this.log.info(`profile reset: ${n} results deleted`);
    return n;
  }

  private async save(results: ResultRecord[]): Promise<void> {
    await this.state.update(KEY, { v: RESULTS_VERSION, results } satisfies StoredResults);
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }
}
