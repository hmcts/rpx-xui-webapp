import { defineConfig, devices } from '@playwright/test';
import { execSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { version as appVersion } from './package.json';
import {
  logResolvedTagFilters,
  parseNonNegativeInt,
  resolveActionTimeouts,
  resolveDefaultReporter,
  resolveLocalWorktreeTestIgnorePatterns,
  resolveTagFilters,
  resolveWorkerCount,
} from './playwright-config-utils';
type EnvMap = NodeJS.ProcessEnv;

const withPlaywrightTagsAlias = (env: EnvMap): EnvMap =>
  env.E2E_PW_INCLUDE_TAGS || !env.PLAYWRIGHT_TAGS ? env : { ...env, E2E_PW_INCLUDE_TAGS: env.PLAYWRIGHT_TAGS };

const resolveOdhinOutputFolder = (env: EnvMap = process.env) =>
  env.PLAYWRIGHT_REPORT_FOLDER ?? 'functional-output/tests/playwright-e2e/odhin-report';

const resolveOdhinIndexFilename = (env: EnvMap = process.env): string =>
  env.PLAYWRIGHT_REPORT_INDEX_FILENAME?.trim() || 'xui-playwright-e2e.html';

const resolvePerfettoOutputFile = (env: EnvMap = process.env) => {
  const outputDir =
    env.PLAYWRIGHT_OUTPUT_DIR?.trim() || `${resolveOdhinOutputFolder(env).replace(/\/odhin-report$/, '')}/test-results`;
  return env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE?.trim() || `${outputDir}/perfetto.json`;
};

const resolveOdhinTitle = (env: EnvMap = process.env): string => {
  const configured = env.PW_ODHIN_TITLE?.trim();
  if (configured) {
    return configured;
  }
  return env.PLAYWRIGHT_INCLUDE_A11Y === 'true' ? 'RPX-XUI-WEBAPP Accessibility' : 'RPX-XUI-WEBAPP Playwright E2E';
};

export const buildConfig = (env: EnvMap = process.env) => {
  const e2eEnv = withPlaywrightTagsAlias(env);
  const temporaryProbePattern = '**/_tmp_*.spec.ts';
  const localWorktreeTestIgnorePatterns = resolveLocalWorktreeTestIgnorePatterns();
  const headlessMode = env.HEAD !== 'true';
  const odhinOutputFolder = env.PLAYWRIGHT_REPORT_FOLDER ?? 'functional-output/tests/playwright-e2e/odhin-report';
  const baseUrl = env.TEST_URL || 'https://manage-case.aat.platform.hmcts.net';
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
  logResolvedTagFilters('E2E', e2eTagFilters, e2eEnv);

  const parsePositiveInt = (raw: string | undefined): number | undefined => {
    if (!raw) {
      return undefined;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return undefined;
    }
    return parsed;
  };

  const retries = parseNonNegativeInt(env.PW_E2E_RETRIES) ?? 2;
  const globalTimeoutMs = parsePositiveInt(env.PW_E2E_GLOBAL_TIMEOUT_MS);
  const isAccessibilityRun = env.PLAYWRIGHT_INCLUDE_A11Y === 'true' || env.PLAYWRIGHT_INCLUDE_WAVE_A11Y === 'true';
  const disableGenericFailureArtifacts = env.PLAYWRIGHT_DISABLE_GENERIC_FAILURE_ARTIFACTS === 'true';
  const prewarmAccessibilitySession = isAccessibilityRun && env.PW_A11Y_PREWARM_SESSION === 'true';
  const globalSetups = [
    ...(env.PW_TARGET_PREFLIGHT?.trim().toLowerCase() === 'true'
      ? ['./playwright_tests_new/common/targetEnvironmentPreflight.ts']
      : []),
    ...(prewarmAccessibilitySession ? ['./playwright_tests_new/E2E/setup/a11ySession.global-setup.ts'] : []),
  ];
  const testTimeoutMs = isAccessibilityRun ? (parsePositiveInt(env.PW_A11Y_TEST_TIMEOUT_MS) ?? 60_000) : 180_000;
  const expectTimeoutMs = isAccessibilityRun ? (parsePositiveInt(env.PW_A11Y_EXPECT_TIMEOUT_MS) ?? 7_000) : 60_000;

  const resolveEnvironmentFromUrl = (url: string) => {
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

  const resolveBranchName = () => {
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

  const workerCount = resolveWorkerCount(env);
  const resolveAgentHardware = () => {
    const cpuCores = cpus()?.length ?? 'unknown';
    const totalRamGiB = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
    return `agent_cpu_cores=${cpuCores} | agent_ram_gib=${totalRamGiB}`;
  };
  const targetEnv = env.TEST_TYPE ?? resolveEnvironmentFromUrl(baseUrl);
  const runContext = env.CI ? 'ci' : 'local-run';
  const testEnvironment = `${targetEnv} | ${runContext} | configured_workers=${workerCount} | ${resolveAgentHardware()}`;
  const reportBranch = resolveBranchName();

  const testIgnore = [
    temporaryProbePattern,
    '**/test/smoke/smokeTest.spec.ts',
    ...localWorktreeTestIgnorePatterns,
    ...(isAccessibilityRun ? [] : ['**/*.a11y.spec.ts']),
  ];
  const reporter: [string, Record<string, unknown> | undefined][] = [
    [resolveDefaultReporter(env), undefined],
    ['./playwright_tests_new/common/reporters/flake-gate.reporter.cjs', undefined],
    [
      './playwright_tests_new/common/reporters/test-ledger.reporter.cjs',
      { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp' },
    ],
    [
      './playwright_tests_new/common/reporters/events.reporter.cjs',
      { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp', suite: 'e2e' },
    ],
    ...(env.PW_ENABLE_PERFETTO !== 'false'
      ? [['perfetto', { outputFile: resolvePerfettoOutputFile(env) }] as [string, Record<string, unknown>]]
      : []),
    [
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs',
      {
        outputFolder: odhinOutputFolder,
        indexFilename: resolveOdhinIndexFilename(env),
        title: resolveOdhinTitle(env),
        testEnvironment,
        project: env.PLAYWRIGHT_REPORT_PROJECT ?? 'RPX XUI Webapp - E2E',
        release: env.PLAYWRIGHT_REPORT_RELEASE ?? `${appVersion} | branch=${reportBranch}`,
        startServer: false,
        consoleLog: true,
        consoleError: true,
        testOutput: 'only-on-failure',
      },
    ],
  ];
  if (isAccessibilityRun && env.PW_A11Y_EVIDENCE_RUN_ID) {
    reporter.push(['./playwright_tests_new/common/reporters/accessibility-evidence.reporter.ts', undefined]);
  }
  if (env.CI && !isAccessibilityRun) {
    reporter.push(['json', { outputFile: env.PLAYWRIGHT_JSON_OUTPUT ?? `${odhinOutputFolder}/ci-evidence/playwright.json` }]);
  }
  if (env.PLAYWRIGHT_JUNIT_OUTPUT?.trim()) {
    reporter.push(['junit', { outputFile: env.PLAYWRIGHT_JUNIT_OUTPUT.trim(), addFileAttribute: true, fileRoot: '.' }]);
  }
  return defineConfig({
    testDir: 'playwright_tests_new/E2E',
    testMatch: ['**/test/**/*.spec.ts'],
    testIgnore,
    ...(globalSetups.length > 0 ? { globalSetup: globalSetups.length === 1 ? globalSetups[0] : globalSetups } : {}),
    fullyParallel: true,
    forbidOnly: true,
    retries,
    timeout: testTimeoutMs,
    expect: {
      timeout: expectTimeoutMs,
    },
    ...(globalTimeoutMs ? { globalTimeout: globalTimeoutMs } : {}),
    outputDir: env.PLAYWRIGHT_OUTPUT_DIR?.trim() || 'test-results',
    workers: workerCount,
    reporter,
    use: {
      baseURL: baseUrl,
      ...resolveActionTimeouts(env),
      trace: disableGenericFailureArtifacts
        ? 'off'
        : { mode: 'retain-on-failure', snapshots: { dom: true, aria: true, screen: true }, screenshots: true, sources: true },
      screenshot: disableGenericFailureArtifacts
        ? 'off'
        : {
            mode: 'only-on-failure',
            fullPage: true,
          },
      video: 'off',
      headless: headlessMode,
    },
    projects: [
      {
        name: 'chromium',
        grep: e2eTagFilters.grep,
        grepInvert: e2eTagFilters.grepInvert,
        use: {
          ...devices['Desktop Chrome'],
          channel: 'chrome',
        },
      },
    ],
  });
};

const config = buildConfig(process.env);

(config as { __test__?: unknown }).__test__ = {
  buildConfig,
  resolveOdhinIndexFilename,
  resolveOdhinTitle,
  resolveWorkerCount,
};

export default config;
