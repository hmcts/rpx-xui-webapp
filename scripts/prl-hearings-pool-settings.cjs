const assert = require('node:assert/strict');

function validateHearingPoolSettings(env) {
  assert.equal(env.PRL_HEARINGS_CASE_SETUP, 'true', 'The hearing pool check requires fresh PRL case setup.');
  assert.equal(env.PW_HEARING_MANAGER_POOL_INDEX, undefined, 'Remove the forced hearing-manager pool index.');
  assert.ok(
    !env.PW_HEARINGS_USER_IDENTIFIER || env.PW_HEARINGS_USER_IDENTIFIER === 'HEARING_MANAGER_CR84_ON',
    'The hearing pool check requires the numbered CR84 ON pool.'
  );
  const users = [];
  for (let slot = 1; slot <= 4; slot++) {
    const prefix = `HEARING_MANAGER_CR84_ON_${slot}`;
    assert.ok(env[`${prefix}_USERNAME`]?.trim() && env[`${prefix}_PASSWORD`], `Missing credentials for ${prefix}.`);
    users.push(env[`${prefix}_USERNAME`].trim().toLowerCase());
  }
  assert.equal(new Set(users).size, 4, 'The hearing pool check requires four distinct users.');
}

module.exports = { validateHearingPoolSettings };
