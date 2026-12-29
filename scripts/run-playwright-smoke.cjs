#!/usr/bin/env node

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ensureTagPrefix = (value) => {
  const normalized = String(value ?? '').trim();
  if (!normalized) {
    return '';
  }
  return normalized.startsWith('@') ? normalized : `@${normalized}`;
};

const splitTagInput = (raw) => {
  if (!raw) {
    return [];
  }
  const seen = new Set();
  const tags = [];
  for (const token of String(raw).split(/[\s,]+/)) {
    const tag = ensureTagPrefix(token);
    if (!tag || tag === '@none' || seen.has(tag)) {
      continue;
    }
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
};

const resolveBooleanEnvFlag = (rawValue) =>
  ['1', 'true', 'yes', 'on'].includes(
    String(rawValue ?? '')
      .trim()
      .toLowerCase()
  );

const hasCliOption = (args, optionName) => args.some((arg) => arg === optionName || arg.startsWith(`${optionName}=`));

const buildSmokePlaywrightArgs = (env = process.env, extraArgs = process.argv.slice(2)) => {
  const args = ['test', '--project=smoke', ...extraArgs];
  const smokeGloballyExcluded =
    !resolveBooleanEnvFlag(env.PLAYWRIGHT_IGNORE_GLOBAL_EXCLUDES) &&
    splitTagInput(env.PLAYWRIGHT_GLOBAL_EXCLUDED_TAGS).includes('@e2e-smoke');

  if (!smokeGloballyExcluded) return args;
  if (!hasCliOption(args, '--pass-with-no-tests')) args.push('--pass-with-no-tests');
  if (!hasCliOption(args, '--reporter')) args.push('--reporter=list');
  return args;
};

const buildSmokeEnvironment = (env = process.env) => ({
  ...env,
  ...(env.PW_PREVIEW_SMOKE_DEMO === 'true' && {
    TEST_ENV: 'demo',
    TEST_TYPE: 'DEMO',
    TEST_URL: 'https://manage-case.demo.platform.hmcts.net',
    EXUI_BASE_URL: 'https://manage-case.demo.platform.hmcts.net',
    MANAGE_CASES_BASE_URL: 'https://manage-case.demo.platform.hmcts.net/cases',
    CITIZEN_FRONTEND_BASE_URL: 'https://privatelaw.demo.platform.hmcts.net/',
  }),
  PLAYWRIGHT_REPORT_INDEX_FILENAME: env.PLAYWRIGHT_REPORT_INDEX_FILENAME || 'xui-playwright-smoke.html',
  PLAYWRIGHT_REPORT_FOLDER:
    env.PLAYWRIGHT_SMOKE_REPORT_FOLDER ||
    (env.CI
      ? 'functional-output/tests/playwright-smoke/odhin-report'
      : env.PLAYWRIGHT_REPORT_FOLDER || 'functional-output/tests/playwright-e2e/odhin-report'),
  PLAYWRIGHT_OUTPUT_DIR:
    env.PLAYWRIGHT_OUTPUT_DIR || (env.CI ? 'functional-output/tests/playwright-smoke/test-results' : 'test-results'),
});

const run = () => {
  if (process.env.PW_SKIP_PREVIEW_SMOKE === 'true') {
    const smokeEnvironment = buildSmokeEnvironment();
    fs.rmSync(smokeEnvironment.PLAYWRIGHT_REPORT_FOLDER, { recursive: true, force: true });
    fs.rmSync(smokeEnvironment.PLAYWRIGHT_OUTPUT_DIR, { recursive: true, force: true });
    process.stdout.write('Skipping Playwright smoke for the Accessibility only preview mode.\n');
    return;
  }

  const smokeEnvironment = buildSmokeEnvironment();
  const reportDir = smokeEnvironment.PLAYWRIGHT_REPORT_FOLDER;
  fs.rmSync(reportDir, { recursive: true, force: true });
  const playwrightCli = path.join(path.dirname(require.resolve('playwright/package.json')), 'cli.js');
  const result = spawnSync(process.execPath, [playwrightCli, ...buildSmokePlaywrightArgs()], {
    stdio: 'inherit',
    env: smokeEnvironment,
  });
  if (result.error) {
    throw result.error;
  }
  process.exit(result.status ?? 1);
};

if (require.main === module) {
  run();
}

module.exports = {
  buildSmokeEnvironment,
  buildSmokePlaywrightArgs,
  splitTagInput,
};
