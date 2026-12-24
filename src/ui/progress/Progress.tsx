// The progress tab (Ponder: Show progress): how many questions Ponder asked, of which types,
// and how the answers went, from the result records only (SPEC §8). Rendered in a VS Code
// webview and, with mock data, in the dev page (panel-dev/progress.html).

import { Assessment, LEVEL_LABEL, TREND_LABEL, TrendName } from '../../tutor/levels';
import { MIN_ANSWERS, ProgressStats, RateKind, rateLabel, Tally } from '../../tutor/progressStats';
import { CATEGORY_TOPIC } from '../../tutor/categories';
import { SELF_LEVEL_LABEL, SelfLevel } from '../../tutor/learnerProfile';
import { Pattern } from '../../tutor/patterns';
import { Pip } from '../pip/Pip';
import { Mascot } from '../pip/pipState';
import { FromProgress, SummaryState } from './protocol';

interface Props {
  stats: ProgressStats;
  /** The level the learner gave, if any. */
  declared?: SelfLevel;
  /** Learning patterns, strongest first. */
  patterns: Pattern[];
  /** The summary in words, once asked for. */
  summary?: SummaryState;
  /** Pip shows in the header unless it's off. */
  mascot?: Mascot;
  send: (msg: FromProgress) => void;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Progress({ stats, declared, patterns, summary, mascot, send }: Props) {
  const o = stats.overall;
  return (
    <div className="progress">
      <header className="ph">
        <span className="brand">
          {mascot !== 'off' && <Pip width={18} />} Ponder · Your progress
        </span>
        {o.asked > 0 && <span>{`${plural(o.asked, 'question')} · ${plural(stats.weeks, 'week')}`}</span>}
      </header>

      <LevelBar declared={declared} stats={stats} send={send} />

      {o.asked === 0 ? (
        <div className="empty">
          <p>No results yet.</p>
          <p>Each question Ponder asks shows up here: how many it asked, of which types, and how your answers went.</p>
        </div>
      ) : (
        <>
          <Summary summary={summary} send={send} />

          <section className="tiles" aria-label="Overall">
            <Tile label="Questions asked" value={String(o.asked)} note={`${o.answered} answered · ${o.dismissed + o.unanswered} not answered`} />
            <RateTile label="Right" t={o} kind="right" />
            <RateTile label="Right first try" t={o} kind="firstTry" />
            <RateTile label="Hints" t={o} kind="hints" />
          </section>

          <section aria-label="How your answers went">
            <h2>Answers</h2>
            <ul className="counts">
              <Count kind="yes" label="Right" n={o.yes} />
              <Count kind="partly" label="Partly right" n={o.partly} />
              <Count kind="no" label="Not quite" n={o.no} />
              <Count kind="skip" label="Not now" n={o.dismissed} />
              <Count kind="skip" label="Went away unanswered" n={o.unanswered} />
            </ul>
          </section>

          <Patterns patterns={patterns} send={send} />

          <StatsTable title="By question type" first="Type" rows={stats.categories.map((c) => ({ key: c.category, label: c.label, tally: c.tally, assessment: c.assessment }))} />
          <StatsTable title="By area" first="Area" rows={stats.areas.map((a) => ({ key: a.area, label: a.label, tally: a.tally, assessment: a.assessment }))} />

          <p className="note">
            Right, right first try and hints count the answers Ponder checked
            {o.disputed > 0 ? `, except ${plural(o.disputed, 'result')} you disagreed with (marked ⚑)` : ''}. Percentages appear once a
            row has {MIN_ANSWERS} checked answers. Level reads your last 10 checked answers, recent weeks counting more: a
            right answer without help counts fully, hints and extra tries count less. Trend compares the earlier and later half of
            your recent answers (the last 8 weeks). Weakest rows come first. Ponder keeps only how each question went, never your answers, your code or the
            question, and only on this computer.
          </p>
          <div className="actions">
            <button type="button" className="secondary" onClick={() => send({ type: 'resetProfile' })}>
              Reset profile…
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The level they gave and the one their answers show, and what Ponder does with them: they go
 * to the model as labels, so questions fit.
 */
function LevelBar({ declared, stats, send }: { declared?: SelfLevel; stats: ProgressStats; send: (msg: FromProgress) => void }) {
  const level = stats.assessment.level;
  return (
    <section className="levelbar" aria-label="Your level">
      <div className="levels">
        <span>
          <small>You said</small>
          <b>{declared ? SELF_LEVEL_LABEL[declared] : 'Not set'}</b>
        </span>
        <span>
          <small>Your answers show</small>
          {level ? (
            <b>
              <span className={`level ${level.level}`}>{LEVEL_LABEL[level.level]}</span> <em>{level.evidence}</em>
            </b>
          ) : (
            <b className="none">{stats.assessment.levelNote}</b>
          )}
        </span>
        <button type="button" onClick={() => send({ type: 'setLevel' })}>
          {declared ? 'Change your level…' : 'Set your level…'}
        </button>
      </div>
      <p className="note">
        Ponder pitches its questions with these: it tells the model your level and the names of topics that need practice or are
        solid. Nothing else from here leaves this computer.
      </p>
    </section>
  );
}

/**
 * "Summarize in words": the model phrases the numbers on this page, and Ponder checks every
 * number in the reply against them before it shows. One call, only on a click.
 */
function Summary({ summary, send }: { summary?: SummaryState; send: (msg: FromProgress) => void }) {
  const busy = summary?.kind === 'busy';
  return (
    <section className="summary" aria-label="In words" aria-live="polite">
      {summary?.kind === 'done' && (
        <div className="words">
          <p>{summary.text}</p>
          <small>Written by your model from the numbers on this page. Ponder checked every number in it.</small>
        </div>
      )}
      {summary?.kind === 'failed' && <p className="note">{summary.message}</p>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => send({ type: 'summarize' })}>
          {busy ? 'Writing…' : summary?.kind === 'done' ? 'Write it again' : 'Summarize in words'}
        </button>
        {!summary && <span className="note">One call to your model. It gets the numbers on this page, nothing else.</span>}
      </div>
    </section>
  );
}

/** What the results show about how they learn, each with its evidence. Ponder words them, not the model. */
function Patterns({ patterns, send }: { patterns: Pattern[]; send: (msg: FromProgress) => void }) {
  return (
    <section aria-label="Patterns">
      <h2>Patterns</h2>
      {patterns.length === 0 ? (
        <p className="note">No patterns yet: they show up after a few more answers.</p>
      ) : (
        <ul className="patterns">
          {patterns.map((p) => (
            <li key={p.kind + p.text}>
              <span>
                <b>{p.text}</b>
                <small>{p.evidence}</small>
              </span>
              {p.mute && (
                <button type="button" onClick={() => send({ type: 'mute', category: p.mute! })}>
                  Stop asking about {CATEGORY_TOPIC[p.mute]}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="tile">
      <small>{label}</small>
      <b>{value}</b>
      {note && <span>{note}</span>}
    </div>
  );
}

/**
 * A rate as a big number with its evidence under it. With fewer than `MIN_ANSWERS` answers the
 * counts are the big number, and the note says when the percentage comes.
 */
function RateTile({ label, t, kind }: { label: string; t: Tally; kind: RateKind }) {
  if (t.scored === 0) return <Tile label={label} value="–" note="no answers yet" />;
  if (t.scored < MIN_ANSWERS) {
    if (kind === 'hints') return <Tile label={label} value={String(t.scoredHints)} note={`${t.scoredHints === 1 ? 'hint' : 'hints'} in ${plural(t.scored, 'answer')}`} />;
    return <Tile label={label} value={rateLabel(t, kind)} note={`answers · % from ${MIN_ANSWERS}`} />;
  }
  if (kind === 'hints') {
    return <Tile label={label} value={(t.scoredHints / t.scored).toFixed(1)} note={`per answer · ${plural(t.scoredHints, 'hint')} in all`} />;
  }
  const count = kind === 'right' ? t.scoredYes : t.firstTryRight;
  return <Tile label={label} value={`${Math.round((count / t.scored) * 100)}%`} note={`${count} of ${t.scored} answers`} />;
}

function Count({ kind, label, n }: { kind: 'yes' | 'partly' | 'no' | 'skip'; label: string; n: number }) {
  return (
    <li className={`count ${kind}`}>
      <b>{n}</b> {label}
    </li>
  );
}

interface Row {
  key: string;
  label: string;
  tally: Tally;
  assessment: Assessment;
}

const TREND_ARROW: Record<TrendName, string> = { improving: '↗', steady: '→', slipping: '↘' };

/** The level as a labelled pill with its evidence under it; without one, when it comes. */
function LevelCell({ a }: { a: Assessment }) {
  if (!a.level) return <td className="none">{a.levelNote}</td>;
  return (
    <td>
      <span className={`level ${a.level.level}`}>{LEVEL_LABEL[a.level.level]}</span>
      <small>{a.level.evidence}</small>
    </td>
  );
}

function TrendCell({ a }: { a: Assessment }) {
  if (!a.trend) return <td className="none">{a.trendNote}</td>;
  return (
    <td>
      <span className="trend">
        <span aria-hidden="true">{TREND_ARROW[a.trend.trend]}</span> {TREND_LABEL[a.trend.trend]}
      </span>
      <small>{a.trend.evidence}</small>
    </td>
  );
}

function StatsTable({ title, first, rows }: { title: string; first: string; rows: Row[] }) {
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <div className="tbl">
        <table>
          <thead>
            <tr>
              <th scope="col">{first}</th>
              <th scope="col">Level</th>
              <th scope="col">Trend</th>
              <th scope="col" className="n">
                Asked
              </th>
              <th scope="col">Right</th>
              <th scope="col">Right first try</th>
              <th scope="col">Hints</th>
              <th scope="col" className="n">
                Not answered
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, label, tally: t, assessment }) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <LevelCell a={assessment} />
                <TrendCell a={assessment} />
                <td className="n">{t.asked}</td>
                <Rate t={t} kind="right" />
                <Rate t={t} kind="firstTry" />
                <Rate t={t} kind="hints" />
                <td className="n">{t.dismissed + t.unanswered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Counts always; the percentage only from `MIN_ANSWERS` answers (the footnote says so). */
function Rate({ t, kind }: { t: Tally; kind: RateKind }) {
  return (
    <td className={t.scored === 0 ? 'none' : undefined}>
      {rateLabel(t, kind)}
      {kind === 'right' && t.disputed > 0 && <span title={`${plural(t.disputed, 'result')} you disagreed with, not counted`}> · ⚑{t.disputed}</span>}
    </td>
  );
}
