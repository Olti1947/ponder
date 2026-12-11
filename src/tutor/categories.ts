// Question categories (SPEC §4) and how the settings page groups them (SPEC §10b). Pure.

/** In priority order: when several apply, the model picks the first. */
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

/** The groups the settings page shows, each with an on/off toggle (SPEC §10b). */
export const CATEGORY_GROUPS: Readonly<Record<string, readonly Category[]>> = {
  Depth: ['concept', 'prediction', 'complexity'],
  Bugs: ['bug', 'edge_case', 'security'],
  Advice: ['design', 'idiom', 'naming'],
  Performance: ['performance'],
  Testing: ['testing'],
  Style: ['style'],
};

/** Off until the learner turns them on (SPEC §10b). Step 6 makes this the `ponder.mutedCategories` default. */
export const DEFAULT_MUTED: readonly Category[] = ['performance', 'testing', 'style'];

/** The categories the model may use: all of them minus the muted ones, in priority order. */
export function allowedCategories(muted: readonly Category[] = DEFAULT_MUTED): Category[] {
  return CATEGORIES.filter((c) => !muted.includes(c));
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
