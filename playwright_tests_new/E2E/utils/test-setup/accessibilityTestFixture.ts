import { expect, test as baseTest } from '../../fixtures';
import { releaseAccessibilityTestDataSeed, seedAccessibilityTestData } from '../accessibility/accessibilityDeterministicData';

/**
 * The E2E test object for accessibility specs. Every test seeds faker from its own title before any hook or mock
 * runs, so mocked data (names, references, words) is the same in every run and the accessibility tree comparison
 * shows screen changes, not new random data. The browser clock is left alone: freezing it changes app behaviour
 * such as session timeouts. Other specs keep the shared fixtures and unseeded faker.
 */
export const test = baseTest.extend<{ deterministicAccessibilityData: void }>({
  deterministicAccessibilityData: [
    // Playwright fixture functions must use object destructuring here.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      seedAccessibilityTestData(testInfo.titlePath);
      try {
        await use();
      } finally {
        releaseAccessibilityTestDataSeed();
      }
    },
    { auto: true },
  ],
});

export { expect };
