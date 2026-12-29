import type { TestInfo } from '@playwright/test';
import { type AttemptTelemetry, finishAttempt, notePhase, startAttempt } from './attemptTelemetry';
import { currentPhase } from './phase';

/**
 * Auto fixture shared by the E2E and API `test` objects. It starts the per-attempt trace (id, span, current-attempt
 * holder) before any other fixture runs and writes the attempt's event shard when the test ends. Tests may request
 * `analyticsAttempt` to read `traceId`; it is `undefined` only if setup failed, which never fails a test.
 */
export const analyticsFixtures = {
  analyticsAttempt: [
    // Playwright fixture functions must use object destructuring here.
    // eslint-disable-next-line no-empty-pattern
    async ({}: object, use: (attempt: AttemptTelemetry | undefined) => Promise<void>, testInfo: TestInfo) => {
      const attempt = startAttempt(testInfo);
      await use(attempt);
      notePhase(testInfo, 'teardown');
      await finishAttempt(testInfo, attempt, { phaseAtFailure: currentPhase(testInfo) });
    },
    { auto: true },
  ] as [
    (args: object, use: (attempt: AttemptTelemetry | undefined) => Promise<void>, testInfo: TestInfo) => Promise<void>,
    { auto: true },
  ],
};
