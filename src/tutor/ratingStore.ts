import * as vscode from 'vscode';
import { describeRating, parseStoredRatings, RatingRecord, RATINGS_VERSION, StoredRatings } from './rating';

const KEY = 'ponder.ratings';
/** Oldest ratings go first past this many. */
export const MAX_RATINGS = 5_000;

/**
 * 👍 / 👎 ratings (SPEC §15) in the extension's `globalState`: on this computer only, never
 * synced and never sent anywhere. Reset profile deletes them.
 */
export class RatingStore {
  constructor(
    private readonly state: vscode.Memento,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  all(): RatingRecord[] {
    return parseStoredRatings(this.state.get(KEY));
  }

  /** Stores a rating, or replaces `previous` (the learner changed their mind). */
  async put(rating: RatingRecord, previous?: RatingRecord): Promise<RatingRecord> {
    const ratings = this.without(previous);
    await this.save([...ratings, rating].slice(-MAX_RATINGS));
    this.log.info(describeRating(rating));
    return rating;
  }

  /** The learner took their rating back. */
  async remove(rating: RatingRecord): Promise<void> {
    await this.save(this.without(rating));
    this.log.info('question rating taken back');
  }

  /** Reset profile. Returns how many were deleted. */
  async reset(): Promise<number> {
    const n = this.all().length;
    await this.state.update(KEY, undefined);
    return n;
  }

  /** All ratings but the newest one equal to `rating`: records hold no IDs, and equal ones are interchangeable. */
  private without(rating: RatingRecord | undefined): RatingRecord[] {
    const ratings = this.all();
    if (!rating) return ratings;
    const i = ratings.map((r) => JSON.stringify(r)).lastIndexOf(JSON.stringify(rating));
    if (i !== -1) ratings.splice(i, 1);
    return ratings;
  }

  private async save(ratings: RatingRecord[]): Promise<void> {
    await this.state.update(KEY, { v: RATINGS_VERSION, ratings } satisfies StoredRatings);
  }
}
