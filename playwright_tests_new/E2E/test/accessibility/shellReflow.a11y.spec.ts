import { expect, test } from '../../utils/test-setup/accessibilityTestFixture';
import { caseJourneyAccessibilityStates } from '../../utils/test-setup/accessibilityCaseJourneyStates';
import { hearingBookingAccessibilityStates } from '../../utils/test-setup/accessibilityHearingBookingStates';

const journeys = [
  caseJourneyAccessibilityStates.find((state) => state.title === 'configured create case fields'),
  hearingBookingAccessibilityStates.find((state) => state.title === 'work access location'),
];

test.describe('Web App shell reflow', { tag: ['@accessibility', '@a11y'] }, () => {
  for (const journey of journeys) {
    if (!journey) throw new Error('A shell reflow journey fixture is missing');

    for (const width of [320, 1440]) {
      test(`${journey.title} at ${width} CSS px`, async ({
        page,
        accessRequestPage,
        taskListPage,
        caseDetailsPage,
        createCasePage,
        caseFileViewPage,
        hearingsTabPage,
        bookingUiPage,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        const state = await journey.setup(
          {
            page,
            accessRequestPage,
            taskListPage,
            caseDetailsPage,
            createCasePage,
            caseFileViewPage,
            hearingsTabPage,
            bookingUiPage,
          },
          testInfo
        );
        await expect(page).toHaveURL(state.url);
        for (const marker of state.ready) await expect(marker).toBeVisible();

        const header = page.getByRole('banner');
        const footer = page.getByRole('contentinfo');
        await expect(header).toBeVisible();
        await expect(footer).toBeVisible();

        await page.evaluate(() => window.scrollTo(0, window.scrollY));

        const measure = (element: Element) => ({
          width: element.getBoundingClientRect().width,
          right: element.getBoundingClientRect().right,
          contentWidth: element.scrollWidth,
          minimumWidth: getComputedStyle(element).minWidth,
        });
        const sizes = {
          viewport: width,
          header: await header.evaluate(measure),
          footer: await footer.evaluate(measure),
          page: await page.evaluate(() => ({
            htmlWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            mainWidth: document.querySelector('main')?.scrollWidth ?? null,
          })),
        };
        await testInfo.attach('shell-widths.json', {
          body: JSON.stringify(sizes, null, 2),
          contentType: 'application/json',
        });

        for (const [name, region] of [
          ['header', sizes.header],
          ['footer', sizes.footer],
        ] as const) {
          expect.soft(region.width, `${name} box width`).toBeLessThanOrEqual(width);
          expect.soft(region.right, `${name} right edge`).toBeLessThanOrEqual(width);
          expect.soft(region.contentWidth, `${name} content width`).toBeLessThanOrEqual(width);
        }

        const skipLink = header.getByRole('link', { name: 'Skip to main content' });
        if (journey.feature === 'create case') {
          const primaryNavigation = header.getByRole('navigation', { name: 'Primary navigation', exact: true });
          await expect(primaryNavigation.getByRole('link', { name: 'Case list', exact: true })).toBeVisible();
        }
        await header.locator('#focusService-elementIdToFocus').focus();
        await page.keyboard.press('Tab');
        await expect(skipLink).toBeFocused();
        const main = page.getByRole('main');
        await expect(main).toHaveAttribute('id', 'content');
        const mainUrl = new URL(page.url());
        mainUrl.hash = 'content';
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(mainUrl.href);
        const mainWithFocus = main.and(page.locator(':focus-within'));
        // A non-focusable fragment target sets the starting point for the next Tab.
        if (!(await mainWithFocus.count())) await page.keyboard.press('Tab');
        await expect(mainWithFocus).toBeVisible();

        const cookiesLink = footer.getByRole('link', { name: /Cookies/i });
        await expect(cookiesLink).toBeVisible();
        await footer.getByRole('link', { name: /Terms and conditions/i }).focus();
        await page.keyboard.press('Tab');
        await expect(cookiesLink).toBeFocused();
        const popupPromise = page.waitForEvent('popup');
        await page.keyboard.press('Enter');
        const popup = await popupPromise;
        await expect(popup).toHaveURL(/\/cookies(?:$|[/?#])/);
        await popup.close();
      });
    }
  }
});
