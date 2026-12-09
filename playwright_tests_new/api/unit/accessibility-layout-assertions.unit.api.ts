import { expect, test, type Page } from '@playwright/test';
import {
  expectFirstErrorSummaryLinkTargetsInvalidControl,
  expectNarrowViewportReflow,
  expectSkipLinkBypassesToMain,
} from '../../E2E/utils/accessibility/accessibilityAssertions';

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

  test('allows narrow read-only pages without controls', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.setContent('<main><h1>Service unavailable</h1><p>Try again later.</p></main>');

    await expectNarrowViewportReflow(page);
  });

  test('rejects a primary control clipped by the narrow viewport', async ({ page }) => {
    await page.setContent('<main><h1>Form</h1><button style="position:relative;left:-10px;width:100px">Continue</button></main>');

    await expect(expectNarrowViewportReflow(page)).rejects.toThrow(/controls should remain usable/i);
  });

  test('requires keyboard skip-link activation to move focus to main content', async ({ page }) => {
    await page.setContent(
      '<a class="govuk-skip-link" href="#main" onclick="event.preventDefault(); location.hash = \'main\'">Neidio i’r prif gynnwys</a><main id="main"><h1>Heading</h1></main><footer><a href="#footer">Footer</a></footer>'
    );

    await expect(expectSkipLinkBypassesToMain(page)).rejects.toThrow(/focus or the next Tab stop should be in main content/i);
  });

  test('accepts a keyboard skip link that moves focus into main content', async ({ page }) => {
    await page.setContent(
      '<a class="govuk-skip-link" href="#main">Neidio i’r prif gynnwys</a><header><a href="#header">Header</a></header><main id="main" tabindex="-1"><button>Continue</button></main>'
    );

    await expectSkipLinkBypassesToMain(page);
  });

  test('checks summary focus before reporting a missing error-summary link', async ({ page }) => {
    await page.setContent(
      '<title>Error: Create a case</title><div class="govuk-error-summary" tabindex="-1">There is a problem</div>'
    );

    await expect(
      expectFirstErrorSummaryLinkTargetsInvalidControl(page, undefined, { requireSummaryFocus: true, timeout: 250 })
    ).rejects.toThrow(/ATCE-3: invalid submission should focus the visible error summary/i);
  });
});
