const assert = require('node:assert/strict');
const { test } = require('node:test');
const { evaluateScenario, hasCompleteScans } = require('./accessibility-scan-gate.cjs');

const receipt = (screen, engines = ['axe', 'wave-like', 'screen-reader']) => ({
  screen,
  scanners: engines.map((engine) => ({ engine, status: 'issues-found' })),
  cases: Array.from({ length: 16 }, (_, i) => ({ criterion: `ATCE-${i + 1}`, status: 'failed' })),
});

const testCase = (annotations = []) => ({ title: 'screen', annotations, location: { file: 'screen.spec.ts' } });
const attempt = (screens, status = 'failed') => ({
  status,
  attachments: screens.map((value) => ({
    name: 'atce-screen-coverage.json',
    body: Buffer.from(JSON.stringify(value)),
  })),
});

test('completed scanners with product findings satisfy the gate', () => {
  const scenario = evaluateScenario(testCase(), attempt([receipt('Example')]));
  assert.deepEqual(scenario.blocked, []);
  assert.equal(scenario.screens[0].cases.length, 16);
  assert.ok(hasCompleteScans({ status: 'failed', errors: 0, scenarios: [scenario] }));
});

test('fails closed on an empty run, skipped test, malformed or incomplete evidence, and duplicate screen receipts', () => {
  assert.equal(hasCompleteScans({ status: 'passed', errors: 0, scenarios: [] }), false);
  assert.ok(evaluateScenario(testCase(), attempt([], 'skipped')).blocked.length);
  assert.ok(evaluateScenario(testCase(), attempt([{ ...receipt('Example'), cases: [] }])).blocked.length);
  assert.ok(evaluateScenario(testCase(), attempt([receipt('Example', ['axe'])])).blocked.length);
  const four = testCase([{ type: 'accessibility-expected-scans', description: '4' }]);
  assert.ok(evaluateScenario(four, attempt(Array.from({ length: 4 }, () => receipt('same')))).blocked.length);
  assert.ok(evaluateScenario(four, attempt([receipt('one')])).blocked.length);
  assert.ok(
    evaluateScenario(four, attempt([receipt('one'), receipt('two'), receipt('three'), receipt('four')])).blocked.length === 0
  );
});

test('supports an explicitly scoped WAVE-like diagnostic and detects a scanner error', () => {
  const wave = testCase([{ type: 'accessibility-scan-profile', description: 'wave-like' }]);
  assert.deepEqual(evaluateScenario(wave, attempt([receipt('Example', ['wave-like'])])).blocked, []);
  const missing = receipt('Example');
  missing.scanners[2].status = 'error';
  assert.ok(evaluateScenario(testCase(), attempt([missing], 'passed')).blocked.length);
});
