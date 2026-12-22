// The session summary in the side panel (design/mockups.html, "Session summary"). Ponder computes
// it (`sessionSummary.ts`); this only shows it. React escapes the concepts, which are model text.

import { ConceptRating, disputedNote, NOTHING_TO_REVIEW, RATING_LABEL, SessionSummary } from '../../tutor/sessionSummary';
import { usefulLabel } from '../../tutor/rating';
import type { FromPanel } from './protocol';

interface Props {
  summary: SessionSummary | 'empty';
  /** A question waits underneath: Back leads to it. */
  hasQuestion: boolean;
  send: (msg: FromPanel) => void;
}

export function SessionSummaryView({ summary, hasQuestion, send }: Props) {
  return (
    <>
      <div className="summary" role="region" aria-label="Session summary">
        {summary === 'empty' ? (
          <div className="empty">
            <p>Nothing to summarize yet.</p>
            <p>The summary covers the questions you finish in this session. It starts over when VS Code reloads, or after an hour without a question.</p>
            <button type="button" className="link" onClick={() => send({ type: 'showProgress' })}>
              See your progress
            </button>
          </div>
        ) : (
          <Summary s={summary} send={send} />
        )}
      </div>
      <div className="actions foot">
        {summary !== 'empty' && (
          <button type="button" onClick={() => send({ type: 'exportSummary' })}>
            Export as Markdown
          </button>
        )}
        <button type="button" className="secondary" onClick={() => send({ type: 'closeSummary' })}>
          {hasQuestion ? 'Back to the question' : 'Back'}
        </button>
      </div>
    </>
  );
}

function Summary({ s, send }: { s: SessionSummary; send: (msg: FromPanel) => void }) {
  return (
    <>
      <div className="sum-head">
        <b>
          {s.day} · {s.duration}
        </b>
        <span>{s.languages}</span>
      </div>
      <div className="tiles">
        <Tile kind="all" n={s.questions} label={s.questions === 1 ? 'question' : 'questions'} />
        <Tile kind="right" n={s.right} label="answered right" />
        <Tile kind="hints" n={s.neededHints} label="needed hints" />
      </div>
      {s.rated && <p className="note">Rated useful: {usefulLabel(s.rated.useful, s.rated.of)}</p>}
      {s.disputed > 0 && <p className="note">{disputedNote(s.disputed)}</p>}

      <h2>Concepts</h2>
      <ul className="concepts">
        {s.concepts.map((c) => (
          <li key={c.concept}>
            <span>{c.concept}</span>
            <Rating rating={c.rating} />
          </li>
        ))}
      </ul>

      <h2>To review next time</h2>
      {s.review.length === 0 ? (
        <p className="note">{NOTHING_TO_REVIEW}</p>
      ) : (
        <ul className="to-review">
          {s.review.map((r) => (
            <li key={r.concept}>
              {r.concept}
              <ul className="links">
                {r.links.map((l) => (
                  <li key={l.url}>
                    <a
                      href={l.url}
                      onClick={(e) => {
                        // The extension opens it in the browser, after checking it is one of Ponder's links.
                        e.preventDefault();
                        send({ type: 'openLink', url: l.url });
                      }}
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Tile({ kind, n, label }: { kind: 'all' | 'right' | 'hints'; n: number; label: string }) {
  return (
    <div className={`tile ${kind}`}>
      <b>{n}</b>
      <span>{label}</span>
    </div>
  );
}

function Rating({ rating }: { rating: ConceptRating }) {
  return <span className={`rating ${rating}`}>{RATING_LABEL[rating]}</span>;
}
