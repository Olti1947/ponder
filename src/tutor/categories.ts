// Question categories (SPEC §4) and how the settings page groups them (SPEC §10b). Pure.

/** In the default priority order: when several apply, the model picks the first. */
export const CATEGORIES = [
  'bug',
  'security',
  'edge_case',
  'concept',
  'prediction',
  'complexity',
  'performance',
  'testing',
  'design',
  'naming',
  'idiom',
  'style',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** The groups the settings page shows, each with an on/off toggle (SPEC §10b), in the default priority order. */
export const GROUPS = ['bugs', 'depth', 'performance', 'testing', 'advice', 'style'] as const;
export type Group = (typeof GROUPS)[number];

/** Each group's categories, in priority order. In `GROUPS` order they read exactly like `CATEGORIES`. */
export const CATEGORY_GROUPS: Readonly<Record<Group, readonly Category[]>> = {
  bugs: ['bug', 'security', 'edge_case'],
  depth: ['concept', 'prediction', 'complexity'],
  performance: ['performance'],
  testing: ['testing'],
  advice: ['design', 'naming', 'idiom'],
  style: ['style'],
};

/** Every group once: the known ones in the order given, then any missing, in the default order. */
export function normalizePriority(raw: unknown): Group[] {
  const given = Array.isArray(raw) ? raw.filter((g): g is Group => GROUPS.includes(g as Group)) : [];
  return [...new Set([...given, ...GROUPS])];
}

/** Off until the learner turns them on (SPEC §10b): the `ponder.mutedCategories` default. */
export const DEFAULT_MUTED: readonly Category[] = ['performance', 'testing', 'style'];

/** The categories the model may use: all of them minus the muted ones, in the learner's priority order. */
export function allowedCategories(muted: readonly Category[], priority: readonly Group[] = GROUPS): Category[] {
  return priority.flatMap((g) => CATEGORY_GROUPS[g]).filter((c) => !muted.includes(c));
}

/** How a category is named to the learner (CodeLens, hover, settings). */
export const CATEGORY_LABEL: Readonly<Record<Category, string>> = {
  bug: 'Bug',
  security: 'Security',
  edge_case: 'Edge case',
  concept: 'Concept check',
  prediction: 'Prediction',
  complexity: 'Complexity',
  performance: 'Performance',
  testing: 'Testing',
  design: 'Design',
  naming: 'Naming',
  idiom: 'Idiom',
  style: 'Style',
};

/** How "Stop asking about …" names a category: "Stop asking about edge cases". */
export const CATEGORY_TOPIC: Readonly<Record<Category, string>> = {
  bug: 'bugs',
  security: 'security',
  edge_case: 'edge cases',
  concept: 'concepts',
  prediction: 'predictions',
  complexity: 'complexity',
  performance: 'performance',
  testing: 'testing',
  design: 'design',
  naming: 'naming',
  idiom: 'idioms',
  style: 'style',
};

/** The label of the action that mutes `category` (panel button, hover link). */
export const stopAskingLabel = (category: Category): string => `Stop asking about ${CATEGORY_TOPIC[category]}`;
