const { spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const root = path.resolve(__dirname, '..');

function run() {
  const [environment, ...args] = process.argv.slice(2);
  if (!['aat', 'demo'].includes(environment)) {
    throw new Error('Usage: node scripts/run-playwright-environment.cjs <aat|demo> [Playwright test arguments]');
  }

  const file = path.join(root, `.env.${environment}`);
  const settings = parseEnv(readFileSync(file, 'utf8'));
  if (settings.TEST_ENV?.toLowerCase() !== environment) {
    throw new Error(`.env.${environment} must declare TEST_ENV=${environment}`);
  }

  const target = new URL(
    process.env.PW_TEST_TARGET_URL || settings.TEST_URL || `https://manage-case.${environment}.platform.hmcts.net/`
  );
  if (
    target.protocol !== 'https:' ||
    !target.hostname.endsWith(`.${environment}.platform.hmcts.net`) ||
    target.username ||
    target.password
  ) {
    throw new Error(`The selected target must be an HTTPS ${environment} HMCTS deployment`);
  }

  const otherEnvironment = environment === 'aat' ? 'demo' : 'aat';
  for (const [key, value] of Object.entries(settings)) {
    if (
      /(URL|URI|ENDPOINT)/.test(key) &&
      URL.canParse(value) &&
      new RegExp(`[.-]${otherEnvironment}\\.`).test(new URL(value).hostname)
    ) {
      throw new Error(`${key} in .env.${environment} points to ${otherEnvironment}`);
    }
  }

  // Only carry over host settings. Test credentials and configuration come from the selected file.
  const host =
    /^(PATH|Path|HOME|USERPROFILE|USER|LOGNAME|LANG|LC_\w+|TZ|TMPDIR|TMP|TEMP|SYSTEMROOT|WINDIR|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|PLAYWRIGHT_BROWSERS_PATH)$/;
  const hostEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => host.test(key)));
  const stateDir = path.join(root, '.sessions', environment, target.host.replace(':', '-'));
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const reports = path.join(root, 'test-results', 'environment-runs');
  mkdirSync(reports, { recursive: true, mode: 0o700 });
  const runDir = mkdtempSync(path.join(reports, `${environment}-`));
  const env = {
    ...hostEnv,
    ...settings,
    PW_ENV_FILE: file,
    DOTENV_CONFIG_PATH: file,
    TEST_ENV: environment,
    TEST_TYPE: environment.toUpperCase(),
    TEST_URL: target.origin + '/',
    EXUI_BASE_URL: target.origin,
    MANAGE_CASES_BASE_URL: target.origin + '/cases',
    IDAM_WEB_URL:
      settings.IDAM_WEB_URL || settings.SERVICES_IDAM_WEB_URL || `https://idam-web-public.${environment}.platform.hmcts.net`,
    IDAM_API_URL: settings.IDAM_API_URL || settings.SERVICES_IDAM_API_URL || `https://idam-api.${environment}.platform.hmcts.net`,
    IDAM_TESTING_SUPPORT_URL:
      settings.IDAM_TESTING_SUPPORT_URL ||
      settings.IDAM_TESTING_SUPPORT_USERS_URL ||
      `https://idam-testing-support-api.${environment}.platform.hmcts.net`,
    CITIZEN_FRONTEND_BASE_URL: settings.CITIZEN_FRONTEND_BASE_URL || `https://privatelaw.${environment}.platform.hmcts.net/`,
    S2S_URL:
      settings.S2S_URL ||
      `http://rpe-service-auth-provider-${environment}.service.core-compute-${environment}.internal/testing-support/lease`,
    PW_TARGET_PREFLIGHT: 'true',
    PW_SESSION_DIR: stateDir,
    PW_IDENTITY_LEASE_DIR: path.join(stateDir, 'identity-leases'),
    PW_E2E_CCD_SETUP_GATE_DIR: path.join(stateDir, 'ccd-case-setup'),
    PLAYWRIGHT_OUTPUT_DIR: path.join(runDir, 'results'),
    PLAYWRIGHT_REPORT_FOLDER: path.join(runDir, 'odhin-report'),
    PLAYWRIGHT_JUNIT_OUTPUT: path.join(runDir, 'junit.xml'),
    PLAYWRIGHT_JUNIT_OUTPUT_FILE: path.join(runDir, 'junit.xml'),
    PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(runDir, 'html-report'),
    PLAYWRIGHT_PERFETTO_OUTPUT_FILE: path.join(runDir, 'perfetto.json'),
  };
  for (const key of ['INTEGRATION_PW_INCLUDE_TAGS', 'E2E_PW_INCLUDE_TAGS', 'API_PW_INCLUDE_TAGS']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  console.log(`Running Playwright against ${target.origin}. Evidence: ${runDir}`);
  const result = spawnSync(process.execPath, [require.resolve('@playwright/test/cli'), 'test', ...args], {
    cwd: root,
    env,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

try {
  run();
} catch (error) {
  console.error(error.code === 'ENOENT' ? 'Populate the selected environment file before running Playwright.' : error.message);
  process.exitCode = 1;
}
