const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, mkdtempSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const root = path.resolve(__dirname, '..');
const REMOTE_ENVIRONMENTS = ['aat', 'demo'];

function resolveEnvironmentFile(environment, rootDirectory, hostEnvironment = process.env) {
  if (environment !== 'local') {
    return path.join(rootDirectory, `.env.${environment}`);
  }

  if (hostEnvironment.PW_ENV_FILE?.trim()) {
    return path.resolve(rootDirectory, hostEnvironment.PW_ENV_FILE.trim());
  }

  return path.join(rootDirectory, '.env.local');
}

function validateTarget(environment, target) {
  if (target.username || target.password || !['http:', 'https:'].includes(target.protocol)) {
    throw new Error('The selected target must be an HTTP(S) HMCTS deployment without embedded credentials');
  }

  if (environment === 'local') {
    if (!new Set(['localhost', '127.0.0.1', '::1', '[::1]']).has(target.hostname)) {
      throw new Error('The local target must resolve to localhost or a loopback address');
    }
    return;
  }

  if (target.protocol !== 'https:' || !target.hostname.endsWith(`.${environment}.platform.hmcts.net`)) {
    throw new Error(`The selected target must be an HTTPS ${environment} HMCTS deployment`);
  }
}

function validateRemoteSettings(environment, settings) {
  const expectedS2sHost = `rpe-service-auth-provider-${environment}.service.core-compute-${environment}.internal`;
  const s2sUrl = settings.S2S_URL || `http://${expectedS2sHost}/testing-support/lease`;
  const s2s = new URL(s2sUrl);
  const normalizedPath = s2s.pathname.replace(/\/+$/, '');
  if (
    !['http:', 'https:'].includes(s2s.protocol) ||
    s2s.username ||
    s2s.password ||
    s2s.hostname !== expectedS2sHost ||
    normalizedPath !== '/testing-support/lease' ||
    s2s.search ||
    s2s.hash
  ) {
    throw new Error(`S2S_URL in .env.${environment} must target the ${environment} testing-support lease endpoint`);
  }
}

function validateRemoteEndpointIsolation(environment, settings) {
  const otherEnvironments = REMOTE_ENVIRONMENTS.filter((candidate) => candidate !== environment);
  for (const [key, value] of Object.entries(settings)) {
    if (/(URL|URI|ENDPOINT)/.test(key) && URL.canParse(value)) {
      const hostname = new URL(value).hostname;
      if (otherEnvironments.some((otherEnvironment) => new RegExp(`[.-]${otherEnvironment}\\.`).test(hostname))) {
        throw new Error(`${key} in .env.${environment} points to another remote environment`);
      }
    }
  }
}

function run() {
  const [environment, ...args] = process.argv.slice(2);
  if (![...REMOTE_ENVIRONMENTS, 'local'].includes(environment)) {
    throw new Error('Usage: node scripts/run-playwright-environment.cjs <aat|demo|local> [Playwright test arguments]');
  }

  const file = resolveEnvironmentFile(environment, root);
  const settings = parseEnv(readFileSync(file, 'utf8'));
  if (environment !== 'local' && settings.TEST_ENV?.toLowerCase() !== environment) {
    throw new Error(`.env.${environment} must declare TEST_ENV=${environment}`);
  }
  if (environment === 'local' && settings.TEST_ENV?.trim().toLowerCase() !== 'local') {
    throw new Error(`${path.basename(file)} must declare TEST_ENV=local; do not use an AAT or demo profile for local mode`);
  }

  const target = new URL(
    process.env.PW_TEST_TARGET_URL ||
      settings.TEST_URL ||
      (environment === 'local' ? 'http://localhost:3000/' : `https://manage-case.${environment}.platform.hmcts.net/`)
  );
  validateTarget(environment, target);
  if (environment !== 'local') {
    validateRemoteSettings(environment, settings);
    validateRemoteEndpointIsolation(environment, settings);
  }

  // Only carry over host settings. Test credentials and configuration come from the selected file.
  const host =
    /^(PATH|Path|HOME|USERPROFILE|USER|LOGNAME|LANG|LC_\w+|TZ|TMPDIR|TMP|TEMP|SYSTEMROOT|WINDIR|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|PLAYWRIGHT_BROWSERS_PATH)$/;
  const hostEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => host.test(key)));
  const stateBase = path.join(root, '.sessions', environment, target.host.replace(':', '-'));
  mkdirSync(stateBase, { recursive: true, mode: 0o700 });
  const stateDir = mkdtempSync(path.join(stateBase, 'run-'));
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
    PW_TARGET_PREFLIGHT: 'true',
    PW_SESSION_DIR: stateDir,
    PW_IDENTITY_LEASE_DIR: path.join(stateBase, 'identity-leases'),
    PW_E2E_CCD_SETUP_GATE_DIR: path.join(stateBase, 'ccd-case-setup'),
    PW_DYNAMIC_ORGANISATION_RUN_ID: path.basename(stateDir),
    PW_DYNAMIC_ORGANISATION_CACHE_DIR: path.join(stateDir, 'dynamic-organisations'),
    PLAYWRIGHT_OUTPUT_DIR: path.join(runDir, 'results'),
    PLAYWRIGHT_REPORT_FOLDER: path.join(runDir, 'odhin-report'),
    PLAYWRIGHT_JUNIT_OUTPUT: path.join(runDir, 'junit.xml'),
    PLAYWRIGHT_JUNIT_OUTPUT_FILE: path.join(runDir, 'junit.xml'),
    PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(runDir, 'html-report'),
    PLAYWRIGHT_PERFETTO_OUTPUT_FILE: path.join(runDir, 'test-results', 'perfetto.json'),
  };
  if (environment !== 'local') {
    Object.assign(env, {
      IDAM_WEB_URL:
        settings.IDAM_WEB_URL || settings.SERVICES_IDAM_WEB_URL || `https://idam-web-public.${environment}.platform.hmcts.net`,
      IDAM_API_URL:
        settings.IDAM_API_URL || settings.SERVICES_IDAM_API_URL || `https://idam-api.${environment}.platform.hmcts.net`,
      IDAM_TESTING_SUPPORT_URL:
        settings.IDAM_TESTING_SUPPORT_URL ||
        settings.IDAM_TESTING_SUPPORT_USERS_URL ||
        `https://idam-testing-support-api.${environment}.platform.hmcts.net`,
      CITIZEN_FRONTEND_BASE_URL: settings.CITIZEN_FRONTEND_BASE_URL || `https://privatelaw.${environment}.platform.hmcts.net/`,
      S2S_URL:
        settings.S2S_URL ||
        `http://rpe-service-auth-provider-${environment}.service.core-compute-${environment}.internal/testing-support/lease`,
    });
  }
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

module.exports = {
  resolveEnvironmentFile,
  validateRemoteEndpointIsolation,
  validateRemoteSettings,
  validateTarget,
};

if (require.main === module) {
  try {
    run();
  } catch (error) {
    console.error(error.code === 'ENOENT' ? 'Populate the selected environment file before running Playwright.' : error.message);
    process.exitCode = 1;
  }
}
