// Which Copilot model Ponder uses. Pure: no `vscode` import.
// Copilot offers extensions only some of the models its chat picker shows, so when the
// configured one isn't among them, the error names those that are.

export interface ModelInfo {
  id: string;
  family: string;
}

/**
 * Copilot models that don't use up premium requests on Copilot Free, cheapest first. Used
 * when `ponder.models.copilot` isn't set; otherwise the first model Copilot offers.
 */
export const PREFERRED_FAMILIES = ['gpt-5-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4o'];

/** "copilot-gpt-4o (gpt-4o), gpt-5-mini": each model once, with its family when that differs. */
export function modelList(models: readonly ModelInfo[]): string {
  const names = models.map((x) => (x.family && x.family !== x.id ? `${x.id} (${x.family})` : x.id));
  return names.length > 0 ? [...new Set(names)].join(', ') : 'none';
}

/** The configured model (an ID or a family), else a cheap preferred one, else the first. */
export function pickModel<T extends ModelInfo>(models: readonly T[], configured: string): { model: T } | { error: string } {
  if (models.length === 0) return { error: 'GitHub Copilot isn’t available. Sign in to Copilot.' };
  if (configured) {
    const match = models.find((x) => x.id === configured || x.family === configured);
    return match ? { model: match } : { error: `Copilot has no model "${configured}". Available to extensions: ${modelList(models)}` };
  }
  for (const family of PREFERRED_FAMILIES) {
    const match = models.find((x) => x.family === family);
    if (match) return { model: match };
  }
  return { model: models[0] };
}
