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
