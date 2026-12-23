const assert = require('node:assert/strict');
const test = require('node:test');
const { validateHearingPoolSettings } = require('./prl-hearings-pool-settings.cjs');

function settings() {
  const env = { PRL_HEARINGS_CASE_SETUP: 'true' };
  for (let slot = 1; slot <= 4; slot++) {
    env[`HEARING_MANAGER_CR84_ON_${slot}_USERNAME`] = `worker-${slot}@example.test`;
    env[`HEARING_MANAGER_CR84_ON_${slot}_PASSWORD`] = 'synthetic-test-password';
  }
  return env;
}

test('accepts the full pool and rejects any incomplete slot', () => {
  validateHearingPoolSettings(settings());
  for (let slot = 1; slot <= 4; slot++) {
    const env = settings();
    delete env[`HEARING_MANAGER_CR84_ON_${slot}_PASSWORD`];
    assert.throws(() => validateHearingPoolSettings(env), /Missing credentials/);
  }
});

test('rejects aliases resolving to the same user regardless of case or whitespace', () => {
  assert.throws(
    () => validateHearingPoolSettings({ ...settings(), HEARING_MANAGER_CR84_ON_4_USERNAME: ' WORKER-1@example.test ' }),
    /four distinct/
  );
});

test('rejects any forced worker slot and a single-user override', () => {
  for (const value of ['', '0', '1']) {
    assert.throws(() => validateHearingPoolSettings({ ...settings(), PW_HEARING_MANAGER_POOL_INDEX: value }), /forced/);
  }
  assert.throws(
    () => validateHearingPoolSettings({ ...settings(), PW_HEARINGS_USER_IDENTIFIER: 'HEARING_MANAGER_CR84_ON-1' }),
    /numbered/
  );
});

test('requires fresh case setup instead of a shared pre-existing case', () => {
  assert.throws(() => validateHearingPoolSettings({ ...settings(), PRL_HEARINGS_CASE_SETUP: 'false' }), /fresh/);
});
