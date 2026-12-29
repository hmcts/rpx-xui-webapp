import type { TestInfo } from '@playwright/test';

/** Record a soft assertion before navigating away from the screen it inspected. */
export async function recordAccessibilityCheck(
  testInfo: TestInfo,
  screen: string,
  criterion: string,
  check: string,
  assert: () => Promise<void> | void
): Promise<void> {
  const before = testInfo.errors.length;
  let outcome = 'blocked';
  try {
    await assert();
    outcome = testInfo.errors.length === before ? 'passed' : 'finding';
  } catch (error) {
    if (error instanceof Error && 'matcherResult' in error) {
      outcome = 'finding';
    }
    throw error;
  } finally {
    await testInfo.attach(`${criterion} ${screen} ${check}.json`, {
      contentType: 'application/json',
      body: JSON.stringify({ screen, criterion, check, outcome }),
    });
  }
}
