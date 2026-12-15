const assert = require('node:assert/strict');
const test = require('node:test');

const { validateRemoteEndpointIsolation, validateRemoteSettings, validateTarget } = require('./run-playwright-environment.cjs');

test('accepts a loopback local target over HTTP', () => {
  assert.doesNotThrow(() => validateTarget('local', new URL('http://localhost:3000')));
});

test('rejects a non-loopback local target', () => {
  assert.throws(() => validateTarget('local', new URL('https://manage-case.demo.platform.hmcts.net')), /localhost or a loopback/);
});

test('accepts the exact remote S2S lease endpoint', () => {
  assert.doesNotThrow(() =>
    validateRemoteSettings('demo', {
      S2S_URL: 'http://rpe-service-auth-provider-demo.service.core-compute-demo.internal/testing-support/lease',
    })
  );
});

test('rejects a look-alike remote S2S host', () => {
  assert.throws(
    () =>
      validateRemoteSettings('demo', {
        S2S_URL: 'http://attacker-demo.service.core-compute-demo.internal.evil.example/testing-support/lease',
      }),
    /must target the demo/
  );
});

test('rejects cross-environment endpoint settings', () => {
  assert.throws(
    () => validateRemoteEndpointIsolation('aat', { IDAM_API_URL: 'https://idam-api.demo.platform.hmcts.net' }),
    /another remote environment/
  );
});

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { captureLaunch } = require('./run-playwright-environment.mock.cjs');
const { enhanceGeneratedReport } = require('../playwright_tests_new/common/reporters/odhin-report-enhancer.cjs');

test('same-target launches share the CCD gate while sessions and reports remain isolated', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xui-launcher-gate-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = captureLaunch(root, 'demo', 'https://manage-case.demo.platform.hmcts.net');
  const second = captureLaunch(root, 'demo', 'https://manage-case.demo.platform.hmcts.net');
  const aat = captureLaunch(root, 'aat', 'https://manage-case.aat.platform.hmcts.net');
  assert.equal(first.PW_E2E_CCD_SETUP_GATE_DIR, second.PW_E2E_CCD_SETUP_GATE_DIR);
  assert.notEqual(first.PW_E2E_CCD_SETUP_GATE_DIR, aat.PW_E2E_CCD_SETUP_GATE_DIR);
  assert.notEqual(first.PW_SESSION_DIR, second.PW_SESSION_DIR);
  assert.notEqual(first.PLAYWRIGHT_OUTPUT_DIR, second.PLAYWRIGHT_OUTPUT_DIR);
  assert.equal(first.PW_IDENTITY_LEASE_DIR, second.PW_IDENTITY_LEASE_DIR);
});

test('profile Perfetto output is published by the normal Odhín enhancer', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xui-launcher-perfetto-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = captureLaunch(root, 'demo', 'https://manage-case.demo.platform.hmcts.net');
  fs.mkdirSync(path.dirname(env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(env.PLAYWRIGHT_PERFETTO_OUTPUT_FILE, '{"traceEvents":[]}');
  fs.mkdirSync(env.PLAYWRIGHT_REPORT_FOLDER, { recursive: true });
  const report = path.join(env.PLAYWRIGHT_REPORT_FOLDER, 'index.html');
  fs.writeFileSync(report, '<html><head></head><body><div class="tab"></div><div id="TabDashboard"></div></body></html>');
  enhanceGeneratedReport(env.PLAYWRIGHT_REPORT_FOLDER, []);
  assert.ok(fs.readFileSync(report, 'utf8').includes('perfetto/perfetto.json'), 'Report exposes the generated Perfetto trace');
  assert.equal(
    fs.readFileSync(path.join(env.PLAYWRIGHT_REPORT_FOLDER, 'perfetto', 'perfetto.json'), 'utf8'),
    '{"traceEvents":[]}'
  );
});
