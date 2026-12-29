import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const accessibilityRunner = require('../../../scripts/run-playwright-accessibility.cjs') as {
  buildAccessibilityEnvironment: (
    sourceEnv: Record<string, string | undefined>,
    args: string[]
  ) => Record<string, string | undefined>;
};
const a11yRunner = require('../../../scripts/run-playwright-a11y.cjs') as {
  configureA11yEnvironment: (sourceEnv: Record<string, string | undefined>) => Record<string, string | undefined>;
};
const waveA11yRunner = require('../../../scripts/run-playwright-wave-a11y.cjs') as {
  configureWaveA11yEnvironment: (sourceEnv: Record<string, string | undefined>) => Record<string, string | undefined>;
};

test.describe('accessibility runner contracts', { tag: '@svc-internal' }, () => {
  for (const file of ['Jenkinsfile_CNP', 'Jenkinsfile_nightly', 'Jenkinsfile_parameterized']) {
    test(`${file} offers engine selection for the accessibility pack`, () => {
      const source = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
      expect(source).toMatch(/string\(\s*name: 'ACCESSIBILITY_PW_INCLUDE_ENGINES',\s*defaultValue: ''/);
      expect(source).toMatch(/string\(\s*name: 'ACCESSIBILITY_PW_EXCLUDE_ENGINES',\s*defaultValue: ''/);
      expect(source).toContain('test:accessibility:playwright');
    });
  }

  test('forwards Jenkins selections to the accessibility pack and keeps the local defaults for blank fields', () => {
    expect(accessibilityRunner.buildAccessibilityEnvironment({}, [])).toMatchObject({
      A11Y_ENGINES: 'all',
      A11Y_EXCLUDE_ENGINES: '',
    });
    expect(
      accessibilityRunner.buildAccessibilityEnvironment(
        {
          ACCESSIBILITY_PW_INCLUDE_ENGINES: ' all,reflow ',
          ACCESSIBILITY_PW_EXCLUDE_ENGINES: ' keyboard,lighthouse ',
          A11Y_ENGINES: 'axe',
        },
        []
      )
    ).toMatchObject({
      A11Y_ENGINES: 'all,reflow',
      PLAYWRIGHT_A11Y_ENGINES: 'all,reflow',
      A11Y_EXCLUDE_ENGINES: 'keyboard,lighthouse',
    });
    expect(
      accessibilityRunner.buildAccessibilityEnvironment(
        { ACCESSIBILITY_PW_INCLUDE_ENGINES: ' ', ACCESSIBILITY_PW_EXCLUDE_ENGINES: '', PLAYWRIGHT_A11Y_ENGINES: 'wave' },
        []
      )
    ).toMatchObject({ A11Y_ENGINES: 'wave', A11Y_EXCLUDE_ENGINES: '' });
  });

  test('uses dedicated diagnostics output directories and preserves explicit overrides', () => {
    expect(accessibilityRunner.buildAccessibilityEnvironment({}, []).PLAYWRIGHT_OUTPUT_DIR).toBe(
      'functional-output/tests/playwright-accessibility/test-results'
    );
    expect(a11yRunner.configureA11yEnvironment({}).PLAYWRIGHT_OUTPUT_DIR).toBe(
      'functional-output/tests/playwright-a11y/test-results'
    );
    expect(waveA11yRunner.configureWaveA11yEnvironment({}).PLAYWRIGHT_OUTPUT_DIR).toBe(
      'functional-output/tests/playwright-wave-a11y/test-results'
    );

    const explicitOutput = { PLAYWRIGHT_OUTPUT_DIR: 'custom/test-results' };
    expect(accessibilityRunner.buildAccessibilityEnvironment(explicitOutput, []).PLAYWRIGHT_OUTPUT_DIR).toBe(
      'custom/test-results'
    );
    expect(a11yRunner.configureA11yEnvironment({ ...explicitOutput }).PLAYWRIGHT_OUTPUT_DIR).toBe('custom/test-results');
    expect(waveA11yRunner.configureWaveA11yEnvironment({ ...explicitOutput }).PLAYWRIGHT_OUTPUT_DIR).toBe('custom/test-results');
  });
});
