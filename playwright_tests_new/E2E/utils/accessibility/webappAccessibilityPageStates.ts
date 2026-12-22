import { recordAccessibilityCheck } from './accessibilityCheckEvidence';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { CustomFixtures } from '../../fixtures';
import {
  ACCESS_REQUEST_REVIEW_PATH,
  CHALLENGED_ACCESS_PATH,
  SPECIFIC_ACCESS_PATH,
  buildBookingUiBootstrapUser,
  caseDetailsUrl,
  continueHearingsFlow,
  createGlobalSearchResultsRouteHandler,
  gotoCaseDetailsWithRetry,
  hearingManagerRoles,
  openEventBehaviourJourney,
  setupFastCaseRetrievalConfigRoute,
  setupAllWorkCasesRoutes,
  setupBookingUiMockRoutes,
  setupCaseFileViewMockRoutes,
  setupCaseListMocks,
  setupCaseShareMockRoutes,
  setupChallengedAccessMockRoutes,
  setupHearingsMockRoutes,
  setupManageTasksBaseRoutes,
  setupMyAccessRoutes,
  setupMyCasesRoutes,
  setupReviewSpecificAccessMockRoutes,
  setupRestrictedAccessMocks,
  setupRolesAndAccessMockRoutes,
  setupSpecificAccessRequestMockRoutes,
  setupTaskListMockRoutes,
  setupGlobalSearchMockRoutes,
  submitGlobalSearchFromMenu,
  submitHeaderQuickSearch,
} from '../../../integration/helpers';
import { buildExistingBookingsMock, singleLocationMock } from '../../../integration/mocks/bookingUI.mock';
import { buildCaseListMock } from '../../../integration/mocks/caseList.mock';
import {
  buildGlobalSearchCaseDetailsMock,
  buildGlobalSearchJurisdictionsMock,
  buildGlobalSearchMenuResultsMock,
  buildGlobalSearchNoResultsMock as buildGlobalSearchMenuNoResultsMock,
  buildGlobalSearchServicesMock as buildGlobalSearchMenuServicesMock,
  GLOBAL_SEARCH_CASE_REFERENCE,
  GLOBAL_SEARCH_NON_EXISTENT_CASE_REFERENCE,
} from '../../../integration/mocks/globalSearch.mock';
import { LISTED_HEARING_SCENARIO } from '../../../integration/mocks/hearings.mock';
import { pagedAllWorkCases } from '../../../integration/mocks/manageTasksAllWork.mock';
import { buildMyAccessCases } from '../../../integration/mocks/myAccess.mock';
import { buildMyCaseMock } from '../../../integration/mocks/myCases.mock';
import {
  buildGlobalSearchNoResultsMock,
  buildGlobalSearchResultsMock,
  buildGlobalSearchServicesMock,
  buildSearchCaseJurisdictionsMock,
  VALID_SEARCH_CASE_REFERENCE,
} from '../../../integration/mocks/search.mock';
import { TEST_USERS } from '../../../integration/testData';
import { buildRichTextAccessibilityTrigger, RICH_TEXT_READ_VALUE } from '../../../integration/mocks/richTextAccessibility.mock';
import { buildMyTaskListMock } from '../../../integration/mocks/taskList.mock';
import { errorFlowChecks, routeChangeChecks, type AccessibilityBehaviourCheck } from './accessibilityAssertions';
import { divorcePocCaseData } from '../../../integration/mocks/createCase.mock';
import { buildHearingsUserDetailsMock } from '../../../integration/mocks/hearings.mock';
import { setupCaseworkerJurisdictionsRoute } from '../../../integration/helpers/caseworkerJurisdictionMockRoutes.helper';
import { setupCcdProfileMockRoute } from '../../../integration/helpers/ccdProfileMockRoute.helper';
import type { CreateCasePage } from '../../page-objects/pages/exui/createCase.po';
import type { AccessibilityEngine } from './accessibilityAudit';
import { KNOWN_FINDING_REVIEW_BY } from './accessibilityKnownFindings';
import { setupAccessibilityMockSession } from './accessibilityMockSession';
import type { KnownAxeViolation } from './axeKnownViolations';

export type AccessibilityFixtures = CustomFixtures & {
  page: Page;
};

export type AccessibilityPageState = {
  title: string;
  feature: string;
  engines?: AccessibilityEngine[];
  axeKnownViolations?: KnownAxeViolation[];
  setup: (fixtures: AccessibilityFixtures, testInfo: TestInfo) => Promise<void>;
  /** Behavioural checks that run after the engines have scanned the reached state. */
  checks?: (fixtures: AccessibilityFixtures) => AccessibilityBehaviourCheck[];
};

const knownFormLabelViolation: KnownAxeViolation = {
  id: 'label',
  description: 'Ensure every form element has a label',
  maxNodes: 1,
  reason: 'Existing unlabelled form control in the product; tolerated so new label regressions stay visible.',
  reviewBy: KNOWN_FINDING_REVIEW_BY,
};

const allWorkKnownViolations: KnownAxeViolation[] = [
  knownFormLabelViolation,
  {
    id: 'select-name',
    description: 'Ensure select element has an accessible name',
    maxNodes: 1,
    reason: 'Existing unnamed All work filter select in the product.',
    reviewBy: KNOWN_FINDING_REVIEW_BY,
  },
];

const staticAndErrorPages = [
  { path: '/accessibility', title: 'accessibility statement' },
  { path: '/sitemap', title: 'site map' },
  { path: '/cookies', title: 'cookies' },
  { path: '/privacy-policy', title: 'privacy policy' },
  { path: '/get-help', title: 'get help' },
  { path: '/terms-and-conditions', title: 'terms and conditions' },
  { path: '/legacy-terms-and-conditions', title: 'legacy terms and conditions' },
  { path: '/accept-terms-and-conditions', title: 'accept terms and conditions' },
  { path: '/service-down', title: 'service down' },
  { path: '/booking-service-down', title: 'booking service down' },
  { path: '/booking-system-error', title: 'booking system error' },
  { path: '/not-authorised', title: 'not authorised' },
  { path: '/expired-login-link', title: 'expired login link' },
  { path: '/idle-sign-out', title: 'idle sign out' },
  { path: '/session-error', title: 'session error' },
];

const mainContent = (page: Page) => page.locator('main').first();
const staffUser = {
  userId: 'a11y-staff-admin',
  roles: ['caseworker', 'pui-case-manager', 'caseworker-ia-caseofficer', 'task-supervisor', 'case-allocator'],
  roleCategory: 'LEGAL_OPERATIONS',
  roleAssignmentInfo: [
    {
      jurisdiction: 'IA',
      roleName: 'task-supervisor',
      roleType: 'ORGANISATION',
      substantive: true,
    },
  ],
};
const solicitorUser = {
  userId: 'a11y-solicitor',
  roles: ['caseworker', 'caseworker-ia', 'caseworker-ia-caseofficer', 'caseworker-publiclaw', 'pui-case-manager'],
  roleCategory: 'PROFESSIONAL',
  roleAssignmentInfo: [
    {
      jurisdiction: 'IA',
      roleName: 'caseworker-ia',
      roleType: 'ORGANISATION',
      substantive: true,
    },
  ],
};
const globalSearchUser = {
  userId: 'a11y-global-search',

  roles: ['caseworker', 'caseworker-publiclaw', 'caseworker-ia-caseofficer', 'hmcts-legal-operations'],
  roleCategory: 'LEGAL_OPERATIONS',
  roleAssignmentInfo: [
    {
      jurisdiction: 'PUBLICLAW',
      roleName: 'caseworker-publiclaw',
      roleType: 'ORGANISATION',
      substantive: true,
    },
  ],
};
const hearingUser = {
  userId: 'a11y-hearing-manager',
  roles: hearingManagerRoles,
  roleCategory: 'LEGAL_OPERATIONS',
  roleAssignmentInfo: [
    {
      jurisdiction: 'PRIVATELAW',
      roleName: 'hearing-manager',
      roleType: 'ORGANISATION',
      substantive: true,
    },
  ],
};
const globalSearchMenuResultsHandler = createGlobalSearchResultsRouteHandler({
  matchingCaseReference: GLOBAL_SEARCH_CASE_REFERENCE,
  successResponse: buildGlobalSearchMenuResultsMock(),
  noResultsResponse: buildGlobalSearchMenuNoResultsMock(),
});
const restrictedAccessSearchResultsHandler = createGlobalSearchResultsRouteHandler({
  matchingCaseReference: VALID_SEARCH_CASE_REFERENCE,
  successResponse: buildGlobalSearchResultsMock(VALID_SEARCH_CASE_REFERENCE),
  noResultsResponse: buildGlobalSearchNoResultsMock(),
});

/**
 * A visible main region alone can be a spinner, skeleton or wrong route. The intended route and a rendered
 * heading inside main show the page state is usable before it is scanned.
 */
async function expectMainContent(page: Page, url: RegExp): Promise<void> {
  await expect(page).toHaveURL(url);
  await expect(mainContent(page)).toBeVisible();
  await expect(mainContent(page).getByRole('heading').first()).toBeVisible();
}

const escapeRegExp = (value: string): string => value.replaceAll(/[.*+?^$()|[\]\\{}]/g, String.raw`\$&`);
const routeUrl = (path: string): RegExp => new RegExp(escapeRegExp(path) + String.raw`(?:[?#].*)?$`);

async function setupStaffAccessibilitySession(page: Page): Promise<void> {
  await setupAccessibilityMockSession(page, { userDetails: staffUser });
}

async function setupSolicitorAccessibilitySession(page: Page): Promise<void> {
  await setupAccessibilityMockSession(page, { userDetails: solicitorUser });
}

async function setupHearingAccessibilitySession(page: Page): Promise<void> {
  await setupAccessibilityMockSession(page, { userDetails: hearingUser });
}

async function setupCreateCaseAccessibilityState(page: Page, createCasePage: CreateCasePage): Promise<void> {
  const userDetails = buildHearingsUserDetailsMock(['caseworker-divorce', 'caseworker-divorce-solicitor']);
  userDetails.userInfo.id = 'a11y-create-case-user';
  userDetails.userInfo.uid = 'a11y-create-case-user';
  userDetails.userInfo.email = 'a11y-create-case-user@example.test';
  await setupAccessibilityMockSession(page, {
    userDetails: {
      userId: userDetails.userInfo.id,
      email: userDetails.userInfo.email,
      roleCategory: 'PROFESSIONAL',
      roles: userDetails.userInfo.roles,
      roleAssignmentInfo: userDetails.roleAssignmentInfo,
    },
  });
  await page.addInitScript((userInfo) => {
    window.sessionStorage.setItem('userDetails', JSON.stringify(userInfo));
  }, userDetails.userInfo);
  await page.route('**/api/user/details*', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(userDetails) });
  });
  await setupCaseworkerJurisdictionsRoute(page, ['DIVORCE']);
  await setupCcdProfileMockRoute(page, userDetails.userInfo);
  await page.route('**/data/internal/case-types/xuiTestJurisdiction/event-triggers/createCase*', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(divorcePocCaseData()) });
  });
  await page.route('**/data/case-types/xuiTestJurisdiction/validate*', async (route) => {
    const data = (route.request().postDataJSON() as { data?: unknown } | undefined)?.data ?? {};
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data, _links: { self: { href: route.request().url() } } }),
    });
  });
  await page.goto('/cases/case-create/DIVORCE/xuiTestJurisdiction/createCase/');
  await createCasePage.waitForCreateCaseFormReady('accessibility create-case state');
}

export const accessibilityPageStates: AccessibilityPageState[] = [
  {
    title: 'create case form with required and optional controls',
    feature: 'create case',
    setup: async ({ page, createCasePage }) => {
      await setupCreateCaseAccessibilityState(page, createCasePage);
      await expect(createCasePage.person1TitleInput).toBeVisible();
      await expect(createCasePage.continueButton).toBeVisible();
    },
  },
  {
    title: 'create case form with required-field validation errors',
    feature: 'create case',
    setup: async ({ page, createCasePage }) => {
      await setupCreateCaseAccessibilityState(page, createCasePage);
      await createCasePage.genderRadioButtons.filter({ hasText: 'Female' }).first().click();
      await createCasePage.clickContinueAndWaitForNext('after PoC personal details');
      await createCasePage.continueButton.click();
      await expect(createCasePage.validationErrorMessage).toHaveText(['Text Field 0 is required']);
    },
    checks: ({ page }) => [
      {
        name: 'create-case error is conveyed by text and field ARIA state, not colour alone',
        run: async () => {
          const error = page.locator('.validation-error').filter({ hasText: 'Text Field 0 is required' }).first();
          await expect(error).toBeVisible();
          const target = page.locator('#TextField0');
          await expect(target).toHaveAttribute('aria-invalid', 'true');
          const describedBy = (await target.getAttribute('aria-describedby')) ?? '';
          const describedText = await Promise.all(
            describedBy
              .split(/\s+/)
              .filter(Boolean)
              .map(async (id) => page.locator(`#${id}`).textContent())
          );
          expect(describedText.join(' ')).toContain('Text Field 0 is required');
        },
      },
    ],
  },
  {
    title: 'task list with mocked assigned work',
    feature: 'work allocation',
    setup: async ({ page, taskListPage }) => {
      await setupManageTasksBaseRoutes(page, { taskListResponse: buildMyTaskListMock('a11y-staff-admin', 3) });
      await taskListPage.goto();
      await expect(taskListPage.taskListTable).toBeVisible();
    },
  },
  {
    title: 'all work tasks with mocked filters and table',
    feature: 'work allocation',
    axeKnownViolations: allWorkKnownViolations,
    setup: async ({ page, taskListPage }) => {
      await setupManageTasksBaseRoutes(page, { taskListResponse: buildMyTaskListMock('a11y-staff-admin', 5) });
      await taskListPage.gotoAllWorkTasks();
      await expect(taskListPage.taskListTable).toBeVisible();
    },
  },
  {
    title: 'all work cases with mocked results',
    feature: 'work allocation',
    setup: async ({ page, taskListPage }) => {
      await setupAllWorkCasesRoutes(page, {
        cases: pagedAllWorkCases.slice(0, 4),
        total_records: 4,
        unique_cases: 4,
      });
      await taskListPage.gotoAllWorkCases();
      await expectMainContent(page, routeUrl('/work/all-work/cases'));
    },
  },
  {
    title: 'my cases with mocked results',
    feature: 'work allocation',
    setup: async ({ page, taskListPage }) => {
      await setupMyCasesRoutes(page, [
        buildMyCaseMock({ id: 'a11y-my-case-1', case_id: '1800000000001001', case_name: 'A11y my case 1' }),
        buildMyCaseMock({ id: 'a11y-my-case-2', case_id: '1800000000001002', case_name: 'A11y my case 2' }),
      ]);
      await taskListPage.gotoMyCases();
      await expectMainContent(page, routeUrl('/work/my-work/my-cases'));
    },
  },
  {
    title: 'my access with mocked results',
    feature: 'work allocation',
    setup: async ({ page, taskListPage }) => {
      await setupMyAccessRoutes(
        page,
        buildMyAccessCases(2, (index) => ({
          id: `a11y-my-access-${index + 1}`,
          case_id: `180000000000200${index + 1}`,
          case_name: `A11y access case ${index + 1}`,
        }))
      );
      await taskListPage.gotoMyAccess();
      await expectMainContent(page, routeUrl('/work/my-work/my-access'));
    },
  },
  {
    title: 'case list with mocked search results',
    feature: 'case list',
    setup: async ({ page, caseListPage }) => {
      await setupSolicitorAccessibilitySession(page);
      await setupCaseListMocks(page, { searchResponse: buildCaseListMock(5) });
      await caseListPage.navigateTo();
      await expect(caseListPage.container).toBeVisible();
    },
    // The case search route uses the same case list mocks, so the menu link can be followed without a live backend.
    checks: ({ page, findCasePage }) =>
      routeChangeChecks(page, {
        // "Find case" sits in the menu or in the right-hand search group, depending on the user's roles and flags.
        navigate: () => findCasePage.findCaseLinkOnMenu.or(findCasePage.findCaseLinkOnTopRight).first().click(),
        ready: async () => {
          await expect(page).toHaveURL(routeUrl('/cases/case-search'));
          // The filter layout is shared with the case list; the search filters wrapper exists only on case search.
          await expect(findCasePage.workBasketFilterPanel).toBeVisible();
        },
      }),
  },
  {
    title: 'case list empty state',
    feature: 'case list',
    setup: async ({ page, caseListPage }) => {
      await setupSolicitorAccessibilitySession(page);
      await setupCaseListMocks(page, {
        searchResponse: {
          columns: [],
          results: [],
          total: 0,
        },
      });
      await caseListPage.navigateTo();
      await expect(caseListPage.caseSearchResultsMessage).toContainText('No cases found');
    },
  },
  {
    title: 'case search filter shell',
    feature: 'case search',
    axeKnownViolations: [
      {
        id: 'aria-valid-attr-value',
        description: 'Ensure all ARIA attributes have valid values',
        maxNodes: 1,
        reason: 'Existing invalid ARIA attribute value in the case search filter in the product.',
        reviewBy: KNOWN_FINDING_REVIEW_BY,
      },
    ],
    setup: async ({ page, caseListPage }) => {
      await setupSolicitorAccessibilitySession(page);
      await setupCaseListMocks(page, { searchResponse: buildCaseListMock(3) });
      await page.goto('/cases/case-search');
      await expect(caseListPage.filtersContainer).toBeVisible();
    },
  },
  {
    title: 'global search results from mocked menu search',
    feature: 'global search',
    setup: async ({ page, globalSearchPage }, testInfo) => {
      testInfo.annotations.push({ type: 'session-user', description: globalSearchUser.userId });
      await setupAccessibilityMockSession(page, { userDetails: globalSearchUser });
      await setupGlobalSearchMockRoutes(page, {
        jurisdictions: buildGlobalSearchJurisdictionsMock(),
        services: buildGlobalSearchMenuServicesMock(),
        searchResultsHandler: globalSearchMenuResultsHandler,
        caseDetailsHandler: async (route) => {
          const requestUrl = route.request().url();
          const caseReference = requestUrl.split('/').pop() ?? GLOBAL_SEARCH_CASE_REFERENCE;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(buildGlobalSearchCaseDetailsMock(caseReference)),
          });
        },
      });
      await submitGlobalSearchFromMenu(GLOBAL_SEARCH_CASE_REFERENCE, globalSearchPage, page);
      await expect(globalSearchPage.searchResultsHeader).toHaveText('Search results');
      await expect(globalSearchPage.searchResultsTable).toBeVisible();
    },
  },
  {
    title: 'global search no-results state',
    feature: 'global search',
    setup: async ({ page, globalSearchPage }, testInfo) => {
      testInfo.annotations.push({ type: 'session-user', description: globalSearchUser.userId });
      await setupAccessibilityMockSession(page, { userDetails: globalSearchUser });
      await setupGlobalSearchMockRoutes(page, {
        jurisdictions: buildGlobalSearchJurisdictionsMock(),
        services: buildGlobalSearchMenuServicesMock(),
        searchResultsHandler: globalSearchMenuResultsHandler,
      });
      await submitGlobalSearchFromMenu(GLOBAL_SEARCH_NON_EXISTENT_CASE_REFERENCE, globalSearchPage, page);
      await expect(page).toHaveURL(/\/search\/noresults/);
      await expect(page.getByRole('heading', { level: 1, name: 'No results found' })).toBeVisible();
    },
  },
  {
    title: 'restricted case access users table',
    feature: 'restricted access',
    setup: async ({ page, caseDetailsPage, searchCasePage }) => {
      await setupAccessibilityMockSession(page, {
        userDetails: {
          userId: TEST_USERS.FPL_GLOBAL_SEARCH,
          roles: ['caseworker', 'caseworker-publiclaw'],
          roleCategory: 'LEGAL_OPERATIONS',
        },
      });
      await setupFastCaseRetrievalConfigRoute(page);
      await setupGlobalSearchMockRoutes(page, {
        jurisdictions: buildSearchCaseJurisdictionsMock(),
        services: buildGlobalSearchServicesMock(),
        searchResultsHandler: restrictedAccessSearchResultsHandler,
      });
      await page.route('**/data/internal/cases/**', async (route) => {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Restricted case access' }),
        });
      });
      await setupRestrictedAccessMocks(page);
      await submitHeaderQuickSearch(VALID_SEARCH_CASE_REFERENCE, searchCasePage);
      await expect(page).toHaveURL(new RegExp(`/cases/restricted-case-access/${VALID_SEARCH_CASE_REFERENCE}`));
      await expect(caseDetailsPage.restrictedAccessContainer).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Users with access' })).toBeVisible();
    },
  },
  {
    title: 'case share validation state',
    feature: 'case sharing',
    checks: ({ page }) => errorFlowChecks(page, { submit: page.locator('#share-case-nav button').first() }),
    setup: async ({ page }) => {
      await setupStaffAccessibilitySession(page);
      await setupCaseShareMockRoutes(page);
      await page.goto('/cases/case-share?init=true');
      await page.locator('#share-case-nav button').first().click();
      await expect(page.locator('.govuk-error-summary')).toBeVisible();
    },
  },
  {
    title: 'specific access request validation state',
    feature: 'access requests',
    axeKnownViolations: [knownFormLabelViolation],
    checks: ({ page, accessRequestPage }) =>
      errorFlowChecks(page, {
        submit: accessRequestPage.submitButton,
        correct: () => accessRequestPage.specificAccessReasonInput.fill('Urgent linked hearing preparation required.'),
      }),
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupSpecificAccessRequestMockRoutes(page);
      await accessRequestPage.gotoSpecificAccessRequest(SPECIFIC_ACCESS_PATH);
      await accessRequestPage.submitButton.click();
      await expect(accessRequestPage.errorMessage('Enter a reason')).toBeVisible();
    },
  },
  {
    title: 'specific access request submission failure state',
    feature: 'access requests',
    axeKnownViolations: [knownFormLabelViolation],
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupSpecificAccessRequestMockRoutes(page, {
        specificAccessStatus: 500,
        specificAccessBody: { message: 'specific access request failed' },
      });
      await accessRequestPage.gotoSpecificAccessRequest(SPECIFIC_ACCESS_PATH);
      await accessRequestPage.specificAccessReasonInput.fill('Urgent linked hearing preparation required.');
      await accessRequestPage.submitButton.click();
      await expect(accessRequestPage.specificAccessContainer).toBeVisible();
    },
  },
  {
    title: 'challenged access request validation state',
    feature: 'access requests',
    checks: ({ page, accessRequestPage }) => errorFlowChecks(page, { submit: accessRequestPage.submitButton }),
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupChallengedAccessMockRoutes(page);
      await accessRequestPage.gotoChallengedAccessRequest(CHALLENGED_ACCESS_PATH);
      await accessRequestPage.submitButton.click();
      await expect(accessRequestPage.errorMessage('Select a reason')).toBeVisible();
    },
  },
  {
    title: 'challenged access linked-case validation state',
    feature: 'access requests',
    checks: ({ page, accessRequestPage }) => errorFlowChecks(page, { submit: accessRequestPage.submitButton }),
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupChallengedAccessMockRoutes(page);
      await accessRequestPage.gotoChallengedAccessRequest(CHALLENGED_ACCESS_PATH);
      await accessRequestPage.linkedCaseReasonRadio.check();
      await accessRequestPage.submitButton.click();
      await expect(accessRequestPage.errorMessage('Enter a case reference')).toBeVisible();
    },
  },
  {
    title: 'review specific access validation state',
    feature: 'access requests',
    axeKnownViolations: [knownFormLabelViolation],
    checks: ({ page, accessRequestPage }) => errorFlowChecks(page, { submit: accessRequestPage.continueButton }),
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupReviewSpecificAccessMockRoutes(page);
      await accessRequestPage.gotoReviewSpecificRequest(ACCESS_REQUEST_REVIEW_PATH);
      await accessRequestPage.continueButton.click();
      await expect(accessRequestPage.errorMessage('Please select an option')).toBeVisible();
    },
  },
  {
    title: 'review specific access service-down state',
    feature: 'access requests',
    setup: async ({ page, accessRequestPage }) => {
      await setupStaffAccessibilitySession(page);
      await setupReviewSpecificAccessMockRoutes(page, { taskStatus: 500, taskBody: { message: 'task load failed' } });
      await accessRequestPage.gotoReviewSpecificRequestServiceDown(ACCESS_REQUEST_REVIEW_PATH);
      await expectMainContent(page, /\/service-down$/);
    },
  },
  {
    title: 'case file view tree and media viewer',
    feature: 'case file view',
    setup: async ({ page, caseDetailsPage, caseFileViewPage }) => {
      const caseId = '1690807693531270';
      await setupStaffAccessibilitySession(page);
      await setupCaseFileViewMockRoutes(page, caseId);
      await caseDetailsPage.openCaseDetails('PRIVATELAW', 'PRLAPPS', caseId);
      await caseDetailsPage.selectCaseDetailsTab('Case File View');
      await caseFileViewPage.waitForReady();
    },
  },
  {
    title: 'hearings tab listed state',
    feature: 'hearings',
    setup: async ({ page, caseDetailsPage, hearingsTabPage }) => {
      await setupHearingAccessibilitySession(page);
      const routeConfig = {
        userRoles: hearingManagerRoles,
        hearings: [LISTED_HEARING_SCENARIO],
      };
      await setupHearingsMockRoutes(page, routeConfig);
      await gotoCaseDetailsWithRetry(page, caseDetailsUrl());
      await caseDetailsPage.selectCaseDetailsTab('Hearings');
      await expect(hearingsTabPage.requestHearingButton).toBeVisible();
    },
  },
  {
    title: 'hearings create request first validation step',
    feature: 'hearings',
    setup: async ({ page, caseDetailsPage, hearingsTabPage }) => {
      await setupHearingAccessibilitySession(page);
      const routeConfig = {
        userRoles: hearingManagerRoles,
        hearings: [LISTED_HEARING_SCENARIO],
      };
      await setupHearingsMockRoutes(page, routeConfig);
      await gotoCaseDetailsWithRetry(page, caseDetailsUrl());
      await caseDetailsPage.selectCaseDetailsTab('Hearings');
      await hearingsTabPage.openRequestHearing();
      await expect(page.getByRole('heading', { name: /hearing requirements/i })).toBeVisible();
      await continueHearingsFlow(page);
      await expect(page.getByRole('heading', { name: /do you require any additional facilities\?/i })).toBeVisible();
    },
  },
  {
    title: 'rich text editor write state',
    feature: 'rich text editor',
    setup: async ({ page, caseDetailsPage }) => {
      await openEventBehaviourJourney(page, caseDetailsPage, {
        trigger: buildRichTextAccessibilityTrigger(),
      });
      await caseDetailsPage.selectCaseAction('Record outcome', {
        expectedLocator: page.getByRole('toolbar', { name: 'Outcome note formatting options' }),
      });
      await expect(page.getByRole('textbox', { name: 'Outcome note' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Legacy text area note' })).toBeVisible();
    },
  },
  {
    title: 'rich text editor read state',
    feature: 'rich text editor',
    setup: async ({ page, caseDetailsPage }) => {
      await openEventBehaviourJourney(page, caseDetailsPage, {
        richTextReadValue: RICH_TEXT_READ_VALUE,
      });
      await expect(page.getByRole('tab', { name: 'Case data' })).toBeVisible();
      const richTextValue = page.locator('ccd-read-rich-text-area-field');
      await expect(richTextValue).toHaveCount(1);
      await expect(page.locator('ccd-read-text-area-field')).toHaveCount(1);
      await expect(richTextValue).toContainText('formatted');
      await expect(richTextValue.locator('ul')).toBeVisible();
      await expect(richTextValue.locator('ol')).toBeVisible();
    },
  },
  {
    title: 'rich text editor focused state',
    feature: 'rich text editor',
    setup: async ({ page, caseDetailsPage }) => {
      await openEventBehaviourJourney(page, caseDetailsPage, {
        trigger: buildRichTextAccessibilityTrigger(),
      });
      await caseDetailsPage.selectCaseAction('Record outcome', {
        expectedLocator: page.getByRole('toolbar', { name: 'Outcome note formatting options' }),
      });
      await page.getByRole('textbox', { name: 'Outcome note' }).focus();
      await expect(page.getByRole('textbox', { name: 'Outcome note' })).toBeFocused();
    },
  },
  {
    title: 'rich text editor validation state',
    feature: 'rich text editor',
    setup: async ({ page, caseDetailsPage }) => {
      await openEventBehaviourJourney(page, caseDetailsPage, {
        trigger: buildRichTextAccessibilityTrigger(),
      });
      await caseDetailsPage.selectCaseAction('Record outcome', {
        expectedLocator: page.getByRole('toolbar', { name: 'Outcome note formatting options' }),
      });
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      await editor.focus();
      await editor.blur();
      await expect(editor).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText('Outcome note is required')).toBeVisible();
    },
  },
  {
    title: 'rich text editor formatted state',
    feature: 'rich text editor',
    setup: async ({ page, caseDetailsPage }, testInfo) => {
      await openEventBehaviourJourney(page, caseDetailsPage, {
        trigger: buildRichTextAccessibilityTrigger(),
      });
      await caseDetailsPage.selectCaseAction('Record outcome', {
        expectedLocator: page.getByRole('toolbar', { name: 'Outcome note formatting options' }),
      });
      const editor = page.getByRole('textbox', { name: 'Outcome note' });
      await editor.focus();
      await editor.press('ControlOrMeta+b');
      await editor.pressSequentially('Accessible formatted content');
      await recordAccessibilityCheck(testInfo, 'Rich text editor formatted state', 'ATCE-15', 'Bold keyboard shortcut', () =>
        expect(editor.locator('strong, b')).toContainText('Accessible formatted content')
      );
    },
  },
  {
    title: 'booking UI work access page',
    feature: 'booking',
    setup: async ({ page, bookingUiPage }) => {
      const userId = 'a11y-booking-user';
      await setupTaskListMockRoutes(page, buildMyTaskListMock(userId, 3), {
        bootstrapUser: buildBookingUiBootstrapUser(userId),
      });
      await setupBookingUiMockRoutes(page, {
        locationResponseBody: singleLocationMock,
        getBookingsResponseBody: buildExistingBookingsMock(userId),
      });
      await bookingUiPage.goto();
      await expect(bookingUiPage.heading).toBeVisible();
    },
  },
  {
    title: 'role access delete exclusion shell',
    feature: 'role access',
    setup: async ({ page }) => {
      const caseId = '1620409659381330';
      await setupStaffAccessibilitySession(page);
      await setupRolesAndAccessMockRoutes(page, { caseId, jurisdiction: 'IA', isCaseAllocator: true });
      await page.goto(`/role-access/delete-exclusion?caseId=${caseId}&exclusionId=123`);
      await expectMainContent(page, /\/role-access\/delete-exclusion\?/);
    },
  },
  {
    title: 'role access allocate route shell',
    feature: 'role access',
    setup: async ({ page }) => {
      const caseId = '1546883526751282';
      await setupStaffAccessibilitySession(page);
      await setupRolesAndAccessMockRoutes(page, { caseId, jurisdiction: 'IA', isCaseAllocator: true });
      await page.goto(
        `/role-access/allocate-role/allocate?caseId=${caseId}&roleCategory=JUDICIAL&assignmentId=cc311b32-5aea-4cd1-8b72-911fb47c8a2e&actorId=38eb0c5e-29c7-453e-b92d-f2029aaed6c3&userName=Judge%20Beech&typeOfRole=Lead%20judge`
      );
      await expectMainContent(page, /\/role-access\/allocate-role\/allocate\?/);
    },
  },
  ...staticAndErrorPages.map<AccessibilityPageState>((staticPage) => ({
    title: `${staticPage.title} static/error page`,
    feature: 'static and error pages',
    setup: async ({ page }) => {
      await setupStaffAccessibilitySession(page);
      await page.goto(staticPage.path);
      await expectMainContent(page, routeUrl(staticPage.path));
    },
  })),
];

export const lighthouseAccessibilityPageStates: AccessibilityPageState[] = [
  {
    title: 'authenticated case list lighthouse smoke',
    feature: 'case list',
    setup: async ({ page }) => {
      await setupSolicitorAccessibilitySession(page);
      await setupCaseListMocks(page, { searchResponse: buildCaseListMock(3) });
      await page.goto('/cases');
      await expect(mainContent(page)).toBeVisible();
      await expect(page.locator('exui-case-list, ccd-case-list, .case-list, .govuk-table').first()).toBeVisible();
    },
  },
  {
    title: 'authenticated task list lighthouse smoke',
    feature: 'work allocation',
    setup: async ({ page }) => {
      await setupManageTasksBaseRoutes(page, { taskListResponse: buildMyTaskListMock('a11y-staff-admin', 3) });
      await page.goto('/work/my-work/list');
      await expectMainContent(page, routeUrl('/work/my-work/list'));
      await expect(page.locator('table, exui-task-list').first()).toBeVisible();
    },
  },
  {
    title: 'authenticated case sharing validation lighthouse smoke',
    feature: 'case sharing',
    setup: async ({ page }) => {
      await setupStaffAccessibilitySession(page);
      await setupCaseShareMockRoutes(page);
      await page.goto('/cases/case-share?init=true');
      await page.locator('#share-case-nav button').first().click();
      await expectMainContent(page, /\/cases\/case-share/);
      await expect(page.locator('.govuk-error-summary')).toBeVisible();
    },
  },
];
