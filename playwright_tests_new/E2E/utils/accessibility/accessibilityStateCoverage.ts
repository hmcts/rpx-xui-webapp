import { REQUIRED_PAGE_STATE_ENGINES, type AccessibilityEngine } from './accessibilityAudit';
export { REQUIRED_PAGE_STATE_ENGINES } from './accessibilityAudit';

export type RegisteredAccessibilityState = {
  title: string;
  feature: string;
  setup: unknown;
  engines?: AccessibilityEngine[];
};

export function assertAccessibilityStateCoverage(
  states: RegisteredAccessibilityState[],
  expectedStates: readonly string[] = []
): void {
  if (states.length === 0) throw new Error('No accessibility states registered.');
  const registered = new Set<string>();
  for (const [index, state] of states.entries()) {
    if (!state.title.trim()) throw new Error(`Accessibility state at index ${index} must define a title.`);
    if (!state.feature.trim()) throw new Error(`Accessibility state "${state.title}" must define a feature.`);
    if (typeof state.setup !== 'function') throw new Error(`Accessibility state "${state.title}" must define a setup function.`);
    const key = `${state.feature} / ${state.title}`;
    if (registered.has(key)) throw new Error(`Duplicate accessibility state "${key}".`);
    registered.add(key);

    const configuredEngines = state.engines ?? REQUIRED_PAGE_STATE_ENGINES;
    const missingEngines = REQUIRED_PAGE_STATE_ENGINES.filter((engine) => !configuredEngines.includes(engine));
    if (missingEngines.length > 0) {
      throw new Error(`Accessibility state "${state.title}" is missing required engines: ${missingEngines.join(', ')}.`);
    }
  }
  const missing = expectedStates.filter((key) => !registered.has(key));
  if (missing.length > 0) throw new Error(`Missing accessibility states: ${missing.join(', ')}.`);
}
