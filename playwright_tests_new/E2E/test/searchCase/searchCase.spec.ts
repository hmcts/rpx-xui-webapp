import { expect, test } from '../../fixtures';
import { resolveCaseReferenceFromGlobalSearch } from '../../../E2E/utils/case-reference.utils';
import { openHomeWithCapturedSession, PUBLIC_LAW_CASE_REFERENCE_OPTIONS } from './searchCase.setup';

// This reference has a valid CCD checksum and uses a timestamp prefix from 2255.
const MISSING_CASE_REFERENCE = '9000000000000001';

test.describe('FPL global search user - 16-digit case search', { tag: ['@e2e', '@e2e-search-case', '@nightly'] }, () => {
  test.beforeEach(async ({ page, identityLease }) => {
    const lease = await identityLease.acquire({ pool: 'FPL_GLOBAL_SEARCH' });
    await openHomeWithCapturedSession(page, lease.identity.userIdentifier);
  });

  test('Search by 16-digit case reference', async ({ caseDetailsPage, searchCasePage, page }) => {
    const caseNumber = await resolveCaseReferenceFromGlobalSearch(page, PUBLIC_LAW_CASE_REFERENCE_OPTIONS);

    await test.step('Search using 16-digit case reference', async () => {
      await searchCasePage.searchWith16DigitCaseId(caseNumber);
    });
    await expect(page).toHaveURL(/\/cases\/case-details\//);
    const caseNumberFromUrl = await caseDetailsPage.getCaseNumberFromUrl();
    expect.soft(caseNumberFromUrl).toContain(caseNumber);
    await expect(caseDetailsPage.caseActionsDropdown).toBeVisible();

    await test.step('Verify optional case details notifications and progress panel', async () => {
      // These elements are conditionally rendered based on case state and configuration
      // Notification banner appears when case has active flags
      if (await caseDetailsPage.caseNotificationBannerTitle.isVisible()) {
        await expect.soft(caseDetailsPage.caseNotificationBannerTitle).toContainText('Important');
      }
      if (await caseDetailsPage.caseNotificationBannerBody.isVisible()) {
        await expect.soft(caseDetailsPage.caseNotificationBannerBody).toContainText('active flags on this case');
      }
      // Progress panel displays when case has timeline tracking enabled
      if (await searchCasePage.caseProgressPanel.isVisible()) {
        await expect.soft(caseDetailsPage.caseProgressMessage).toContainText('Current progress of the case');
      }
    });
  });

  test('Search non-existent 16-digit case reference shows no results', async ({ caseListPage, searchCasePage, page }) => {
    await test.step('Submit a non-existent 16-digit case reference', async () => {
      const lookupStatus = await searchCasePage.searchWith16DigitCaseId(MISSING_CASE_REFERENCE);
      expect(lookupStatus).toBe(404);
    });

    await test.step('Search results not found content is shown', async () => {
      if (await searchCasePage.noResultsContainer.isVisible()) {
        await expect(page).toHaveURL(/\/search\/noresults(?:[/?#]|$)/);
        await expect(searchCasePage.noResultsHeading).toBeVisible();
        await expect(searchCasePage.backLink).toBeVisible();
      } else {
        await expect(page).toHaveURL(/\/cases(?:[/?#]|$)/);
        await expect(caseListPage.caseSearchResultsMessage).toContainText(/No cases found/i);
      }
    });
  });
});
