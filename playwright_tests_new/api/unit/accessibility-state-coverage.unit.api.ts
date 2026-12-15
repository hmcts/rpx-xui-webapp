import { expect, test } from '@playwright/test';
import { assertAccessibilityStateCoverage } from '../../E2E/utils/accessibility/accessibilityStateCoverage';
import { resolveAccessibilityEngines } from '../../E2E/utils/accessibility/accessibilityAudit';

const completeState = {
  title: 'case form',
  feature: 'create case',
  setup: async () => undefined,
};

test.describe('accessibility state coverage guard', { tag: '@svc-internal' }, () => {
  test('rejects a state removed from the coverage inventory', () => {
    expect(() => assertAccessibilityStateCoverage([completeState], ['create case / case form', 'create case / review'])).toThrow(
      /missing.*create case \/ review/i
    );
  });

  test('rejects duplicate registrations', () => {
    expect(() => assertAccessibilityStateCoverage([completeState, completeState])).toThrow(/duplicate/i);
  });
  test('accepts a state that runs all shared accessibility engines', () => {
    expect(() => assertAccessibilityStateCoverage([completeState])).not.toThrow();
  });

  test('rejects a state that opts out of a required engine', () => {
    expect(() => assertAccessibilityStateCoverage([{ ...completeState, engines: [] }])).toThrow(/missing required engines/i);
  });

  test('rejects incomplete state registration', () => {
    expect(() => assertAccessibilityStateCoverage([{ ...completeState, title: '' }])).toThrow(/title/i);
  });

  test('keeps required engines enabled when an environment override narrows the run', () => {
    const previous = process.env.A11Y_ENGINES;
    process.env.A11Y_ENGINES = 'axe';
    try {
      expect(resolveAccessibilityEngines(['axe', 'wave-like', 'screen-reader'], ['axe', 'wave-like', 'screen-reader'])).toEqual([
        'axe',
        'wave-like',
        'screen-reader',
      ]);
    } finally {
      if (previous === undefined) delete process.env.A11Y_ENGINES;
      else process.env.A11Y_ENGINES = previous;
    }
  });
});
