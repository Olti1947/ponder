// Dev page: the progress tab with mock results (npm run panel:dev, then /progress.html).
// The stats are computed by the real `progressStats` from mock records.

import { createRoot } from 'react-dom/client';
import { Progress } from '../src/ui/progress/Progress';
import { progressStats } from '../src/tutor/progressStats';
import { findPatterns } from '../src/tutor/patterns';
import { ResultRecord, ResultValue } from '../src/tutor/resultRecord';
import { Category } from '../src/tutor/categories';
import { Area } from '../src/tutor/areas';
import '../src/ui/progress/progress.css';

const rec = (category: Category, area: Area, result: ResultValue, more: Partial<ResultRecord> = {}): ResultRecord => ({
  area,
  concept: '',
  detail: '',
  category,
  severity: 'info',
  trigger: 'auto',
  result,
  firstResult: result,
  answers: ['yes', 'partly', 'no'].includes(result) ? 1 : 0,
  hints: 0,
  reviewSuggested: false,
  fixedAfter: false,
  pasted: false,
  language: 'python',
  week: '2026-W50',
  disputed: false,
  ...more,
});

const records: ResultRecord[] = [
  // Earlier weeks: edge cases were hard, naming was fine.
  rec('edge_case', 'control-flow', 'no', { week: '2026-W47', hints: 2 }),
  rec('edge_case', 'control-flow', 'no', { week: '2026-W48', answers: 3, hints: 3 }),
  rec('naming', 'readability', 'yes', { week: '2026-W48' }),
  rec('naming', 'readability', 'yes', { week: '2026-W49' }),
  rec('naming', 'readability', 'partly', { week: '2026-W50', hints: 1 }),
  rec('edge_case', 'control-flow', 'yes'),
  rec('edge_case', 'control-flow', 'yes', { firstResult: 'partly', answers: 2, hints: 1 }),
  rec('edge_case', 'data-structures', 'no', { answers: 3, hints: 3, week: '2026-W49' }),
  rec('edge_case', 'control-flow', 'partly', { hints: 1 }),
  rec('edge_case', 'control-flow', 'unanswered', { week: '2026-W51' }),
  rec('bug', 'state', 'yes', { week: '2026-W49' }),
  rec('bug', 'state', 'partly', { hints: 2 }),
  rec('bug', 'state', 'yes', { firstResult: 'no', answers: 2, hints: 1, week: '2026-W51' }),
  rec('bug', 'errors', 'no', { disputed: true }),
  rec('concept', 'data-structures', 'yes'),
  rec('concept', 'types', 'dismissed'),
  rec('prediction', 'control-flow', 'yes', { week: '2026-W51' }),
  rec('naming', 'readability', 'dismissed'),
  // Style questions mostly get Not now; pasted code goes less well than typed code.
  rec('style', 'readability', 'dismissed'),
  rec('style', 'readability', 'dismissed'),
  rec('style', 'readability', 'dismissed'),
  rec('style', 'readability', 'dismissed', { week: '2026-W51' }),
  rec('edge_case', 'control-flow', 'no', { pasted: true, hints: 2 }),
  rec('bug', 'state', 'no', { pasted: true }),
    // Security is new and hard so far: Needs practice.
  rec('security', 'security', 'no', { hints: 2 }),
  rec('security', 'security', 'partly', { hints: 3 }),
  rec('security', 'security', 'no', { week: '2026-W51' }),
];

const views: [string, ReturnType<typeof progressStats>, ('beginner' | undefined)?][] = [
  ['Results', progressStats(records), 'beginner'],
  ['Two answers so far', progressStats([records[5], records[6], records[15]])],
  ['No results yet', progressStats([])],
];

createRoot(document.getElementById('root')!).render(
  <div className="dev">
    {(['dark', 'light'] as const).flatMap((theme) =>
      views.map(([name, stats, declared]) => (
        <figure key={theme + name}>
          <figcaption>
            {name} · {theme}
          </figcaption>
          <div className={`tab theme-${theme}`}>
            <Progress stats={stats} declared={declared} patterns={stats.overall.asked > 3 ? findPatterns(records, []) : []} send={(m) => console.log('[progress → extension]', m)} />
          </div>
        </figure>
      )),
    )}
  </div>,
);
