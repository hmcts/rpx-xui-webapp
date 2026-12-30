import { defineConfig, devices } from '@playwright/test';
import { execSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { version as appVersion } from './package.json';
import {
  logResolvedTagFilters,
  parseNonNegativeInt,
  resolveLocalWorktreeTestIgnorePatterns,
  resolveApiProjectWorkerCount,
  resolveActionTimeouts,
  resolveDefaultReporter,
  resolveTagFilters,
  resolveWorkerCount,
} from './playwright-config-utils';
import workAllocationTarget from './playwright-work-allocation-target.cjs';

const { resolveWorkAllocationExuiOrigin, resolveWorkAllocationTargetUrl } = workAllocationTarget;
type EnvMap = NodeJS.ProcessEnv;

const withPlaywrightTagsAlias = (env: EnvMap): EnvMap =>
  env.E2E_PW_INCLUDE_TAGS || !env.PLAYWRIGHT_TAGS ? env : { ...env, E2E_PW_INCLUDE_TAGS: env.PLAYWRIGHT_TAGS };

const defaultBaseUrl = 'https://manage-case.aat.platform.hmcts.net';
const defaultApiTagFilterConfigPath = 'playwright_tests_new/api/service-tag-filter.json';
const defaultE2eTagFilterConfigPath = 'playwright_tests_new/E2E/tag-filter.json';
const ownedWorkAllocationSpec = 'playwright_tests_new/api/action-work-allocation.api.ts';

export const axeTestEnabled = process.env.ENABLE_AXE_TESTS === 'true';

const resolveBaseUrl = (env: EnvMap = process.env) => env.TEST_URL || defaultBaseUrl;

const resolveHeadlessMode = (env: EnvMap = process.env) => env.HEAD !== 'true';

const resolveOdhinOutputFolder = (env: EnvMap = process.env) =>
  env.PLAYWRIGHT_REPORT_FOLDER ?? 'functional-output/tests/playwright-e2e/odhin-report';

const resolvePerfettoOutputFile = (env: EnvMap = process.env) => {
  const outputDir =
    env.PLAYWRIGHT_OUTPUT_DIR?.trim() || `${resolveOdhinOutputFolder(env).replace(/\/odhin-report$/, '')}/test-results`;
  return env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE?.trim() || `${outputDir}/perfetto.json`;
};

const resolveOdhinIndexFilename = (env: EnvMap = process.env): string => {
  const configured = env.PLAYWRIGHT_REPORT_INDEX_FILENAME?.trim();
  if (configured) {
    return configured;
  }
  const outputFolder = resolveOdhinOutputFolder(env).toLowerCase();
  if (outputFolder.includes('playwright-api') || outputFolder.includes('api_functional')) {
    return 'xui-playwright-api.html';
  }
  if (outputFolder.includes('playwright-integration')) {
    return 'xui-playwright-integration.html';
  }
  if (outputFolder.includes('playwright-smoke')) {
    return 'xui-playwright-smoke.html';
  }
  return 'xui-playwright-e2e.html';
};

const resolveBranchName = (env: EnvMap = process.env): string => {
  const envBranch =
    env.PLAYWRIGHT_REPORT_BRANCH ||
    env.GIT_BRANCH ||
    env.BRANCH_NAME ||
    env.GITHUB_REF_NAME ||
    env.GITHUB_HEAD_REF ||
    env.BUILD_SOURCEBRANCHNAME;
  if (envBranch) {
    return envBranch.replace(/^refs\/heads\//, '').trim();
  }
  try {
    const gitBranch = execSync('git rev-parse --abbrev-ref HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .trim()
      .replace(/^refs\/heads\//, '');
    if (gitBranch && gitBranch !== 'HEAD') {
      return gitBranch;
    }
  } catch {
    // Fall back to local label when branch cannot be resolved.
  }
  return 'local';
};

const resolveE2eRetries = (env: EnvMap = process.env) => parseNonNegativeInt(env.PW_E2E_RETRIES) ?? 2;

const resolveApiRetries = (env: EnvMap = process.env) => parseNonNegativeInt(env.PW_API_RETRIES) ?? resolveE2eRetries(env);

const resolveEnvironmentFromUrl = (baseUrl: string): string => {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase();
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

const resolveTestEnvironmentLabel = (env: EnvMap, workerCount: number): string => {
  const targetEnv = env.TEST_TYPE ?? resolveEnvironmentFromUrl(resolveBaseUrl(env));
  const runContext = env.CI ? 'ci' : 'local-run';
  const cpuCores = cpus()?.length ?? 'unknown';
  const totalRamGiB = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  return `${targetEnv} | ${runContext} | configured_workers=${workerCount} | agent_cpu_cores=${cpuCores} | agent_ram_gib=${totalRamGiB}`;
};

const resolveApiTagFilters = (env: EnvMap = process.env) =>
  resolveTagFilters({
    env,
    includeTagsEnvVar: 'API_PW_INCLUDE_TAGS',
    excludedTagsEnvVar: 'API_PW_EXCLUDED_TAGS_OVERRIDE',
    configPathEnvVar: 'API_PW_TAG_FILTER_CONFIG',
    defaultConfigPath: defaultApiTagFilterConfigPath,
    requiredExcludedTags: env.PREVIEW_SEPARATE_LIVE_POSTCODE === 'true' ? ['@svc-postcode-lookup'] : [],
    globalExcludedTagsEnvVar: 'PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS',
    ignoreGlobalExcludesEnvVar: 'PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES',
    globalExcludedTagsPattern: /^(@svc-.+|@wa-action)$/,
  });

const resolveE2eTagFilters = (env: EnvMap = process.env) =>
  resolveTagFilters({
    env,
    includeTagsEnvVar: 'E2E_PW_INCLUDE_TAGS',
    excludedTagsEnvVar: 'E2E_PW_EXCLUDED_TAGS_OVERRIDE',
    configPathEnvVar: 'E2E_PW_TAG_FILTER_CONFIG',
    defaultConfigPath: defaultE2eTagFilterConfigPath,
    suiteTag: '@e2e',
    globalExcludedTagsEnvVar: 'PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS',
    ignoreGlobalExcludesEnvVar: 'PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES',
    globalExcludedTagsPattern: /^@e2e(?:-.+)?$/,
  });

const buildConfig = (env: EnvMap = process.env) => {
  const e2eEnv = withPlaywrightTagsAlias(env);
  const temporaryProbePattern = '**/_tmp_*.spec.ts';
  const localWorktreeTestIgnorePatterns = resolveLocalWorktreeTestIgnorePatterns();
  const testIgnore = [temporaryProbePattern, ...localWorktreeTestIgnorePatterns];
  const ownedWorkAllocationTarget = resolveWorkAllocationTargetUrl(env, defaultBaseUrl);
  const workerCount = resolveWorkerCount(env);
  const headlessMode = resolveHeadlessMode(env);
  const odhinOutputFolder = resolveOdhinOutputFolder(env);
  const reportBranch = resolveBranchName(env);
  const apiTagFilters = resolveApiTagFilters(env);
  const e2eTagFilters = resolveE2eTagFilters(e2eEnv);
  logResolvedTagFilters('API', apiTagFilters, env);
  logResolvedTagFilters('E2E smoke', e2eTagFilters, e2eEnv);
  const apiRetries = resolveApiRetries(env);
  const reporter: [string, Record<string, unknown> | undefined][] = [
    [resolveDefaultReporter(env), undefined],
    ['./playwright_tests_new/common/reporters/flake-gate.reporter.cjs', undefined],
    [
      './playwright_tests_new/common/reporters/test-ledger.reporter.cjs',
      { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp' },
    ],
    [
      './playwright_tests_new/common/reporters/events.reporter.cjs',
      { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp', suite: 'api' },
    ],
    ...(env.PW_ENABLE_PERFETTO !== 'false'
      ? [['perfetto', { outputFile: resolvePerfettoOutputFile(env) }] as [string, Record<string, unknown>]]
      : []),
    [
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs',
      {
        outputFolder: odhinOutputFolder,
        indexFilename: resolveOdhinIndexFilename(env),
        title: 'RPX XUI Playwright',
        testEnvironment: resolveTestEnvironmentLabel(env, workerCount),
        project: env.PLAYWRIGHT_REPORT_PROJECT ?? 'RPX XUI Webapp',
        release: env.PLAYWRIGHT_REPORT_RELEASE ?? `${appVersion} | branch=${reportBranch}`,
        startServer: false,
        consoleLog: true,
        consoleError: true,
        testOutput: 'only-on-failure',
      },
    ],
  ];
  if (env.CI && env.PLAYWRIGHT_INCLUDE_A11Y !== 'true' && env.PLAYWRIGHT_INCLUDE_WAVE_A11Y !== 'true') {
    reporter.push(['json', { outputFile: env.PLAYWRIGHT_JSON_OUTPUT ?? `${odhinOutputFolder}/ci-evidence/playwright.json` }]);
  }
  if (env.PLAYWRIGHT_JUNIT_OUTPUT?.trim()) {
    reporter.push(['junit', { outputFile: env.PLAYWRIGHT_JUNIT_OUTPUT.trim(), addFileAttribute: true, fileRoot: '.' }]);
  }
  return defineConfig({
    use: {
      baseURL: resolveBaseUrl(env),
      ...resolveActionTimeouts(env),
    },
    testDir: '.',
    testMatch: [
      'playwright_tests/**/*.test.ts',
      'playwright_tests_new/E2E/**/*.spec.ts',
      'playwright_tests_new/integration/**/*.spec.ts',
    ],
    testIgnore,
    fullyParallel: true,
    forbidOnly: true,
    retries: resolveE2eRetries(env),
    timeout: 180_000,
    expect: {
      timeout: 60_000,
    },
    reportSlowTests: null,
    outputDir: env.PLAYWRIGHT_OUTPUT_DIR?.trim() || 'test-results',
    workers: workerCount,
    reporter,
    projects: [
      {
        name: 'chromium',
        testIgnore: [
          'playwright_tests_new/api/**',
          'playwright_tests_new/E2E/test/smoke/smokeTest.spec.ts',
          temporaryProbePattern,
          ...localWorktreeTestIgnorePatterns,
        ],
        use: {
          baseURL: resolveBaseUrl(env),
          ...devices['Desktop Chrome'],
          channel: 'chrome',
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
        name: 'smoke',
        testMatch: ['playwright_tests_new/E2E/test/smoke/smokeTest.spec.ts'],
        grep: e2eTagFilters.grep,
        grepInvert: e2eTagFilters.grepInvert,
        use: {
          baseURL: resolveBaseUrl(env),
          ...devices['Desktop Chrome'],
          channel: 'chrome',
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
        name: 'node-api',
        testMatch: ['playwright_tests_new/api/**/*.api.ts'],
        testIgnore: resolveWorkAllocationExuiOrigin(ownedWorkAllocationTarget)
          ? testIgnore
          : [...testIgnore, ownedWorkAllocationSpec],
        grep: apiTagFilters.grep,
        grepInvert: apiTagFilters.grepInvert,
        fullyParallel: true,
        workers: resolveApiProjectWorkerCount(env),
        retries: apiRetries,
        timeout: 60_000,
        expect: {
          timeout: 10_000,
        },
        use: {
          headless: true,
          screenshot: 'off',
          video: 'off',
          trace: {
            mode: 'retain-on-failure',
            snapshots: { dom: true, aria: true, screen: true },
            screenshots: true,
            sources: true,
          },
        },
      },
    ],
  });
};

const config = buildConfig(process.env);

(config as { __test__?: unknown }).__test__ = {
  resolveBaseUrl,
  resolveWorkerCount,
  resolveApiProjectWorkerCount,
  resolveBranchName,
  resolveApiTagFilters,
  resolveE2eTagFilters,
  resolveApiRetries,
  resolveE2eRetries,
  resolveDefaultReporter,
  buildConfig,
};

export default config;
