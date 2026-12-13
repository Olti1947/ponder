// The broad areas every result is grouped by (SPEC §8). Pure: no `vscode`.
// Fixed and small, so results always group, for the learner and (later) a class, even on
// topics nobody listed. The finer concept list (versions, language packs, aliases) builds on
// these; see the "Concept taxonomy" issue. Loosely follows the ACM/IEEE CS2023 knowledge areas.

import { Category } from './categories';

export const AREAS = [
  'control-flow',
  'data-structures',
  'functions',
  'state',
  'types',
  'errors',
  'numbers-text',
  'io',
  'objects',
  'functional',
  'memory',
  'concurrency',
  'async',
  'algorithms',
  'performance',
  'security',
  'design',
  'testing',
  'readability',
  'tooling',
  'language',
] as const;
export type Area = (typeof AREAS)[number];

export const AREA_LABEL: Readonly<Record<Area, string>> = {
  'control-flow': 'Control flow',
  'data-structures': 'Data structures',
  functions: 'Functions and scope',
  state: 'State and mutation',
  types: 'Types',
  errors: 'Errors and edge cases',
  'numbers-text': 'Numbers and text',
  io: 'Input, output and data',
  objects: 'Objects and classes',
  functional: 'Functional programming',
  memory: 'Memory and resources',
  concurrency: 'Concurrency',
  async: 'Asynchronous code',
  algorithms: 'Algorithms and complexity',
  performance: 'Performance',
  security: 'Security',
  design: 'Design and architecture',
  testing: 'Testing',
  readability: 'Naming and readability',
  tooling: 'Tooling and environment',
  language: 'Language semantics',
};

/** When the model gives no usable area: the one its question type most often belongs to. */
const CATEGORY_AREA: Readonly<Record<Category, Area>> = {
  bug: 'errors',
  security: 'security',
  edge_case: 'errors',
  concept: 'language',
  prediction: 'control-flow',
  complexity: 'algorithms',
  performance: 'performance',
  testing: 'testing',
  design: 'design',
  naming: 'readability',
  idiom: 'language',
  style: 'readability',
};

/** The model's area if it is on the list, else the question type's. */
export function areaFor(raw: unknown, category: Category): Area {
  return AREAS.includes(raw as Area) ? (raw as Area) : CATEGORY_AREA[category];
}
