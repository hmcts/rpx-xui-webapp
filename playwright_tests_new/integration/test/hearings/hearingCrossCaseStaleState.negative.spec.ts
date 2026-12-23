import { expect, test } from '../../../E2E/fixtures';
import {
  applyHearingManagerSessionCookies,
  caseDetailsUrl,
  gotoCaseDetailsWithRetry,
  HEARING_MANAGER_CR84_ON_USER,
  hearingManagerRoles,
  openHearingsTab,
  setupHearingsMockRoutes,
} from '../../helpers';
import {
  HEARINGS_LISTED_HEARING_ID,
  HEARINGS_CASE_REFERENCE,
  LISTED_HEARING_SCENARIO,
  buildHearingsCaseDetailsMock,
  buildHearingsListMock,
  buildServiceHearingValuesMock,
  type HearingsCaseConfig,
} from '../../mocks/hearings.mock';

const caseB: HearingsCaseConfig = { caseReference: '9988776655443322' };
const caseBHearing = { ...LISTED_HEARING_SCENARIO, hearingId: '1705614528200' };
const systemError = 'There was a system error and your request could not be processed. Please try again.';

test.describe(
  `Hearings cross-case failure state as ${HEARING_MANAGER_CR84_ON_USER}`,
  { tag: ['@integration', '@integration-hearings'] },
  () => {
    for (const hasCaseBHearings of [false, true]) {
      test(`shows Case B's ${hasCaseBHearings ? 'hearing rows' : 'empty list'} when SHV fails without displaying Case A rows (EXUI-5434, EXUI-5542)`, async ({
        page,
        caseDetailsPage,
        hearingsTabPage,
        searchCasePage,
      }) => {
        await openHearingsTab(page, caseDetailsPage, {
          userIdentifier: HEARING_MANAGER_CR84_ON_USER,
          routeConfig: { userRoles: hearingManagerRoles, hearings: [LISTED_HEARING_SCENARIO] },
        });
        await hearingsTabPage.waitForReady(HEARINGS_LISTED_HEARING_ID);

        const caseBReference = caseB.caseReference!;
        await page.route(`**/data/internal/cases/${caseBReference}*`, async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(buildHearingsCaseDetailsMock(caseB)),
          });
        });
        await page.route('**/api/hearings/getHearings*', async (route) => {
          if (new URL(route.request().url()).searchParams.get('caseId') !== caseBReference) {
            await route.fallback();
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(buildHearingsListMock(hasCaseBHearings ? [caseBHearing] : [], caseB)),
          });
        });
        await page.route('**/api/hearings/loadServiceHearingValues*', async (route) => {
          if ((route.request().postDataJSON() as { caseReference?: string })?.caseReference !== caseBReference) {
            await route.fallback();
            return;
          }
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Case B unavailable' }),
          });
        });

        const failedCaseBValues = page.waitForResponse(
          (response) =>
            response.url().includes('/api/hearings/loadServiceHearingValues') &&
            (response.request().postDataJSON() as { caseReference?: string })?.caseReference === caseBReference
        );
        await searchCasePage.caseIdTextBox.fill(caseBReference);
        await searchCasePage.searchCaseFindButton.click();
        await expect(page).toHaveURL(new RegExp(`/cases/case-details/(?:CIVIL/CIVIL/)?${caseBReference}(?:[/?#]|$)`));
        await page
          .getByRole('tab', { name: /hearings/i })
          .first()
          .click();

        expect((await failedCaseBValues).status()).toBe(500);
        await hearingsTabPage.waitForReady(hasCaseBHearings ? caseBHearing.hearingId : undefined);
        await expect(hearingsTabPage.reloadButton).toBeHidden();
        await expect(page.getByText(systemError, { exact: true })).toBeHidden();
        await expect(hearingsTabPage.viewDetailsButton(HEARINGS_LISTED_HEARING_ID)).toBeHidden();
        await expect(hearingsTabPage.viewDetailsButtons).toHaveCount(hasCaseBHearings ? 1 : 0);
        if (hasCaseBHearings) {
          await expect(hearingsTabPage.hearingIdCell(caseBHearing.hearingId)).toBeVisible();
        } else {
          await expect(hearingsTabPage.emptyState).toBeVisible();
        }
        const hearingsUrl = page.url();

        // Retrying SHV on request entry must use Case B, show an inline error and preserve its list.
        const failedRetry = page.waitForResponse(
          (response) =>
            response.url().includes('/api/hearings/loadServiceHearingValues') &&
            (response.request().postDataJSON() as { caseReference?: string })?.caseReference === caseBReference
        );
        await hearingsTabPage.openRequestHearing();
        expect((await failedRetry).status()).toBe(500);
        await expect(hearingsTabPage.container.getByRole('alert')).toHaveText(systemError);
        await expect(page).toHaveURL(hearingsUrl);
        await expect(page.getByRole('heading', { name: /hearing requirements/i })).toBeHidden();
        await expect(hearingsTabPage.viewDetailsButton(HEARINGS_LISTED_HEARING_ID)).toBeHidden();
        await expect(hearingsTabPage.viewDetailsButtons).toHaveCount(hasCaseBHearings ? 1 : 0);
        await hearingsTabPage.waitForReady(hasCaseBHearings ? caseBHearing.hearingId : undefined);

        // A later successful retry must clear the error and open the request journey for Case B.
        await page.route('**/api/hearings/loadServiceHearingValues*', async (route) => {
          if ((route.request().postDataJSON() as { caseReference?: string })?.caseReference !== caseBReference) {
            await route.fallback();
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(buildServiceHearingValuesMock(caseB, caseBHearing)),
          });
        });
        const successfulRetry = page.waitForResponse(
          (response) =>
            response.url().includes('/api/hearings/loadServiceHearingValues') &&
            (response.request().postDataJSON() as { caseReference?: string })?.caseReference === caseBReference
        );
        await hearingsTabPage.openRequestHearing();
        expect((await successfulRetry).status()).toBe(200);
        await expect(page.getByRole('heading', { name: /hearing requirements/i })).toBeVisible();
        await expect(page.getByText(systemError, { exact: true })).toBeHidden();
      });
    }

    test('rejects direct entry when Case B route receives Case A details (EXUI-5434)', async ({ page }) => {
      await applyHearingManagerSessionCookies(page, HEARING_MANAGER_CR84_ON_USER);
      await setupHearingsMockRoutes(page, {
        userRoles: hearingManagerRoles,
        hearings: [LISTED_HEARING_SCENARIO],
      });
      const caseBReference = caseB.caseReference!;
      await page.route(`**/data/internal/cases/${caseBReference}*`, async (route) => {
        await route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: JSON.stringify({
            ...buildHearingsCaseDetailsMock(),
            message: 'Case details did not match the requested case',
          }),
        });
      });

      const mismatchedCaseDetailsResponse = page.waitForResponse(
        (response) =>
          response.url().includes(`/data/internal/cases/${caseBReference}`) &&
          response.status() === 404 &&
          response.request().method() === 'GET'
      );
      await gotoCaseDetailsWithRetry(page, caseDetailsUrl('CIVIL', 'CIVIL', caseBReference));
      const mismatchedCaseDetailsBody = await (await mismatchedCaseDetailsResponse).json();
      expect(mismatchedCaseDetailsBody.case_id).toBe(HEARINGS_CASE_REFERENCE);
      await expect(page).toHaveURL(/\/cases(?:[/?#]|$)/);
      await expect(page.getByRole('heading', { level: 1, name: 'Case list' })).toBeVisible();
      await expect(page.locator('ccd-case-header')).toHaveCount(0);
      await expect(page.getByRole('tab', { name: /hearings/i })).toHaveCount(0);
      await expect(page.locator('[id^="link-view-details-"]')).toHaveCount(0);
    });
  }
);
