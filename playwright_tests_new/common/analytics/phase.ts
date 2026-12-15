import type { TestInfo } from '@playwright/test';
import { notePhase } from './attemptTelemetry';

/** Producer-contract section 2: the phase a test was in when it stopped. */
export type AnalyticsPhase = 'auth' | 'setup' | 'test' | 'teardown' | 'runner';

export const ANALYTICS_PHASE_ANNOTATION = 'phase';

type AnnotationHolder = Pick<TestInfo, 'annotations'>;

/**
 * Sets the single `phase` annotation for the current result. The value is replaced, never appended, and any stray
 * duplicates are removed, so the harness never sees conflicting phases. Never throws.
 */
export function setPhase(testInfo: AnnotationHolder | undefined, phase: AnalyticsPhase): void {
  notePhase(testInfo, phase);
  try {
    const annotations = testInfo?.annotations;
    if (!annotations) return;
    const existing = annotations.filter((annotation) => annotation.type === ANALYTICS_PHASE_ANNOTATION);
    if (existing.length === 0) {
      annotations.push({ type: ANALYTICS_PHASE_ANNOTATION, description: phase });
      return;
    }
    existing[0].description = phase;
    for (const duplicate of existing.slice(1)) {
      annotations.splice(annotations.indexOf(duplicate), 1);
    }
  } catch {
    // Telemetry must never change a test outcome.
  }
}

export function currentPhase(testInfo: AnnotationHolder | undefined): AnalyticsPhase | undefined {
  const found = testInfo?.annotations?.find((annotation) => annotation.type === ANALYTICS_PHASE_ANNOTATION);
  return found?.description as AnalyticsPhase | undefined;
}

/**
 * Runs `action` with the phase set to `phase`. On success the phase moves to `after` (default `test`); on failure it
 * is left as `phase`, so the single annotation shows where the test stopped.
 */
export async function withPhase<T>(
  testInfo: AnnotationHolder | undefined,
  phase: AnalyticsPhase,
  action: () => Promise<T>,
  after: AnalyticsPhase = 'test'
): Promise<T> {
  setPhase(testInfo, phase);
  const result = await action();
  setPhase(testInfo, after);
  return result;
}
