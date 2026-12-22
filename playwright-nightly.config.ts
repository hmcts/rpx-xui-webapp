import { defineConfig, devices } from '@playwright/test';

import { cpus, totalmem } from 'node:os';
import { version as appVersion } from './package.json';
import {
  buildTagRegex,
  logResolvedTagFilters,
  resolveActionTimeouts,
  resolveLocalWorktreeTestIgnorePatterns,
  resolveTagFilters,
  resolveWorkerCount,
} from './playwright-config-utils';

type EnvMap = NodeJS.ProcessEnv;

const withPlaywrightTagsAlias = (env: EnvMap): EnvMap =>
  env.E2E_PW_INCLUDE_TAGS || !env.PLAYWRIGHT_TAGS ? env : { ...env, E2E_PW_INCLUDE_TAGS: env.PLAYWRIGHT_TAGS };

const defaultBaseUrl = 'https://manage-case.aat.platform.hmcts.net';
const defaultOdhinOutputFolder = 'functional-output/tests/playwright-e2e/odhin-report';
const defaultOdhinIndexFilename = 'xui-playwright-e2e.html';
const NIGHTLY_CROSS_BROWSER_EXCLUDED_TAGS = ['@e2e-civil-data-loss', '@e2e-document-upload', '@e2e-document-upload-v1'];
const hasClearedE2eExcludedTags = (env: EnvMap): boolean =>
  (env.E2E_PW_EXCLUDED_TAGS_OVERRIDE ?? '').split(/[\s,]+/).includes('@none');

const resolveHeadlessMode = (env: EnvMap = process.env) => env.HEAD !== 'true';
const resolveBaseUrl = (env: EnvMap = process.env) => env.TEST_URL || defaultBaseUrl;
const resolveOdhinOutputFolder = (env: EnvMap = process.env) => env.PLAYWRIGHT_REPORT_FOLDER || defaultOdhinOutputFolder;
const resolveOdhinIndexFilename = (env: EnvMap = process.env) =>
  env.PLAYWRIGHT_REPORT_INDEX_FILENAME?.trim() || defaultOdhinIndexFilename;
const resolvePerfettoOutputFile = (env: EnvMap = process.env) => {
  const outputDir =
    env.PLAYWRIGHT_OUTPUT_DIR?.trim() || `${resolveOdhinOutputFolder(env).replace(/\/odhin-report$/, '')}/test-results`;
  return env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE?.trim() || `${outputDir}/perfetto.json`;
};
export const axeTestEnabled = process.env.ENABLE_AXE_TESTS === 'true';

const resolveEnvironmentFromUrl = (url: string): string => {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'local';
    }
    if (hostname.includes('.aat.')) {
      return 'aat';
    }
    if (hostname.includes('.ithc.')) {
      return 'ithc';
    }
    if (hostname.includes('.demo.')) {
      return 'demo';
    }
    if (hostname.includes('.perftest.')) {
      return 'perftest';
    }
    return hostname;
  } catch {
    return 'unknown';
  }
};

const resolveAgentHardware = () => {
  const cpuCores = cpus()?.length ?? 'unknown';
  const totalRamGiB = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  return `agent_cpu_cores=${cpuCores} | agent_ram_gib=${totalRamGiB}`;
};

const buildConfig = (env: EnvMap = process.env) => {
  const e2eEnv = withPlaywrightTagsAlias(env);
  const headlessMode = resolveHeadlessMode(env);
  const localWorktreeTestIgnorePatterns = resolveLocalWorktreeTestIgnorePatterns();
  const baseUrl = resolveBaseUrl(env);
  const workerCount = resolveWorkerCount(env);
  const targetEnv = env.TEST_TYPE ?? resolveEnvironmentFromUrl(baseUrl);
  const runContext = env.CI ? 'ci' : 'local-run';
  const testEnvironment = `${targetEnv} | ${runContext} | configured_workers=${workerCount} | ${resolveAgentHardware()}`;
  const e2eTagFilters = resolveTagFilters({
    env: e2eEnv,
    includeTagsEnvVar: 'E2E_PW_INCLUDE_TAGS',
    excludedTagsEnvVar: 'E2E_PW_EXCLUDED_TAGS_OVERRIDE',
    configPathEnvVar: 'E2E_PW_TAG_FILTER_CONFIG',
    defaultConfigPath: 'playwright_tests_new/E2E/tag-filter.json',
    suiteTag: '@e2e',
    globalExcludedTagsEnvVar: 'PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS',
    ignoreGlobalExcludesEnvVar: 'PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES',
    globalExcludedTagsPattern: /^@e2e(?:-.+)?$/,
  });
  const nightlyCrossBrowserExcludedTags = hasClearedE2eExcludedTags(e2eEnv) ? [] : NIGHTLY_CROSS_BROWSER_EXCLUDED_TAGS;
  logResolvedTagFilters('Cross-browser E2E', e2eTagFilters, e2eEnv);
  const reporter: [string, Record<string, unknown> | undefined][] = [
    [env.CI ? 'dot' : 'list', undefined],
    [
      './playwright_tests_new/common/reporters/test-ledger.reporter.cjs',
      { outputFolder: resolveOdhinOutputFolder(env), repository: 'rpx-xui-webapp' },
    ],
    [
      './playwright_tests_new/common/reporters/events.reporter.cjs',
      { outputFolder: resolveOdhinOutputFolder(env), repository: 'rpx-xui-webapp', suite: 'nightly' },
    ],
    ...(env.PW_ENABLE_PERFETTO !== 'false'
      ? [['perfetto', { outputFile: resolvePerfettoOutputFile(env) }] as [string, Record<string, unknown>]]
      : []),
    [
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs',
      {
        outputFolder: resolveOdhinOutputFolder(env),
        indexFilename: resolveOdhinIndexFilename(env),
        title: 'RPX XUI Playwright',
        testEnvironment,
        project: env.PLAYWRIGHT_REPORT_PROJECT ?? 'RPX XUI Webapp',
        release: env.PLAYWRIGHT_REPORT_RELEASE ?? `${appVersion} | branch=${env.GIT_BRANCH ?? 'local'}`,
        startServer: false,
        consoleLog: true,
        consoleError: true,
        testOutput: 'only-on-failure',
      },
    ],
  ];
  if (env.CI && env.PLAYWRIGHT_INCLUDE_A11Y !== 'true' && env.PLAYWRIGHT_INCLUDE_WAVE_A11Y !== 'true') {
    reporter.push([
      'json',
      { outputFile: env.PLAYWRIGHT_JSON_OUTPUT ?? `${resolveOdhinOutputFolder(env)}/ci-evidence/playwright.json` },
    ]);
  }
  if (env.PLAYWRIGHT_JUNIT_OUTPUT?.trim()) {
    reporter.push(['junit', { outputFile: env.PLAYWRIGHT_JUNIT_OUTPUT.trim(), addFileAttribute: true, fileRoot: '.' }]);
  }
  return defineConfig({
    testDir: 'playwright_tests_new/E2E',
    testMatch: ['**/test/**/*.spec.ts'],
    testIgnore: [
      ...localWorktreeTestIgnorePatterns,
      ...(env.PLAYWRIGHT_INCLUDE_A11Y === 'true' || env.PLAYWRIGHT_INCLUDE_WAVE_A11Y === 'true' ? [] : ['**/*.a11y.spec.ts']),
    ],
    use: {
      baseURL: baseUrl,
      ...resolveActionTimeouts(env, { actionTimeout: 60_000, navigationTimeout: 60_000 }),
    },
    /* Run tests in files in parallel */
    fullyParallel: true,
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: true,
    /* Retry on CI only */
    retries: env.CI ? 1 : 0,

    timeout: 300_000, // 5 minutes per test maximum as on first nightly run tests were taking too long
    expect: {
      timeout: 120_000, // Same reason as above
    },
    reportSlowTests: null,

    /* Control the number of parallel test workers. */
    workers: workerCount,
    outputDir: env.PLAYWRIGHT_OUTPUT_DIR?.trim() || 'test-results',
    globalSetup: require.resolve('./playwright_tests_new/common/playwright.global.setup.ts'),

    reporter,

    projects: [
      {
        name: 'firefox',
        grep: e2eTagFilters.grep,
        grepInvert: buildTagRegex([...e2eTagFilters.excludedTags, ...nightlyCrossBrowserExcludedTags]),
        use: {
          ...devices['Desktop Firefox'],
          headless: headlessMode,
          trace: {
            mode: 'retain-on-failure',
            snapshots: { dom: true, aria: true, screen: true },
            screenshots: true,
            sources: true,
          },
          screenshot: {
            mode: 'only-on-failure',
            fullPage: true,
          },
          video: 'off',
        },
      },
      {
        name: 'webkit',
        grep: e2eTagFilters.grep,
        grepInvert: buildTagRegex([...e2eTagFilters.excludedTags, ...nightlyCrossBrowserExcludedTags]),
        use: {
          headless: headlessMode,
          trace: {
            mode: 'retain-on-failure',
            snapshots: { dom: true, aria: true, screen: true },
            screenshots: true,
            sources: true,
          },
          screenshot: {
            mode: 'only-on-failure',
            fullPage: true,
          },
          video: 'off',
        },
      },
    ],
  });
};

const config = buildConfig(process.env);

(config as { __test__?: unknown }).__test__ = {
  buildConfig,
  NIGHTLY_CROSS_BROWSER_EXCLUDED_TAGS,
  resolveOdhinIndexFilename,
  resolveOdhinOutputFolder,
  resolveWorkerCount,
};

module.exports = config;
