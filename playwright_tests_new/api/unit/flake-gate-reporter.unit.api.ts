import { expect, test } from '@playwright/test';
import { runGate } from './flake-gate-reporter.fixture';

test.describe('flake gate reporter', { tag: '@svc-internal' }, () => {
  test('stays report-only by default even when thresholds are exceeded', () => {
    const outcome = runGate({ PW_MAX_FLAKY_TESTS: '1' }, 5, 10);

    expect(outcome.output).toContain('mode=report-only');
    expect(outcome.exitCode).toBeUndefined();
    expect(outcome.result).toBeUndefined();
  });

  test('enforce mode fails the run when the flaky count exceeds the threshold', () => {
    const outcome = runGate({ PW_FLAKE_GATE: 'enforce', PW_MAX_FLAKY_TESTS: '1', PW_MAX_FLAKY_RATE: '1' }, 2, 10);

    expect(outcome.output).toContain('mode=enforce');
    expect(outcome.exitCode).toBe(1);
    expect(outcome.result).toEqual({ status: 'failed' });
  });

  test('enforce mode fails the run when the flaky rate exceeds the threshold', () => {
    const outcome = runGate({ PW_FLAKE_GATE: 'enforce', PW_MAX_FLAKY_TESTS: '100', PW_MAX_FLAKY_RATE: '0.2' }, 3, 10);

    expect(outcome.exitCode).toBe(1);
  });

  test('enforce mode passes when flakiness is within both thresholds', () => {
    const outcome = runGate({ PW_FLAKE_GATE: 'enforce', PW_MAX_FLAKY_TESTS: '5', PW_MAX_FLAKY_RATE: '0.5' }, 2, 10);

    expect(outcome.output).toContain('mode=enforce');
    expect(outcome.exitCode).toBeUndefined();
    expect(outcome.result).toBeUndefined();
  });

  test('fails even in report-only flake mode when a selected API test is skipped', () => {
    const outcome = runGate({}, 0, 1, { project: 'node-api' });

    expect(outcome.output).toContain('[api-skip-gate] Skipped: required scenario');
    expect(outcome.exitCode).toBe(1);
    expect(outcome.result).toEqual({ status: 'failed' });
  });

  test('clears the skip when a serial API test runs and passes on retry', () => {
    const outcome = runGate({}, 0, 1, { project: 'node-api', retryPasses: true });

    expect(outcome.output).not.toContain('[api-skip-gate]');
    expect(outcome.output).toContain('[flake-gate] attempts=2');
    expect(outcome.output).toContain('[flake-gate] passed-on-retry=1');
    expect(outcome.exitCode).toBeUndefined();
    expect(outcome.result).toBeUndefined();
  });

  test('preserves an interrupted API run even when a test did not start', () => {
    const outcome = runGate({}, 0, 1, { project: 'node-api' }, 'interrupted');

    expect(outcome.exitCode).toBeUndefined();
    expect(outcome.result).toBeUndefined();
  });

  test('leaves skip handling for other projects to their own policies', () => {
    const outcome = runGate({}, 0, 1, { project: 'chromium' });

    expect(outcome.output).not.toContain('[api-skip-gate]');
    expect(outcome.result).toBeUndefined();
  });
});
