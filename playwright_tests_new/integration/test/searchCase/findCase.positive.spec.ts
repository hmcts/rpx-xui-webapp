import { expect, test } from '../../../E2E/fixtures';
import {
  buildFindCaseCaseDetailsMock,
  buildFindCaseEmptySearchResultsMock,
  buildFindCaseJurisdictionsMock,
  buildFindCaseSearchResultsMock,
  buildFindCaseWorkBasketInputsMock,
  FIND_CASE_CASE_TYPE_LABEL,
  FIND_CASE_JURISDICTION_LABEL,
  getCaseReferenceFromFindCaseSearchPayload,
} from '../../mocks/findCase.mock';
import { applySearchCaseSessionCookies, createFindCaseSearchResultsRouteHandler, setupFindCaseMockRoutes } from '../../helpers';
import { TEST_CASE_REFERENCES } from '../../testData';

const existingCaseReference = TEST_CASE_REFERENCES.FIND_CASE_EXISTING;
const nonExistentCaseReference = TEST_CASE_REFERENCES.FIND_CASE_NON_EXISTENT;
const jurisdictionMock = buildFindCaseJurisdictionsMock();
const workBasketInputsMock = buildFindCaseWorkBasketInputsMock();

test.beforeEach(async ({ page }, testInfo) => {
  await applySearchCaseSessionCookies(page, testInfo);

  await setupFindCaseMockRoutes(page, {
    jurisdictions: jurisdictionMock,
    workBasketInputs: workBasketInputsMock,
    searchResultsHandler: createFindCaseSearchResultsRouteHandler({
      existingCaseReference,
      matchingResponse: buildFindCaseSearchResultsMock(existingCaseReference),
      noMatchResponse: buildFindCaseEmptySearchResultsMock(),
      getCaseReferenceFromPayload: getCaseReferenceFromFindCaseSearchPayload,
    }),
    caseDetailsHandler: async (route) => {
      const requestUrl = route.request().url();
      const caseReference = requestUrl.split('/').pop() ?? existingCaseReference;
      const body = JSON.stringify(buildFindCaseCaseDetailsMock(caseReference));
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    },
  });
});

test.describe('Find Case with lazy search session', { tag: ['@integration', '@integration-search-case'] }, () => {
  test('User can find an existing case from Find case filters', async ({ caseListPage, findCasePage, page }) => {
    await test.step('Open Find case from the case list', async () => {
      await caseListPage.navigateTo();
      await findCasePage.navigateToFindCase();
      await expect(page).toHaveURL(/\/cases\/case-search/);
    });

    await test.step('Verify both required filter hints are visible and associated with their selects', async () => {
      const filters = findCasePage.workBasketFilterPanel;
      const jurisdictionHint = 'You must select a jurisdiction';
      const caseTypeHint = 'You must select a case type';
      await expect(filters.getByText(jurisdictionHint, { exact: true })).toBeVisible();
      await expect(filters.getByText(caseTypeHint, { exact: true })).toBeVisible();
      await expect(findCasePage.jurisdictionSelect).toHaveAccessibleName('Jurisdiction');
      await expect(findCasePage.jurisdictionSelect).toHaveAccessibleDescription(jurisdictionHint);
      await expect(findCasePage.caseTypeSelect).toHaveAccessibleName('Case type');
      await expect(findCasePage.caseTypeSelect).toHaveAccessibleDescription(caseTypeHint);
    });

    await test.step('Apply filters with the existing case reference', async () => {
      await findCasePage.fillSearchCriteria(existingCaseReference, FIND_CASE_CASE_TYPE_LABEL, FIND_CASE_JURISDICTION_LABEL);
      await findCasePage.submitSearch();
    });

    await test.step('Verify result row contains the searched case reference', async () => {
      await findCasePage.searchResultsDataTable.waitFor({ state: 'visible' });
      await expect(findCasePage.searchResultsSummary).toContainText('Showing 1 to 1 of 1 results');
      await expect(findCasePage.firstRowOfSearchResultsTable).toBeVisible();
      const firstResultText = (await findCasePage.firstRowOfSearchResultsTable.first().textContent()) ?? '';
      expect(firstResultText.replaceAll(/\D/g, '')).toContain(existingCaseReference);
    });

    await test.step('Verify results remain on Find case page after filtering', async () => {
      await expect(page).toHaveURL(/\/cases\/case-search/);
    });
  });

  test('User sees no cases found message for non-existent 16-digit case reference', async ({ caseListPage, findCasePage }) => {
    await test.step('Open Find case from main menu and search for a non-existent reference', async () => {
      await caseListPage.navigateTo();
      await findCasePage.startFindCaseJourney(nonExistentCaseReference, FIND_CASE_CASE_TYPE_LABEL, FIND_CASE_JURISDICTION_LABEL);
    });

    await test.step('Verify empty results message is displayed', async () => {
      const resultsText = (await findCasePage.searchResultsContainer.textContent()) ?? '';
      expect(resultsText).toMatch(/No cases found|There are no cases that match your selection/i);
      await expect(findCasePage.searchResultsDataTable).toBeHidden();
    });
  });
});
