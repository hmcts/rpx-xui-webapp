import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

import {
  loadConfig,
  loadConfigAt,
  resolveConfigModule,
  type EnvMap,
  type TestableConfigModule,
} from './utils/playwrightConfigUtils';

const require = createRequire(import.meta.url);
const integrationConfigSupport = require('../../playwright.integration.config.support.cjs') as {
  resolveConfiguredSessionPoolCapacities: (env: EnvMap) => Record<string, number>;
  resolveOdhinConsoleCapture: (env: EnvMap) => { consoleLog: boolean; consoleError: boolean };
  resolveOdhinForceExitOnCompletion: (env: EnvMap) => boolean;
  resolveOdhinHardTimeoutMs: (env: EnvMap) => number;
  resolveOdhinLightweight: (env: EnvMap) => boolean;
  resolveOdhinRuntimeHookTimeoutMs: (env: EnvMap) => number;
};
const smokeRunner = require('../../scripts/run-playwright-smoke.cjs') as {
  buildSmokeEnvironment: (env: EnvMap) => EnvMap;
  buildSmokePlaywrightArgs: (env: EnvMap, extraArgs?: string[]) => string[];
};

const {
  resolveOdhinConsoleCapture,
  resolveOdhinForceExitOnCompletion,
  resolveOdhinHardTimeoutMs,
  resolveOdhinLightweight,
  resolveOdhinRuntimeHookTimeoutMs,
} = integrationConfigSupport;

let configModule: TestableConfigModule;
let e2eConfigModule: TestableConfigModule;
let integrationConfigModule: TestableConfigModule;
let nightlyConfigModule: TestableConfigModule;

const buildConfig = (env: EnvMap) =>
  configModule.__test__.buildConfig(env) as {
    workers: number;
    forbidOnly: boolean;
    reporter: [string, Record<string, unknown> | undefined][];
    testIgnore: string[];
    use: { baseURL: string };
    projects: Array<{ name: string; workers?: number; testIgnore?: string[]; use: { headless: boolean } }>;
  };
const resolveWorkerCount = (env: EnvMap) => configModule.__test__.resolveWorkerCount(env);
const resolveApiProjectWorkerCount = (env: EnvMap) =>
  (
    configModule.__test__ as TestableConfigModule['__test__'] & { resolveApiProjectWorkerCount: (env: EnvMap) => number }
  ).resolveApiProjectWorkerCount(env);
const resolveApiTagFilters = (env: EnvMap) =>
  (
    configModule.__test__ as TestableConfigModule['__test__'] & { resolveApiTagFilters: (env: EnvMap) => unknown }
  ).resolveApiTagFilters(env) as {
    excludedTags: string[];
    globalExcludedTags: string[];
    ignoredGlobalExcludedTags: string[];
    grep?: RegExp;
    grepInvert?: RegExp;
  };
const resolveE2eTagFilters = (env: EnvMap) =>
  (
    configModule.__test__ as TestableConfigModule['__test__'] & { resolveE2eTagFilters: (env: EnvMap) => unknown }
  ).resolveE2eTagFilters(env) as {
    includeTags: string[];
    excludedTags: string[];
    globalExcludedTags: string[];
    ignoredGlobalExcludedTags: string[];
    availableTags: string[];
    grep?: RegExp;
    grepInvert?: RegExp;
  };
const buildE2eConfig = (env: EnvMap) =>
  e2eConfigModule.__test__.buildConfig(env) as {
    forbidOnly: boolean;
    reporter: [string, Record<string, unknown> | undefined][];
    globalSetup?: string;
    testIgnore: string[];
    timeout: number;
    expect: { timeout: number };
  };

const buildIntegrationConfig = (env: EnvMap) =>
  integrationConfigModule.__test__.buildConfig(env) as {
    forbidOnly: boolean;
    workers?: number;
    reporter: [string, Record<string, unknown> | undefined][];
    testIgnore: string[];
    expect: { timeout: number };
    use: { timezoneId: string; trace: string | { mode: string; snapshots: { dom: boolean; aria: boolean; screen: boolean } } };
    projects: Array<{
      name: string;
      workers?: number;
      testMatch?: string[];
      testIgnore?: string[];
      grep?: RegExp;
      grepInvert?: RegExp;
      use?: { channel?: string };
    }>;
  };

const resolveIntegrationTagFilters = (env: EnvMap) =>
  (
    integrationConfigModule.__test__ as TestableConfigModule['__test__'] & {
      resolveIntegrationTagFilters: (env: EnvMap) => { excludedTags: string[]; grep?: RegExp; grepInvert?: RegExp };
    }
  ).resolveIntegrationTagFilters(env);
const resolveIntegrationWorkerCount = (env: EnvMap) =>
  (
    integrationConfigModule.__test__ as TestableConfigModule['__test__'] & {
      resolveWorkerCount: (env: EnvMap) => number;
    }
  ).resolveWorkerCount(env);
const buildNightlyConfig = (env: EnvMap) =>
  nightlyConfigModule.__test__.buildConfig(env) as {
    forbidOnly: boolean;
    reporter: [string, Record<string, unknown> | undefined][];
    testIgnore: string[];
    use: { baseURL: string };
    projects: Array<{ name: string; grep?: RegExp; grepInvert?: RegExp; use?: { headless?: boolean; trace?: string } }>;
  };

const getReporterTuple = (reporter: unknown, name: string): [string, Record<string, unknown> | undefined] => {
  if (!Array.isArray(reporter)) {
    throw new TypeError('Unexpected reporter config shape');
  }
  const match = reporter.find((entry) => Array.isArray(entry) && entry[0] === name);
  if (!match || !Array.isArray(match)) {
    throw new TypeError(`Reporter "${name}" not found`);
  }
  const [, options] = match as [string, Record<string, unknown> | undefined];
  return [name, options];
};

const expectLocalWorktreeIgnores = (testIgnore: string[]) => {
  expect(testIgnore).toEqual(
    expect.arrayContaining([expect.stringMatching(/\/\.worktrees\/\*\*$/), expect.stringMatching(/\/worktrees\/\*\*$/)])
  );
};

test.describe.configure({ mode: 'serial' });

test.describe('Playwright config coverage', { tag: '@svc-internal' }, () => {
  test.beforeAll(async () => {
    configModule = await loadConfig();
    e2eConfigModule = await loadConfigAt('playwright.e2e.config.ts');
    integrationConfigModule = await loadConfigAt('playwright.integration.config.ts');
    nightlyConfigModule = await loadConfigAt('playwright-nightly.config.ts');
  });

  test('resolveWorkerCount covers configured, CI, and default', async () => {
    const configured = resolveWorkerCount({ FUNCTIONAL_TESTS_WORKERS: '4', CI: undefined });
    expect(configured).toBe(4);

    const configuredInCi = resolveWorkerCount({ FUNCTIONAL_TESTS_WORKERS: '2', CI: 'true' });
    expect(configuredInCi).toBe(2);

    const ciCount = resolveWorkerCount({ FUNCTIONAL_TESTS_WORKERS: undefined, CI: 'true' });
    expect(ciCount).toBe(7);

    const defaultCount = resolveWorkerCount({ FUNCTIONAL_TESTS_WORKERS: undefined, CI: undefined });
    expect(defaultCount).toBe(7);

    const defaultApiCount = resolveApiProjectWorkerCount({ FUNCTIONAL_TESTS_WORKERS: undefined, CI: undefined });
    expect(defaultApiCount).toBe(6);
  });

  test('resolveConfigModule prefers __test__ and default exports', () => {
    const withTest = resolveConfigModule({
      __test__: {
        buildConfig: () => ({}),
        resolveWorkerCount: () => 1,
      },
      default: { name: 'default' },
    });
    expect(withTest.__test__).toBeDefined();

    const withDefault = resolveConfigModule({ default: { name: 'default' } });
    expect(withDefault.name).toBe('default');

    const plain = resolveConfigModule({ name: 'plain' });
    expect(plain.name).toBe('plain');
  });

  test('config uses CI overrides and env reporters', async () => {
    const expectedWorkers = resolveWorkerCount({
      CI: 'true',
      PLAYWRIGHT_REPORT_FOLDER: 'custom-report',
      PLAYWRIGHT_REPORT_PROJECT: 'Custom Project',
      PLAYWRIGHT_REPORT_RELEASE: 'Custom Release',
      TEST_URL: 'https://example.test',
      TEST_TYPE: undefined,
      HEAD: 'true',
    });
    const config = buildConfig({
      CI: 'true',
      PLAYWRIGHT_REPORT_FOLDER: 'custom-report',
      PLAYWRIGHT_REPORT_PROJECT: 'Custom Project',
      PLAYWRIGHT_REPORT_RELEASE: 'Custom Release',
      TEST_URL: 'https://example.test',
      TEST_TYPE: undefined,
      HEAD: 'true',
    });
    expect(config.workers).toBe(expectedWorkers);
    expect(config.use.baseURL).toBe('https://example.test');
    expect(config.reporter[0][0]).toBe('dot');
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );
    expect(odhinOptions?.outputFolder).toBe('custom-report');
    expect(odhinOptions?.project).toBe('Custom Project');
    expect(odhinOptions?.release).toBe('Custom Release');
    expect(odhinOptions?.testEnvironment).toContain('ci');
    expect(odhinOptions?.testEnvironment).toContain(`configured_workers=${expectedWorkers}`);
    expect(config.projects[0].use.headless).toBe(false);

    const nodeApiProject = config.projects.find((p) => p.name === 'node-api');
    expect(nodeApiProject).toBeDefined();
    expect(nodeApiProject?.workers).toBe(resolveApiProjectWorkerCount({ CI: 'true' }));
  });

  test('config honors FUNCTIONAL_TESTS_WORKERS override in CI for all Playwright suites', async () => {
    const config = buildConfig({
      CI: 'true',
      FUNCTIONAL_TESTS_WORKERS: '2',
      TEST_URL: 'https://example.test',
    });
    expect(config.workers).toBe(2);
    const nodeApiProject = config.projects.find((p) => p.name === 'node-api');
    expect(nodeApiProject).toBeDefined();
    expect(nodeApiProject?.workers).toBe(2);
  });

  test('registers the AAT pilot after the evidence producer and retains Odhín', () => {
    const pilotReporter = './playwright_tests_new/common/reporters/pilot/pw-reporter-pilot.cjs';
    const odhinReporter = './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs';
    const eventsReporter = './playwright_tests_new/common/reporters/events.reporter.cjs';
    const names = (config: { reporter: Array<[string, unknown?]> }) => config.reporter.map(([reporter]) => reporter);
    expect(names(buildIntegrationConfig({ CI: 'true' }))).not.toContain(pilotReporter);
    expect(names(buildIntegrationConfig({ CI: 'true', PW_REPORTER_PILOT: 'true', PW_INTEGRATION_ODHIN: 'false' }))).not.toContain(
      pilotReporter
    );
    expect(
      names(
        buildIntegrationConfig({ CI: 'true', PW_REPORTER_PILOT: 'true', TEST_URL: 'https://manage-case.demo.platform.hmcts.net' })
      )
    ).not.toContain(pilotReporter);

    const commit = 'abcdef0123456789abcdef0123456789abcdef01';
    const config = buildIntegrationConfig({
      CI: 'true',
      PW_REPORTER_PILOT: 'true',
      TEST_ENV: 'aat',
      BUILD_NUMBER: '451',
      JOB_NAME: 'fixture/integration',
      GIT_COMMIT: commit,
      PLAYWRIGHT_JSON_OUTPUT: 'separate-ci-evidence/result.json',
    });
    expect(names(config).indexOf(pilotReporter)).toBeGreaterThan(names(config).indexOf(eventsReporter));
    expect(names(config).indexOf(odhinReporter)).toBeGreaterThan(names(config).indexOf(pilotReporter));
    expect(getReporterTuple(config.reporter, pilotReporter)).toEqual([
      pilotReporter,
      { eventFile: 'separate-ci-evidence/events.ndjson', build: 'fixture/integration#451', commit },
    ]);
  });

  test('all suites reject focused tests locally and in CI', async () => {
    for (const env of [{ CI: undefined }, { CI: 'true' }]) {
      expect(buildConfig(env).forbidOnly).toBe(true);
      expect(buildE2eConfig(env).forbidOnly).toBe(true);
      expect(buildIntegrationConfig(env).forbidOnly).toBe(true);
      expect(buildNightlyConfig(env).forbidOnly).toBe(true);
    }
  });

  test('config defaults to local reporter values', async () => {
    const config = buildConfig({
      CI: undefined,
      PLAYWRIGHT_REPORT_FOLDER: undefined,
      PLAYWRIGHT_REPORT_PROJECT: undefined,
      PLAYWRIGHT_REPORT_RELEASE: undefined,
      GIT_BRANCH: undefined,
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });
    expect(config.reporter[0][0]).toBe('list');
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );
    expect(odhinOptions?.outputFolder).toContain('playwright-e2e/odhin-report');
    expect(odhinOptions?.project).toBe('RPX XUI Webapp');
    expect(odhinOptions?.release).toContain('branch=');
    expect(odhinOptions?.testEnvironment).toContain('aat');
    expect(odhinOptions?.testEnvironment).toContain('local-run');
    expect(config.use.baseURL).toContain('manage-case');
  });

  test('E2E config honours a11y report file overrides', async () => {
    const config = buildE2eConfig({
      PLAYWRIGHT_INCLUDE_A11Y: 'true',
      PLAYWRIGHT_REPORT_FOLDER: 'functional-output/tests/playwright-a11y/odhin-report',
      PLAYWRIGHT_REPORT_INDEX_FILENAME: 'xui-playwright-a11y.html',
      CI: undefined,
      TEST_URL: 'https://example.test',
    });
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );

    expect(config.testIgnore).not.toContain('**/*.a11y.spec.ts');
    expectLocalWorktreeIgnores(config.testIgnore);
    expect(odhinOptions?.outputFolder).toBe('functional-output/tests/playwright-a11y/odhin-report');
    expect(odhinOptions?.indexFilename).toBe('xui-playwright-a11y.html');
    expect(odhinOptions?.title).toBe('RPX-XUI-WEBAPP Accessibility');
    expect(config.timeout).toBe(60_000);
    expect(config.expect.timeout).toBe(7_000);
  });

  test('each Playwright config adds JUnit and isolates output when requested', async () => {
    const env = {
      PLAYWRIGHT_JUNIT_OUTPUT: 'functional-output/tests/playwright-a11y/playwright-a11y-junit.xml',
      PLAYWRIGHT_OUTPUT_DIR: 'functional-output/tests/playwright-a11y/test-results',
      CI: undefined,
      TEST_URL: 'https://example.test',
    };
    const configs = [buildConfig(env), buildE2eConfig(env), buildIntegrationConfig(env), buildNightlyConfig(env)] as Array<{
      reporter: [string, Record<string, unknown> | undefined][];
      outputDir?: string;
    }>;
    for (const config of configs) {
      const [, junitOptions] = getReporterTuple(config.reporter, 'junit');
      expect(junitOptions?.outputFile).toBe(env.PLAYWRIGHT_JUNIT_OUTPUT);
      expect(config.outputDir).toBe(env.PLAYWRIGHT_OUTPUT_DIR);
    }
  });

  test('Playwright configs ignore nested local worktrees', async () => {
    const config = buildConfig({ CI: undefined, TEST_URL: 'https://example.test' });
    const e2eConfig = buildE2eConfig({ CI: undefined, TEST_URL: 'https://example.test' });
    const integrationConfig = buildIntegrationConfig({ CI: undefined, TEST_URL: 'https://example.test' });
    const nightlyConfig = buildNightlyConfig({ CI: undefined, TEST_URL: 'https://example.test' });

    expectLocalWorktreeIgnores(config.testIgnore);
    expectLocalWorktreeIgnores(e2eConfig.testIgnore);
    expectLocalWorktreeIgnores(integrationConfig.testIgnore);
    expectLocalWorktreeIgnores(nightlyConfig.testIgnore);
  });

  test('E2E mocked accessibility config does not prewarm a live session by default', async () => {
    const config = buildE2eConfig({
      PLAYWRIGHT_INCLUDE_A11Y: 'true',
      CI: undefined,
      TEST_URL: 'https://example.test',
    });

    expect(config.globalSetup).toBeUndefined();
    expect(config.timeout).toBe(60_000);
  });

  test('E2E config enables a11y session prewarm only when explicitly requested', async () => {
    const config = buildE2eConfig({
      PLAYWRIGHT_INCLUDE_A11Y: 'true',
      PW_A11Y_PREWARM_SESSION: 'true',
      CI: undefined,
      TEST_URL: 'https://example.test',
    });

    expect(config.globalSetup).toBe('./playwright_tests_new/E2E/setup/a11ySession.global-setup.ts');
    expect(config.timeout).toBe(60_000);
  });

  test('config uses branch from environment when provided', async () => {
    const config = buildConfig({
      CI: undefined,
      PLAYWRIGHT_REPORT_FOLDER: undefined,
      PLAYWRIGHT_REPORT_PROJECT: undefined,
      PLAYWRIGHT_REPORT_RELEASE: undefined,
      PLAYWRIGHT_REPORT_BRANCH: undefined,
      GIT_BRANCH: 'feat/EXUI-3618-case-search-e2e',
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );
    expect(odhinOptions?.release).toContain('branch=feat/EXUI-3618-case-search-e2e');
  });

  test('node-api selects the owned lifecycle only on its supported targets', () => {
    const lifecycle = 'playwright_tests_new/api/action-work-allocation.api.ts';
    for (const target of [
      undefined,
      'https://manage-case.aat.platform.hmcts.net',
      'https://xui-webapp-pr-5826.preview.platform.hmcts.net',
    ]) {
      const config = buildConfig({ TEST_URL: target });
      expect(config.projects.find((project) => project.name === 'node-api')?.testIgnore).toEqual(config.testIgnore);
    }
    for (const target of [
      'http://localhost:3000',
      'https://manage-case.demo.platform.hmcts.net',
      'https://manage-case.ithc.platform.hmcts.net',
      'https://xui-webapp-pr-5826.preview.platform.hmcts.net.example.com',
    ]) {
      const config = buildConfig({ TEST_URL: target });
      expect(config.projects.find((project) => project.name === 'node-api')?.testIgnore).toEqual([
        ...config.testIgnore,
        lifecycle,
      ]);
    }
  });

  test('node-api honours the session URL alias for lifecycle selection only', () => {
    const lifecycle = 'playwright_tests_new/api/action-work-allocation.api.ts';
    const legacyDemo = 'https://manage-case.demo.platform.hmcts.net';
    const aliasOnly = buildConfig({ EXUI_BASE_URL: legacyDemo });
    expect(aliasOnly.use.baseURL).toBe('https://manage-case.aat.platform.hmcts.net');
    expect(aliasOnly.projects.find((project) => project.name === 'node-api')?.testIgnore).toEqual([
      ...aliasOnly.testIgnore,
      lifecycle,
    ]);
    const explicitAat = buildConfig({ TEST_URL: 'https://manage-case.aat.platform.hmcts.net', EXUI_BASE_URL: legacyDemo });
    expect(explicitAat.projects.find((project) => project.name === 'node-api')?.testIgnore).toEqual(explicitAat.testIgnore);
  });

  test('node-api resolves include and exclude service tags from environment', () => {
    const config = buildConfig({
      API_PW_INCLUDE_TAGS: 'svc-auth,@svc-ccd',
      API_PW_EXCLUDED_TAGS_OVERRIDE: '@svc-work-allocation',
      CI: undefined,
    });
    const nodeApiProject = config.projects.find((project) => project.name === 'node-api') as
      { grep?: RegExp; grepInvert?: RegExp } | undefined;
    expect(nodeApiProject).toBeDefined();
    expect(nodeApiProject?.grep).toBeInstanceOf(RegExp);
    expect(nodeApiProject?.grep?.test('@svc-auth')).toBe(true);
    expect(nodeApiProject?.grep?.test('@svc-ccd')).toBe(true);
    expect(nodeApiProject?.grepInvert).toBeInstanceOf(RegExp);
    expect(nodeApiProject?.grepInvert?.test('@svc-work-allocation')).toBe(true);
  });

  test('node-api clears file defaults with @none but keeps explicit env excludes', () => {
    const filters = resolveApiTagFilters({
      API_PW_EXCLUDED_TAGS_OVERRIDE: '@none,@svc-work-allocation',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual(['@svc-work-allocation']);
    expect(filters.grepInvert).toBeInstanceOf(RegExp);
    expect(filters.grepInvert?.test('@svc-work-allocation')).toBe(true);
    expect(filters.grepInvert?.test('@wa-action')).toBe(false);
  });

  test('node-api adds suite-scoped global exclusions to repo defaults', () => {
    const filters = resolveApiTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation,@e2e-search-case,@integration-manage-tasks',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual(['@svc-work-allocation']);
    expect(filters.globalExcludedTags).toEqual(['@svc-work-allocation']);
    expect(filters.ignoredGlobalExcludedTags).toEqual(['@e2e-search-case', '@integration-manage-tasks']);
    expect(filters.grepInvert).toBeInstanceOf(RegExp);
    expect(filters.grepInvert?.test('@wa-action')).toBe(false);
    expect(filters.grepInvert?.test('@svc-work-allocation')).toBe(true);
    expect(filters.grepInvert?.test('@e2e-search-case')).toBe(false);
  });

  test('node-api can exclude only the unstable Work Allocation myaccess check', () => {
    const filters = resolveApiTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation-myaccess',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual(['@svc-work-allocation-myaccess']);
    expect(filters.grepInvert?.test('@wa-action')).toBe(false);
    expect(filters.grepInvert?.test('@svc-work-allocation-myaccess')).toBe(true);
    expect(filters.grepInvert?.test('@svc-work-allocation')).toBe(false);
  });

  test('node-api keeps suite overrides replacement-style while adding global exclusions', () => {
    const filters = resolveApiTagFilters({
      API_PW_EXCLUDED_TAGS_OVERRIDE: '@svc-ccd',
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-auth',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual(['@svc-ccd', '@svc-auth']);
    expect(filters.grepInvert?.test('@svc-ccd')).toBe(true);
    expect(filters.grepInvert?.test('@svc-auth')).toBe(true);
    expect(filters.grepInvert?.test('@wa-action')).toBe(false);
  });

  test('node-api ignores the global exclusion layer when explicitly bypassed', () => {
    const filters = resolveApiTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation',
      PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'true',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual([]);
    expect(filters.globalExcludedTags).toEqual([]);
    expect(filters.ignoredGlobalExcludedTags).toEqual(['@svc-work-allocation']);
    expect(filters.grepInvert).toBeUndefined();
  });

  test('node-api treats @none as the global Key Vault no-op sentinel', () => {
    const filters = resolveApiTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@none',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual([]);
    expect(filters.globalExcludedTags).toEqual([]);
    expect(filters.ignoredGlobalExcludedTags).toEqual([]);
  });

  test('node-api rejects unknown include tags from environment', () => {
    expect(() =>
      buildConfig({
        API_PW_INCLUDE_TAGS: '@svc-does-not-exist',
        CI: undefined,
      })
    ).toThrow(/unknown tag/i);
  });

  test('node-api rejects unknown in-scope global exclusions', () => {
    expect(() =>
      resolveApiTagFilters({
        PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-does-not-exist',
        CI: undefined,
      })
    ).toThrow(/PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS contains unknown tag/i);
  });

  test('shared tag filter helper keeps explicit excludes when @none is combined with E2E tags', () => {
    const filters = resolveE2eTagFilters({
      E2E_PW_EXCLUDED_TAGS_OVERRIDE: '@none,@e2e-search-case',
    });

    expect(filters.excludedTags).toEqual(['@e2e-search-case']);
    expect(filters.grepInvert).toBeInstanceOf(RegExp);
    expect(filters.grepInvert?.test('@e2e-search-case')).toBe(true);
  });

  test('E2E tag defaults include all retained scenarios independently of nightly coverage', () => {
    const filters = resolveE2eTagFilters({});

    expect(filters.excludedTags).toEqual([]);
    expect(filters.grepInvert).toBeUndefined();
    expect(filters.availableTags).toEqual(
      expect.arrayContaining([
        '@nightly',
        '@e2e-case-file-view',
        '@e2e-case-flags',
        '@e2e-civil-data-loss',
        '@e2e-create-case',
        '@e2e-data-loss',
        '@e2e-document-upload',
        '@e2e-document-upload-v1',
        '@e2e-manage-tasks',
        '@e2e-manage-tasks-assigned',
        '@e2e-media-viewer',
        '@e2e-search-case',
        '@e2e-reliability',
        '@e2e-update-case',
      ])
    );
  });

  test('shared tag filter helper treats suite plus feature includes as feature-only selection', () => {
    const filters = resolveE2eTagFilters({
      E2E_PW_INCLUDE_TAGS: '@e2e @e2e-search-case',
    });

    expect(filters.includeTags).toEqual(['@e2e-search-case']);
    expect(filters.grep).toBeInstanceOf(RegExp);
    expect(filters.grep?.test('@e2e-search-case')).toBe(true);
    expect(filters.grep?.test('@e2e-manage-tasks')).toBe(false);
  });

  test('shared tag filter helper selects the data-loss E2E feature tag', () => {
    const filters = resolveE2eTagFilters({
      E2E_PW_INCLUDE_TAGS: '@e2e-data-loss',
    });

    expect(filters.includeTags).toEqual(['@e2e-data-loss']);
    expect(filters.grep).toBeInstanceOf(RegExp);
    expect(filters.grep?.test('@e2e-data-loss')).toBe(true);
    expect(filters.grep?.test('@e2e-create-case')).toBe(false);
  });

  test('shared tag filter helper rejects suite-plus-feature includes that are fully excluded after normalization', () => {
    expect(() =>
      resolveE2eTagFilters({
        E2E_PW_INCLUDE_TAGS: '@e2e @e2e-search-case',
        E2E_PW_EXCLUDED_TAGS_OVERRIDE: '@none,@e2e-search-case',
      })
    ).toThrow(/leave no tagged functional tests/i);
  });

  test('shared tag filter helper applies only suite-scoped global exclusions', () => {
    const filters = resolveE2eTagFilters({
      E2E_PW_EXCLUDED_TAGS_OVERRIDE: '@none',
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation @e2e-search-case @integration-manage-tasks',
    });

    expect(filters.excludedTags).toEqual(['@e2e-search-case']);
    expect(filters.globalExcludedTags).toEqual(['@e2e-search-case']);
    expect(filters.ignoredGlobalExcludedTags).toEqual(['@svc-work-allocation', '@integration-manage-tasks']);
    expect(filters.grepInvert?.test('@e2e-search-case')).toBe(true);
    expect(filters.grepInvert?.test('@svc-work-allocation')).toBe(false);
  });

  test('root smoke project applies E2E-scoped global exclusions', () => {
    const config = buildConfig({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke @svc-work-allocation',
      CI: undefined,
    }) as {
      projects: Array<{ name: string; grepInvert?: RegExp }>;
    };
    const smokeProject = config.projects.find((project) => project.name === 'smoke');
    const filters = resolveE2eTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke @svc-work-allocation',
      CI: undefined,
    });

    expect(smokeProject).toBeDefined();
    expect(smokeProject?.grepInvert).toBeInstanceOf(RegExp);
    expect(smokeProject?.grepInvert?.test('@e2e-smoke')).toBe(true);
    expect(smokeProject?.grepInvert?.test('@svc-work-allocation')).toBe(false);
    expect(filters.globalExcludedTags).toEqual(['@e2e-smoke']);
    expect(filters.ignoredGlobalExcludedTags).toEqual(['@svc-work-allocation']);
  });

  test('root smoke project honours the global exclusion bypass', () => {
    const config = buildConfig({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke',
      PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'true',
      CI: undefined,
    }) as {
      projects: Array<{ name: string; grepInvert?: RegExp }>;
    };
    const smokeProject = config.projects.find((project) => project.name === 'smoke');
    const filters = resolveE2eTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke',
      PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'true',
      CI: undefined,
    });

    expect(smokeProject).toBeDefined();
    expect(smokeProject?.grepInvert?.test('@e2e-smoke')).not.toBe(true);
    expect(filters.globalExcludedTags).toEqual([]);
    expect(filters.ignoredGlobalExcludedTags).toEqual(['@e2e-smoke']);
  });

  test('smoke runner allows empty runs only for the global smoke exclusion layer', () => {
    expect(
      smokeRunner.buildSmokeEnvironment({
        PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke',
        PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'false',
      })
    ).toMatchObject({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke',
      PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'false',
    });

    expect(
      smokeRunner.buildSmokePlaywrightArgs({
        PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke @svc-work-allocation',
        CI: undefined,
      })
    ).toEqual(['test', '--project=smoke', '--pass-with-no-tests', '--reporter=list']);

    expect(
      smokeRunner.buildSmokePlaywrightArgs({
        PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: 'e2e-smoke',
        PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES: 'true',
        CI: undefined,
      })
    ).toEqual(['test', '--project=smoke']);

    expect(
      smokeRunner.buildSmokePlaywrightArgs(
        {
          PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@e2e-smoke',
          CI: undefined,
        },
        ['--reporter=null', '--list']
      )
    ).toEqual(['test', '--project=smoke', '--reporter=null', '--list', '--pass-with-no-tests']);
  });

  test('integration config keeps Odhin enabled locally with lightweight defaults', async () => {
    const config = buildIntegrationConfig({
      CI: undefined,
      PW_INTEGRATION_ODHIN: undefined,
      PW_ODHIN_LIGHTWEIGHT: undefined,
      PW_ODHIN_CONSOLE_LOG: undefined,
      PW_ODHIN_CONSOLE_ERROR: undefined,
      PW_ODHIN_PROFILE: undefined,
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });

    const [, progressOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-progress.reporter.cjs'
    );
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );

    expect(progressOptions?.hardTimeoutMs).toBe(resolveOdhinHardTimeoutMs({ CI: undefined }));
    expect(progressOptions?.forceExitOnCompletion).toBe(resolveOdhinForceExitOnCompletion({ CI: undefined }));
    expect(progressOptions?.timeoutExitCode).toBe(1);
    expect(odhinOptions?.lightweight).toBe(resolveOdhinLightweight({ CI: undefined }));
    expect(odhinOptions?.consoleLog).toBe(resolveOdhinConsoleCapture({ CI: undefined }).consoleLog);
    expect(odhinOptions?.consoleError).toBe(resolveOdhinConsoleCapture({ CI: undefined }).consoleError);
    expect(odhinOptions?.profile).toBe(true);
    expect(odhinOptions?.runtimeHookTimeoutMs).toBe(resolveOdhinRuntimeHookTimeoutMs({ CI: undefined }));
    expect(config.expect.timeout).toBe(60_000);
    expect(config.use.trace).toEqual({
      mode: 'retain-on-failure',
      snapshots: { dom: true, aria: true, screen: true },
      screenshots: true,
      sources: true,
    });
    expect(config.use.timezoneId).toBe('Europe/London');
    expect(config.projects.map((project) => project.name)).toEqual(['chromium']);
    expect(config.projects[0]?.workers).toBeUndefined();
  });

  test('integration config applies shared tag filters to the integration project', async () => {
    const config = buildIntegrationConfig({
      INTEGRATION_PW_INCLUDE_TAGS: '@integration-search-case',
      INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE: '@none',
      CI: undefined,
    });

    expect(config.projects).toHaveLength(1);
    for (const project of config.projects) {
      expect(project.grep).toBeInstanceOf(RegExp);
      expect(project.grep?.test('@integration-search-case')).toBe(true);
      expect(project.grep?.test('@integration-manage-tasks')).toBe(false);
    }

    const filters = resolveIntegrationTagFilters({
      INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE: '@none,@integration-manage-tasks',
      CI: undefined,
    });
    expect(filters.excludedTags).toEqual(['@integration-manage-tasks']);
    expect(filters.grepInvert?.test('@integration-manage-tasks')).toBe(true);
  });

  test('integration config selects the data-loss feature tag', async () => {
    const config = buildIntegrationConfig({
      INTEGRATION_PW_INCLUDE_TAGS: '@integration-data-loss',
      INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE: '@none',
      CI: undefined,
    });

    expect(config.projects).toHaveLength(1);
    for (const project of config.projects) {
      expect(project.grep).toBeInstanceOf(RegExp);
      expect(project.grep?.test('@integration-data-loss')).toBe(true);
      expect(project.grep?.test('@integration-search-case')).toBe(false);
    }
  });

  test('integration config applies only integration-scoped global exclusions', async () => {
    const filters = resolveIntegrationTagFilters({
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation,@e2e-search-case,@integration-manage-tasks',
      INTEGRATION_PW_EXCLUDED_TAGS_OVERRIDE: '@none',
      CI: undefined,
    });

    expect(filters.excludedTags).toEqual(['@integration-manage-tasks']);
    expect(filters.grepInvert?.test('@integration-manage-tasks')).toBe(true);
    expect(filters.grepInvert?.test('@e2e-search-case')).toBe(false);
  });

  test('integration config exposes the documented resolveWorkerCount test helper', async () => {
    expect(resolveIntegrationWorkerCount({ FUNCTIONAL_TESTS_WORKERS: '3', CI: undefined })).toBe(3);
    expect(resolveIntegrationWorkerCount({ FUNCTIONAL_TESTS_WORKERS: undefined, CI: 'true' })).toBe(7);
  });

  test('integration config runs mocked hearing journeys in the shared seven-worker project', async () => {
    const env = {
      CI: 'true',
      FUNCTIONAL_TESTS_WORKERS: '7',
      STAFF_ADMIN_POOL_ENABLED: 'true',
      STAFF_ADMIN_1_USERNAME: 'staff-admin-1@example.test',
      STAFF_ADMIN_1_PASSWORD: 'secret-1',
      STAFF_ADMIN_2_USERNAME: 'staff-admin-2@example.test',
      STAFF_ADMIN_2_PASSWORD: 'secret-2',
      STAFF_ADMIN_3_USERNAME: 'staff-admin-3@example.test',
      STAFF_ADMIN_3_PASSWORD: 'secret-3',
      STAFF_ADMIN_4_USERNAME: 'staff-admin-4@example.test',
      STAFF_ADMIN_4_PASSWORD: 'secret-4',
      STAFF_ADMIN_5_USERNAME: 'staff-admin-5@example.test',
      STAFF_ADMIN_5_PASSWORD: 'secret-5',
      STAFF_ADMIN_6_USERNAME: 'staff-admin-6@example.test',
      STAFF_ADMIN_6_PASSWORD: 'secret-6',
      STAFF_ADMIN_7_USERNAME: 'staff-admin-7@example.test',
      STAFF_ADMIN_7_PASSWORD: 'secret-7',
      STAFF_ADMIN_8_USERNAME: 'staff-admin-8@example.test',
      STAFF_ADMIN_8_PASSWORD: 'secret-8',
      HEARING_MANAGER_CR84_ON_1_USERNAME: 'hearing-on-1@example.test',
      HEARING_MANAGER_CR84_ON_1_PASSWORD: 'secret-on-1',
      HEARING_MANAGER_CR84_ON_2_USERNAME: 'hearing-on-2@example.test',
      HEARING_MANAGER_CR84_ON_2_PASSWORD: 'secret-on-2',
      HEARING_MANAGER_CR84_ON_3_USERNAME: 'hearing-on-3@example.test',
      HEARING_MANAGER_CR84_ON_3_PASSWORD: 'secret-on-3',
      HEARING_MANAGER_CR84_ON_4_USERNAME: 'hearing-on-4@example.test',
      HEARING_MANAGER_CR84_ON_4_PASSWORD: 'secret-on-4',
      HEARING_MANAGER_CR84_OFF_1_USERNAME: 'hearing-off-1@example.test',
      HEARING_MANAGER_CR84_OFF_1_PASSWORD: 'secret-off-1',
      HEARING_MANAGER_CR84_OFF_2_USERNAME: 'hearing-off-2@example.test',
      HEARING_MANAGER_CR84_OFF_2_PASSWORD: 'secret-off-2',
      HEARING_MANAGER_CR84_OFF_3_USERNAME: 'hearing-off-3@example.test',
      HEARING_MANAGER_CR84_OFF_3_PASSWORD: 'secret-off-3',
      HEARING_MANAGER_CR84_OFF_4_USERNAME: 'hearing-off-4@example.test',
      HEARING_MANAGER_CR84_OFF_4_PASSWORD: 'secret-off-4',
    };

    expect(integrationConfigSupport.resolveConfiguredSessionPoolCapacities(env)).toEqual({
      STAFF_ADMIN: 8,
      HEARING_MANAGER_CR84_ON: 4,
      HEARING_MANAGER_CR84_OFF: 4,
    });
    const config = buildIntegrationConfig(env);
    expect(config.workers).toBe(7);
    expect(config.projects).toHaveLength(1);
    expect(config.projects[0]).toMatchObject({ name: 'chromium' });
    expect(config.projects[0]?.testIgnore).toBeUndefined();
  });

  test('session pool capacity deduplicates emails and includes the PRL solicitor family', () => {
    expect(
      integrationConfigSupport.resolveConfiguredSessionPoolCapacities({
        STAFF_ADMIN_POOL_ENABLED: 'true',
        STAFF_ADMIN_1_USERNAME: 'shared-staff@example.test',
        STAFF_ADMIN_1_PASSWORD: 'secret-1',
        STAFF_ADMIN_2_USERNAME: ' SHARED-STAFF@example.test ',
        STAFF_ADMIN_2_PASSWORD: 'secret-2',
        PRL_SOLICITOR_USERNAME: 'prl-1@example.test',
        PRL_SOLICITOR_PASSWORD: 'secret-1',
        PRL_SOLICITOR2_USERNAME: 'prl-2@example.test',
        PRL_SOLICITOR2_PASSWORD: 'secret-2',
        PRL_SOLICITOR3_USERNAME: 'PRL-2@example.test',
        PRL_SOLICITOR3_PASSWORD: 'secret-3',
      })
    ).toEqual({ STAFF_ADMIN: 1, PRL_SOLICITOR: 2 });
  });

  test('strict preflight does not reject a configured pool that is smaller than the worker count', () => {
    const result = spawnSync(
      process.execPath,
      ['scripts/playwright-session-preflight.cjs', '--strict', '--require=HEARING_MANAGER_CR84_ON'],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
          NODE_OPTIONS: '',
          FUNCTIONAL_TESTS_WORKERS: '7',
          HEARING_MANAGER_CR84_ON_1_USERNAME: 'hearing-on@example.test',
          HEARING_MANAGER_CR84_ON_1_PASSWORD: 'not-a-real-password',
        },
      }
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('HEARING_MANAGER_CR84_ON:1');
    expect(result.stdout).toContain('pool capacity is advisory');
  });

  test('strict preflight rejects a required pool with no configured identity', () => {
    const result = spawnSync(
      process.execPath,
      ['scripts/playwright-session-preflight.cjs', '--strict', '--require=HEARING_MANAGER_CR84_ON'],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: { NODE_OPTIONS: '', FUNCTIONAL_TESTS_WORKERS: '7' },
      }
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('HEARING_MANAGER_CR84_ON has no configured credential identities.');
  });

  test('integration config defaults to bundled Chromium and allows a browser channel override', async () => {
    const withDefaultChannel = buildIntegrationConfig({
      CI: undefined,
      PLAYWRIGHT_BROWSER_CHANNEL: undefined,
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });
    const withChromeOverride = buildIntegrationConfig({
      CI: undefined,
      PLAYWRIGHT_BROWSER_CHANNEL: ' chrome ',
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });

    expect(withDefaultChannel.projects.find((project) => project.name === 'chromium')?.use?.channel).toBeUndefined();
    expect(withChromeOverride.projects.find((project) => project.name === 'chromium')?.use?.channel).toBe('chrome');
  });

  test('nightly config keeps a root baseURL so cross-browser relative navigation stays valid', async () => {
    const config = buildNightlyConfig({
      CI: 'true',
      TEST_URL: 'https://example.test',
      HEAD: 'true',
    });

    expect(config.use.baseURL).toBe('https://example.test');
    expect(config.reporter[0][0]).toBe('dot');
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );
    expect(odhinOptions?.outputFolder).toContain('playwright-e2e/odhin-report');
    expect(config.projects.find((project) => project.name === 'firefox')?.use?.headless).toBe(false);
    expect(config.projects.find((project) => project.name === 'webkit')?.use?.headless).toBe(false);
    expect(config.projects.find((project) => project.name === 'firefox')?.use?.trace).toEqual({
      mode: 'retain-on-failure',
      snapshots: { dom: true, aria: true, screen: true },
      screenshots: true,
      sources: true,
    });
    expect(config.projects.find((project) => project.name === 'webkit')?.use?.trace).toEqual({
      mode: 'retain-on-failure',
      snapshots: { dom: true, aria: true, screen: true },
      screenshots: true,
      sources: true,
    });
  });

  test('nightly config honours report folder and file overrides', async () => {
    const config = buildNightlyConfig({
      CI: 'true',
      TEST_URL: 'https://example.test',
      PLAYWRIGHT_REPORT_FOLDER: 'functional-output/tests/playwright-a11y/odhin-report',
      PLAYWRIGHT_REPORT_INDEX_FILENAME: 'xui-playwright-a11y.html',
    });
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );

    expect(odhinOptions?.outputFolder).toBe('functional-output/tests/playwright-a11y/odhin-report');
    expect(odhinOptions?.indexFilename).toBe('xui-playwright-a11y.html');
  });

  test('nightly cross-browser config applies E2E-scoped global exclusions', async () => {
    const config = buildNightlyConfig({
      CI: 'true',
      TEST_URL: 'https://example.test',
      PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS: '@svc-work-allocation @e2e-search-case',
    });

    expect(config.projects.find((project) => project.name === 'firefox')?.grepInvert?.test('@e2e-search-case')).toBe(true);
    expect(config.projects.find((project) => project.name === 'webkit')?.grepInvert?.test('@e2e-search-case')).toBe(true);
    expect(config.projects.find((project) => project.name === 'firefox')?.grepInvert?.test('@svc-work-allocation')).toBe(false);
  });

  test('nightly cross-browser config keeps Chromium-only live E2E journeys out of Firefox and WebKit by default', async () => {
    const config = buildNightlyConfig({
      CI: 'true',
      TEST_URL: 'https://example.test',
    });

    for (const project of config.projects) {
      expect(project.grepInvert?.test('@e2e-document-upload')).toBe(true);
      expect(project.grepInvert?.test('@e2e-document-upload-v1')).toBe(true);
      expect(project.grepInvert?.test('@e2e-civil-data-loss')).toBe(true);
      expect(project.grepInvert?.test('@e2e-hearings') ?? false).toBe(false);
    }
  });

  test('nightly cross-browser config allows explicit excluded-tag override to restore Chromium-only journeys', async () => {
    const config = buildNightlyConfig({
      CI: 'true',
      E2E_PW_EXCLUDED_TAGS_OVERRIDE: '@none',
      TEST_URL: 'https://example.test',
    });

    for (const project of config.projects) {
      expect(project.grepInvert?.test('@e2e-document-upload') ?? false).toBe(false);
      expect(project.grepInvert?.test('@e2e-document-upload-v1') ?? false).toBe(false);
      expect(project.grepInvert?.test('@e2e-civil-data-loss') ?? false).toBe(false);
      expect(project.grepInvert?.test('@e2e-hearings') ?? false).toBe(false);
    }
  });

  test('integration config avoids forced Odhin timeout in CI', async () => {
    const config = buildIntegrationConfig({
      CI: 'true',
      PW_INTEGRATION_ODHIN: undefined,
      PW_ODHIN_LIGHTWEIGHT: undefined,
      PW_ODHIN_CONSOLE_LOG: undefined,
      PW_ODHIN_CONSOLE_ERROR: undefined,
      PW_ODHIN_PROFILE: undefined,
      TEST_URL: undefined,
      TEST_TYPE: undefined,
      HEAD: undefined,
    });

    const [, progressOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-progress.reporter.cjs'
    );
    const [, odhinOptions] = getReporterTuple(
      config.reporter,
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs'
    );

    expect(progressOptions?.hardTimeoutMs).toBe(resolveOdhinHardTimeoutMs({ CI: 'true' }));
    expect(progressOptions?.forceExitOnCompletion).toBe(resolveOdhinForceExitOnCompletion({ CI: 'true' }));
    expect(odhinOptions?.lightweight).toBe(resolveOdhinLightweight({ CI: 'true' }));
    expect(odhinOptions?.consoleLog).toBe(resolveOdhinConsoleCapture({ CI: 'true' }).consoleLog);
    expect(odhinOptions?.consoleError).toBe(resolveOdhinConsoleCapture({ CI: 'true' }).consoleError);
    expect(odhinOptions?.runtimeHookTimeoutMs).toBe(resolveOdhinRuntimeHookTimeoutMs({ CI: 'true' }));
    expect(resolveOdhinRuntimeHookTimeoutMs({ CI: 'true' })).toBe(15_000);
    expect(resolveOdhinRuntimeHookTimeoutMs({ CI: 'true', PW_ODHIN_RUNTIME_HOOK_TIMEOUT_MS: '0' })).toBe(0);
  });

  test('all Jenkins Playwright configs publish native JSON beside Odhín', () => {
    const expected = ['json', { outputFile: 'functional-output/tests/proof/odhin-report/ci-evidence/playwright.json' }];
    const containsEvidence = (config: { reporter: Array<[string, unknown?]> }) =>
      config.reporter.some(([name, options]) => JSON.stringify([name, options]) === JSON.stringify(expected));
    const env = { CI: 'true', PLAYWRIGHT_REPORT_FOLDER: 'functional-output/tests/proof/odhin-report' };

    expect(containsEvidence(buildConfig(env) as never)).toBe(true);
    expect(containsEvidence(buildE2eConfig(env) as never)).toBe(true);
    expect(containsEvidence(buildNightlyConfig(env) as never)).toBe(true);
    expect(containsEvidence(buildIntegrationConfig(env) as never)).toBe(true);
  });

  test('all Playwright configs write Perfetto into the configured Odhín suite directory', () => {
    const reportFolder = 'functional-output/tests/playwright-integration/odhin-report';
    const expected = ['perfetto', { outputFile: 'functional-output/tests/playwright-integration/test-results/perfetto.json' }];
    const env = { CI: 'true', PLAYWRIGHT_REPORT_FOLDER: reportFolder };
    const containsPerfetto = (config: { reporter: Array<[string, unknown?]> }) =>
      config.reporter.some(([name, options]) => JSON.stringify([name, options]) === JSON.stringify(expected));

    expect(containsPerfetto(buildConfig(env) as never)).toBe(true);
    expect(containsPerfetto(buildE2eConfig(env) as never)).toBe(true);
    expect(containsPerfetto(buildNightlyConfig(env) as never)).toBe(true);
    expect(containsPerfetto(buildIntegrationConfig(env) as never)).toBe(true);
  });

  test('finalizes Perfetto before Odhín so the report can link the timeline', () => {
    const env = { CI: 'true', PLAYWRIGHT_REPORT_FOLDER: 'functional-output/tests/playwright-integration/odhin-report' };
    for (const config of [buildConfig(env), buildE2eConfig(env), buildNightlyConfig(env), buildIntegrationConfig(env)]) {
      const perfettoIndex = config.reporter.findIndex(([name]) => name === 'perfetto');
      const odhinIndex = config.reporter.findIndex(([name]) => name.includes('odhin-adaptive'));
      expect(perfettoIndex).toBeGreaterThanOrEqual(0);
      expect(odhinIndex).toBeGreaterThan(perfettoIndex);
    }
  });

  test('separates CI smoke evidence from E2E evidence', () => {
    expect(smokeRunner.buildSmokeEnvironment({ CI: 'true' }).PLAYWRIGHT_REPORT_FOLDER).toBe(
      'functional-output/tests/playwright-smoke/odhin-report'
    );
    expect(smokeRunner.buildSmokeEnvironment({ CI: undefined }).PLAYWRIGHT_REPORT_FOLDER).toBe(
      'functional-output/tests/playwright-e2e/odhin-report'
    );
  });

  test('every Playwright config sets action and navigation timeouts with env overrides', () => {
    const env = { CI: undefined, TEST_URL: 'https://example.test' };
    const timeoutsOf = (config: unknown) => (config as { use: Record<string, unknown> }).use;
    const defaults = { actionTimeout: 20_000, navigationTimeout: 30_000 };
    const overrides = { PW_ACTION_TIMEOUT_MS: '5000', PW_NAVIGATION_TIMEOUT_MS: '7000' };

    for (const build of [buildConfig, buildE2eConfig, buildIntegrationConfig]) {
      expect(timeoutsOf(build(env))).toMatchObject(defaults);
      expect(timeoutsOf(build({ ...env, ...overrides }))).toMatchObject({ actionTimeout: 5000, navigationTimeout: 7000 });
      expect(timeoutsOf(build({ ...env, PW_ACTION_TIMEOUT_MS: '0', PW_NAVIGATION_TIMEOUT_MS: 'abc' }))).toMatchObject(defaults);
    }
    expect(timeoutsOf(buildNightlyConfig(env))).toMatchObject({ actionTimeout: 60_000, navigationTimeout: 60_000 });
    expect(timeoutsOf(buildNightlyConfig({ ...env, ...overrides }))).toMatchObject({
      actionTimeout: 5000,
      navigationTimeout: 7000,
    });
  });

  test('main and integration configs take retries from env and default to 2', () => {
    const env = { CI: undefined, TEST_URL: 'https://example.test', PW_E2E_RETRIES: undefined, PW_INTEGRATION_RETRIES: undefined };
    const retriesOf = (config: unknown) => (config as { retries: number }).retries;

    expect(retriesOf(buildConfig(env))).toBe(2);
    expect(retriesOf(buildConfig({ ...env, PW_E2E_RETRIES: '0' }))).toBe(0);
    expect(retriesOf(buildConfig({ ...env, PW_E2E_RETRIES: '-1' }))).toBe(2);
    expect(retriesOf(buildIntegrationConfig(env))).toBe(2);
    expect(retriesOf(buildIntegrationConfig({ ...env, PW_INTEGRATION_RETRIES: '1' }))).toBe(1);
    expect(retriesOf(buildIntegrationConfig({ ...env, PW_INTEGRATION_RETRIES: '0' }))).toBe(0);
    expect(retriesOf(buildIntegrationConfig({ ...env, PW_E2E_RETRIES: '0' }))).toBe(2);
  });
});
