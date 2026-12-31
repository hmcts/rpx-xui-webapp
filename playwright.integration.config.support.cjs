/* global __dirname, require, process, URL, module */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { defineConfig, devices } = require('@playwright/test');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { readFileSync } = require('node:fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { cpus, totalmem } = require('node:os');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const identityPoolRegistry = require('./playwright_tests_new/common/identityPoolRegistry.cjs');
const { resolveConfiguredSessionPoolCapacities, resolveConfiguredPoolIdentities } = identityPoolRegistry;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { capWorkerCountForParallelSuites } = require('./playwright-worker-cap.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveEventsPath } = require('./playwright_tests_new/common/analytics/events.cjs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveBuildId } = require('./playwright_tests_new/common/analytics/trace.cjs');

const temporaryProbePattern = '**/_tmp_*.spec.ts';
const resolveLocalWorktreeTestIgnorePatterns = (rootDir = process.cwd()) => {
  const normalizedRoot = rootDir.replace(/\\/g, '/').replace(/\/$/, '');
  return [`${normalizedRoot}/.worktrees/**`, `${normalizedRoot}/worktrees/**`];
};
const defaultBaseUrl = 'https://manage-case.aat.platform.hmcts.net';
const defaultLiveTimerIntervalMs = '30000';
const defaultOdhinOutputFolder = 'functional-output/tests/playwright-integration/odhin-report';
const resolveOdhinOutputFolder = (env = process.env) => env.PLAYWRIGHT_REPORT_FOLDER || defaultOdhinOutputFolder;
const resolvePerfettoOutputFile = (env = process.env) => {
  const outputDir =
    env.PLAYWRIGHT_OUTPUT_DIR?.trim() || `${resolveOdhinOutputFolder(env).replace(/\/odhin-report$/, '')}/test-results`;
  return env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE?.trim() || `${outputDir}/perfetto.json`;
};
const INTEGRATION_TEST_TIMEOUT_MS = 180_000;
const DEFAULT_ACTION_TIMEOUT_MS = 20_000;
const DEFAULT_NAVIGATION_TIMEOUT_MS = 30_000;
const POST_SESSION_CAPTURE_JOURNEY_ALLOWANCE_MS = 30_000;
const appVersion = (() => {
  try {
    return JSON.parse(readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
})();

const resolveDefaultReporter = (env = process.env) => {
  const configured = env.PLAYWRIGHT_DEFAULT_REPORTER?.trim();
  if (configured && ['dot', 'list', 'line'].includes(configured)) {
    return configured;
  }
  return env.CI ? 'dot' : 'list';
};

const resolveRequestedWorkerCount = (env) => {
  const configured = env.FUNCTIONAL_TESTS_WORKERS?.trim();
  if (configured) {
    const parsed = Number.parseInt(configured, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return 7;
};

/**
 * Same opt-in PW_PARALLEL_SUITES cap as the browser suites; a CLI --workers flag would bypass it.
 * @param {NodeJS.ProcessEnv} [env]
 * @param {number} [cpuCount] defaults to the agent CPU count
 */
const resolveWorkerCount = (env = process.env, cpuCount = undefined) =>
  capWorkerCountForParallelSuites(resolveRequestedWorkerCount(env), env, cpuCount);

const resolvePositiveInt = (raw) => {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

const resolveActionTimeouts = (env = process.env) => ({
  actionTimeout: resolvePositiveInt(env.PW_ACTION_TIMEOUT_MS) ?? DEFAULT_ACTION_TIMEOUT_MS,
  navigationTimeout: resolvePositiveInt(env.PW_NAVIGATION_TIMEOUT_MS) ?? DEFAULT_NAVIGATION_TIMEOUT_MS,
});

const resolveIntegrationRetries = (env = process.env) => {
  const parsed = Number.parseInt(env.PW_INTEGRATION_RETRIES ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 2;
};

const resolveBrowserChannel = (env = process.env) => env.PLAYWRIGHT_BROWSER_CHANNEL?.trim() || undefined;

const resolveFlag = (rawValue, defaultValue) => {
  if (rawValue === undefined) {
    return defaultValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return defaultValue;
};

const resolveEnvironmentFromUrl = (url) => {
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
  try {
    const cpuCores = cpus()?.length ?? 'unknown';
    const totalRamGiB = Math.round((totalmem() / 1024 ** 3) * 10) / 10;
    return `agent_cpu_cores=${cpuCores} | agent_ram_gib=${totalRamGiB}`;
  } catch {
    return 'agent_cpu_cores=unknown | agent_ram_gib=unknown';
  }
};

const resolveOdhinTestOutput = (env = process.env) => {
  const configured = (env.PW_ODHIN_TEST_OUTPUT ?? 'only-on-failure').trim().toLowerCase();
  if (configured === 'true') {
    return true;
  }
  if (configured === 'false') {
    return false;
  }
  return 'only-on-failure';
};

const resolveOdhinLightweight = (env = process.env) => resolveFlag(env.PW_ODHIN_LIGHTWEIGHT, !env.CI);

const resolveOdhinConsoleCapture = (env = process.env) => ({
  consoleLog: resolveFlag(env.PW_ODHIN_CONSOLE_LOG, Boolean(env.CI)),
  consoleError: resolveFlag(env.PW_ODHIN_CONSOLE_ERROR, Boolean(env.CI)),
});

const resolveOdhinProfile = (env = process.env) => resolveFlag(env.PW_ODHIN_PROFILE, true);

const resolveOdhinRuntimeHookTimeoutMs = (env = process.env) => {
  const raw = env.PW_ODHIN_RUNTIME_HOOK_TIMEOUT_MS;
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 15000;
};

const resolveOdhinHardTimeoutMs = (env = process.env) => {
  const raw = env.PW_ODHIN_PROGRESS_HARD_TIMEOUT_MS;
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return env.CI ? 0 : 30000;
};

const resolveOdhinTimeoutExitCode = (env = process.env) => {
  const raw = env.PW_ODHIN_PROGRESS_TIMEOUT_EXIT_CODE;
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 1;
};

const resolveOdhinCompletionExitDelayMs = (env = process.env) => {
  const raw = env.PW_ODHIN_COMPLETION_EXIT_DELAY_MS;
  if (raw !== undefined) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return env.CI ? 1000 : 0;
};

const resolveOdhinForceExitOnCompletion = (env = process.env) =>
  resolveFlag(env.PW_ODHIN_FORCE_EXIT_ON_COMPLETION, Boolean(env.CI));

const buildConfig = (env = process.env) => {
  const headlessMode = env.HEAD !== 'true';
  const odhinOutputFolder = env.PLAYWRIGHT_REPORT_FOLDER ?? defaultOdhinOutputFolder;
  const baseUrl = env.TEST_URL || defaultBaseUrl;
  const workerCount = resolveWorkerCount(env);
  const localWorktreeTestIgnorePatterns = resolveLocalWorktreeTestIgnorePatterns();
  const browserChannel = resolveBrowserChannel(env);
  const enableOdhinReporter = resolveFlag(env.PW_INTEGRATION_ODHIN, true);
  const targetEnv = env.TEST_TYPE ?? resolveEnvironmentFromUrl(baseUrl);
  const runContext = env.CI ? 'ci' : 'local-run';
  const testEnvironment = `${targetEnv} | ${runContext} | configured_workers=${workerCount} | ${resolveAgentHardware()}`;
  const reporter = [[resolveDefaultReporter(env)]];
  const { consoleLog, consoleError } = resolveOdhinConsoleCapture(env);
  reporter.push(['./playwright_tests_new/common/reporters/flake-gate.reporter.cjs']);
  reporter.push([
    './playwright_tests_new/common/reporters/test-ledger.reporter.cjs',
    { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp' },
  ]);
  reporter.push([
    './playwright_tests_new/common/reporters/events.reporter.cjs',
    { outputFolder: odhinOutputFolder, repository: 'rpx-xui-webapp', suite: 'integration' },
  ]);
  if (
    enableOdhinReporter &&
    env.PW_REPORTER_PILOT === 'true' &&
    targetEnv.toLowerCase() === 'aat' &&
    baseUrl === defaultBaseUrl
  ) {
    reporter.push([
      './playwright_tests_new/common/reporters/pilot/pw-reporter-pilot.cjs',
      {
        eventFile: resolveEventsPath(env, { outputFolder: odhinOutputFolder }),
        build: resolveBuildId(env),
        commit: env.GIT_COMMIT,
      },
    ]);
  }
  if (resolveFlag(env.PW_ENABLE_PERFETTO, true)) {
    reporter.push(['perfetto', { outputFile: resolvePerfettoOutputFile(env) }]);
  }

  if (!env.CI && env.PW_LIVE_TEST_TIMER === undefined) {
    env.PW_LIVE_TEST_TIMER = '1';
  }
  if (!env.CI && env.PW_LIVE_TEST_TIMER_INTERVAL_MS === undefined) {
    env.PW_LIVE_TEST_TIMER_INTERVAL_MS = defaultLiveTimerIntervalMs;
  }

  if (enableOdhinReporter) {
    reporter.push([
      './playwright_tests_new/common/reporters/odhin-progress.reporter.cjs',
      {
        enabled: true,
        graceMs: Number.parseInt(env.PW_ODHIN_PROGRESS_GRACE_MS ?? '1500', 10) || 1500,
        intervalMs: Number.parseInt(env.PW_ODHIN_PROGRESS_INTERVAL_MS ?? '5000', 10) || 5000,
        hardTimeoutMs: resolveOdhinHardTimeoutMs(env),
        timeoutExitCode: resolveOdhinTimeoutExitCode(env),
        completionExitDelayMs: resolveOdhinCompletionExitDelayMs(env),
        forceExitOnCompletion: resolveOdhinForceExitOnCompletion(env),
      },
    ]);
    reporter.push([
      './playwright_tests_new/common/reporters/odhin-adaptive.reporter.cjs',
      {
        outputFolder: odhinOutputFolder,
        indexFilename: 'xui-playwright-integration.html',
        title: 'RPX XUI Playwright Integration',
        testEnvironment,
        project: env.PLAYWRIGHT_REPORT_PROJECT ?? 'RPX XUI Webapp',
        release: env.PLAYWRIGHT_REPORT_RELEASE ?? `${appVersion} | branch=${env.GIT_BRANCH ?? 'local'}`,
        startServer: false,
        consoleLog,
        consoleError,
        testOutput: resolveOdhinTestOutput(env),
        lightweight: resolveOdhinLightweight(env),
        profile: resolveOdhinProfile(env),
        runtimeHookTimeoutMs: resolveOdhinRuntimeHookTimeoutMs(env),
      },
    ]);
  }
  if (env.CI) {
    reporter.push(['json', { outputFile: env.PLAYWRIGHT_JSON_OUTPUT ?? `${odhinOutputFolder}/ci-evidence/playwright.json` }]);
  }
  if (env.PLAYWRIGHT_JUNIT_OUTPUT?.trim()) {
    reporter.push(['junit', { outputFile: env.PLAYWRIGHT_JUNIT_OUTPUT.trim(), addFileAttribute: true, fileRoot: '.' }]);
  }

  const trace = resolveFlag(env.PW_TRACE_RICH, true)
    ? { mode: 'retain-on-failure', snapshots: { dom: true, aria: true, screen: true }, screenshots: true, sources: true }
    : 'retain-on-failure';

  return defineConfig({
    testDir: 'playwright_tests_new/integration',
    testMatch: ['**/test/**/*.spec.ts'],
    testIgnore: [temporaryProbePattern, ...localWorktreeTestIgnorePatterns],
    forbidOnly: true,
    retries: resolveIntegrationRetries(env),
    timeout: INTEGRATION_TEST_TIMEOUT_MS,
    expect: { timeout: 60_000 },
    outputDir: env.PLAYWRIGHT_OUTPUT_DIR?.trim() || 'test-results',
    workers: workerCount,
    reporter,
    globalSetup: require.resolve('./playwright_tests_new/common/playwright.global.setup.ts'),
    use: {
      baseURL: baseUrl,
      ...resolveActionTimeouts(env),
      trace,
      screenshot: {
        mode: 'only-on-failure',
        fullPage: true,
      },
      video: 'off',
      timezoneId: 'Europe/London',
      headless: headlessMode,
    },
    projects: [
      {
        name: 'chromium',
        use: {
          ...devices['Desktop Chrome'],
          ...(browserChannel ? { channel: browserChannel } : {}),
        },
      },
    ],
  });
};

module.exports = {
  buildConfig,
  resolveFlag,
  resolveBrowserChannel,
  resolveEnvironmentFromUrl,
  resolveWorkerCount,
  resolveActionTimeouts,
  resolveIntegrationRetries,
  resolveConfiguredSessionPoolCapacities,
  resolveConfiguredPoolIdentities,
  resolveOdhinTestOutput,
  resolveOdhinLightweight,
  resolveOdhinConsoleCapture,
  resolveOdhinProfile,
  resolveOdhinRuntimeHookTimeoutMs,
  resolveOdhinHardTimeoutMs,
  resolveOdhinTimeoutExitCode,
  resolveOdhinCompletionExitDelayMs,
  resolveOdhinForceExitOnCompletion,
  INTEGRATION_TEST_TIMEOUT_MS,
  POST_SESSION_CAPTURE_JOURNEY_ALLOWANCE_MS,
};
