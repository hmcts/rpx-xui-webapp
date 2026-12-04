import { expect, test, type Page } from '@playwright/test';
import { expectNarrowViewportReflow } from '../../E2E/utils/accessibility/accessibilityAssertions';

test.describe('accessibility interaction assertions', { tag: '@svc-internal' }, () => {
  test('checks narrow viewport usability and restores the original viewport', async () => {
    const viewportWidths: number[] = [];
    const page = {
      viewportSize: () => ({ width: 1280, height: 800 }),
      setViewportSize: async ({ width }: { width: number }) => viewportWidths.push(width),
      evaluate: async () => ({ hasHorizontalOverflow: false, mainContentRemainsUsable: true }),
    } as unknown as Page;

    await expectNarrowViewportReflow(page);

    expect(viewportWidths).toEqual([320, 1280]);
  });

  test('restores the original viewport when narrow layout overflows', async () => {
    const viewportWidths: number[] = [];
    const page = {
      viewportSize: () => ({ width: 1280, height: 800 }),
      setViewportSize: async ({ width }: { width: number }) => viewportWidths.push(width),
      evaluate: async () => ({ hasHorizontalOverflow: true, mainContentRemainsUsable: false }),
    } as unknown as Page;

    await expect(expectNarrowViewportReflow(page)).rejects.toThrow(/horizontal page overflow/i);
    expect(viewportWidths).toEqual([320, 1280]);
  });
});
