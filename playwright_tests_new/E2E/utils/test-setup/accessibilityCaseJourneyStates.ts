import { recordAccessibilityCheck } from '../accessibility/accessibilityCheckEvidence';
import { expect, type Locator, type Page } from '@playwright/test';
import type { JourneyAccessibilityState } from './accessibilityJourneyTypes';
import { setupAccessibilityMockSession } from '../accessibility/accessibilityMockSession';
import { setupCaseworkerJurisdictionsRoute } from '../../../integration/helpers/caseworkerJurisdictionMockRoutes.helper';
import { setupCcdProfileMockRoute } from '../../../integration/helpers/ccdProfileMockRoute.helper';
import { setupCaseLinkingMockRoutes } from '../../../integration/helpers/caseLinkingMockRoutes.helper';
import { setupEventBehaviourMockRoutes } from '../../../integration/helpers/eventBehaviourMockRoutes.helper';
import { dateOfBirthAccessibilityCaseData } from '../../../integration/mocks/dynamicFieldConfig.mock';
import { openDynamicFieldConfigJourney } from '../../../integration/helpers/dynamicFieldConfigMockRoutes.helper';
import {
  DATE_OF_BIRTH_FIELD_LABEL,
  dynamicFieldConfigDateOfBirthCaseData,
} from '../../../integration/mocks/dynamicFieldConfig.mock';
import { errorFlowChecks, expectFirstErrorSummaryLinkTargetsInvalidControl } from '../accessibility/accessibilityAssertions';
import {
  setupCaseFileViewDocumentBinaryMockRoutes,
  setupCaseFileViewMockRoutes,
} from '../../../integration/helpers/caseFileViewMockRoutes.helper';
import {
  CASE_LINKING_CASE_REFERENCE,
  CASE_LINKING_CASE_TYPE,
  CASE_LINKING_JURISDICTION,
  CASE_LINKING_TRIGGER_ID,
  CASE_LINKING_RELATED_CASE_REFERENCE,
  CASE_LINKING_REASON_CODE,
  CASE_LINKING_REASON_LABEL,
  CASE_LINKING_OTHER_REASON_LABEL,
  formatCaseReferenceForDisplay,
} from '../../../integration/mocks/caseLinking.mock';
import {
  EVENT_BEHAVIOUR_CASE_REFERENCE,
  EVENT_BEHAVIOUR_CASE_TYPE,
  EVENT_BEHAVIOUR_JURISDICTION,
  EVENT_BEHAVIOUR_TRIGGER_ID,
  EVENT_BEHAVIOUR_TRIGGER_NAME,
} from '../../../integration/mocks/eventBehaviour.mock';
import { buildEmptyCaseFileViewCategoriesMock } from '../../../integration/mocks/caseFileView.mock';
import { buildHearingsUserDetailsMock } from '../../../integration/mocks/hearings.mock';
import { routeCaseCreationFlow } from '../../../integration/utils/caseCreationRoutes';

type Fixtures = Parameters<JourneyAccessibilityState['setup']>[0];
const linkingCasePath = `/cases/case-details/${CASE_LINKING_JURISDICTION}/${CASE_LINKING_CASE_TYPE}/${CASE_LINKING_CASE_REFERENCE}`;
const eventCasePath = `/cases/case-details/${EVENT_BEHAVIOUR_JURISDICTION}/${EVENT_BEHAVIOUR_CASE_TYPE}/${EVENT_BEHAVIOUR_CASE_REFERENCE}`;
const linkingEventUrl = new RegExp(`${linkingCasePath}/trigger/${CASE_LINKING_TRIGGER_ID}(?:/[^?#]*)?(?:[?#].*)?$`);
const eventUrl = new RegExp(`${eventCasePath}/trigger/${EVENT_BEHAVIOUR_TRIGGER_ID}(?:/[^?#]*)?(?:[?#].*)?$`);
const createCaseUrl = /\/cases\/case-create\/DIVORCE\/xuiTestJurisdiction\/createCase(?:\/[^?#]*)?(?:[?#].*)?$/;
const dateErrorSummarySelector = '.govuk-error-summary, .error-summary';
const documentCaseId = '1690807693531270';
const documentUrl = new RegExp(`/cases/case-details/PRIVATELAW/PRLAPPS/${documentCaseId}(?:[?#].*)?$`);

async function openLinkForm({ page, caseDetailsPage }: Fixtures): Promise<void> {
  await setupAccessibilityMockSession(page);
  await setupCaseLinkingMockRoutes(page, {});
  // EventTriggerResolver reads a CCD Profile (user.idam), not the XUI user-details envelope.
  const { userInfo } = buildHearingsUserDetailsMock(['hmcts-staff']);
  await page.route('**/data/internal/profile', async (route) => {
    await route.fulfill({ json: { user: { idam: userInfo }, channels: [], jurisdictions: [] } });
  });
  await caseDetailsPage.openCaseDetails(CASE_LINKING_JURISDICTION, CASE_LINKING_CASE_TYPE, CASE_LINKING_CASE_REFERENCE);
  await caseDetailsPage.selectCaseAction('Link cases', {
    expectedLocator: caseDetailsPage.linkedCaseReferenceInput,
    retry: false,
  });
}

async function openOutcomeForm(
  { page, caseDetailsPage }: Fixtures,
  config: Parameters<typeof setupEventBehaviourMockRoutes>[1] = {}
): Promise<void> {
  await setupAccessibilityMockSession(page);
  await setupEventBehaviourMockRoutes(page, config);
  await caseDetailsPage.openCaseDetails(EVENT_BEHAVIOUR_JURISDICTION, EVENT_BEHAVIOUR_CASE_TYPE, EVENT_BEHAVIOUR_CASE_REFERENCE);
  await caseDetailsPage.selectCaseAction(EVENT_BEHAVIOUR_TRIGGER_NAME, {
    expectedLocator: page.getByLabel('Outcome type'),
    retry: false,
  });
}

async function openCreateForm({ page }: Fixtures, caseData?: ReturnType<typeof dateOfBirthAccessibilityCaseData>): Promise<void> {
  await setupAccessibilityMockSession(page);
  await setupCaseworkerJurisdictionsRoute(page, ['DIVORCE']);
  const { userInfo } = buildHearingsUserDetailsMock(['caseworker-divorce', 'caseworker-divorce-solicitor']);
  await setupCcdProfileMockRoute(page, userInfo);
  await openDynamicFieldConfigJourney(page, { skipSessionCookies: true, caseData });
}

async function tabToControl(page: Page, control: Locator, maxTabs = 50): Promise<void> {
  for (let tab = 0; tab < maxTabs; tab += 1) {
    if (await control.evaluate((element) => document.activeElement === element)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control, 'Keyboard Tab traversal should reach the expected create-case control.').toBeFocused();
}

const dateOfBirthGroup = (page: Fixtures['page']) => page.getByRole('group', { name: DATE_OF_BIRTH_FIELD_LABEL });

async function openDocuments({ page, caseDetailsPage, caseFileViewPage }: Fixtures, empty = false): Promise<void> {
  await setupAccessibilityMockSession(page, {
    userDetails: {
      userId: 'a11y-case-documents',
      roles: ['caseworker', 'caseworker-ia-caseofficer', 'pui-case-manager'],
      roleCategory: 'LEGAL_OPERATIONS',
    },
  });
  await setupCaseFileViewMockRoutes(page, documentCaseId, {
    ...(empty ? { categoriesMock: buildEmptyCaseFileViewCategoriesMock() } : {}),
  });
  await setupCaseFileViewDocumentBinaryMockRoutes(page);
  await caseDetailsPage.openCaseDetails('PRIVATELAW', 'PRLAPPS', documentCaseId);
  await caseDetailsPage.selectCaseDetailsTab('Case File View');
  await caseFileViewPage.waitForReady();
}

export const caseJourneyAccessibilityStates: JourneyAccessibilityState[] = [
  {
    feature: 'case linking',
    title: 'link cases form',
    persona: 'staff',
    setup: async (fixtures) => {
      await openLinkForm(fixtures);
      return {
        url: linkingEventUrl,
        ready: [fixtures.caseDetailsPage.linkedCaseReferenceInput, fixtures.caseDetailsPage.caseLinkReasonSelect],
      };
    },
  },
  {
    feature: 'case linking',
    title: 'link cases other reason disclosure',
    persona: 'staff',
    setup: async (fixtures) => {
      await openLinkForm(fixtures);
      await fixtures.caseDetailsPage.fillCaseLinkDetails({
        linkedCaseReference: CASE_LINKING_RELATED_CASE_REFERENCE,
        reasonLabel: CASE_LINKING_OTHER_REASON_LABEL,
      });
      return { url: linkingEventUrl, ready: [fixtures.caseDetailsPage.caseLinkOtherDescriptionInput] };
    },
  },
  {
    feature: 'case linking',
    title: 'link cases required field errors',
    persona: 'staff',
    checks: ({ page, caseDetailsPage }) => errorFlowChecks(page, { submit: caseDetailsPage.continueButton }),
    setup: async (fixtures) => {
      await openLinkForm(fixtures);
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: linkingEventUrl,
        ready: [
          fixtures.caseDetailsPage.generalProblemHeading,
          fixtures.page.getByText('Linked case reference is required').first(),
          fixtures.page.getByText('Reason for link is required').first(),
        ],
      };
    },
  },
  {
    feature: 'case linking',
    title: 'link cases check your answers',
    persona: 'staff',
    setup: async (fixtures) => {
      await openLinkForm(fixtures);
      await fixtures.caseDetailsPage.fillCaseLinkDetails({
        linkedCaseReference: CASE_LINKING_RELATED_CASE_REFERENCE,
        reasonLabel: CASE_LINKING_REASON_LABEL,
      });
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: linkingEventUrl,
        ready: [
          fixtures.caseDetailsPage.checkYourAnswersHeading,
          fixtures.page.getByRole('table').filter({ hasText: CASE_LINKING_RELATED_CASE_REFERENCE }).first(),
        ],
      };
    },
  },
  {
    feature: 'case linking',
    title: 'linked cases populated tab',
    persona: 'staff',
    setup: async ({ page, caseDetailsPage }) => {
      await setupAccessibilityMockSession(page);
      await setupCaseLinkingMockRoutes(page, {
        initialLinkedCases: [{ linkedCaseReference: CASE_LINKING_RELATED_CASE_REFERENCE, reasonCode: CASE_LINKING_REASON_CODE }],
      });
      await caseDetailsPage.openCaseDetails(CASE_LINKING_JURISDICTION, CASE_LINKING_CASE_TYPE, CASE_LINKING_CASE_REFERENCE);
      await caseDetailsPage.selectCaseDetailsTab('Linked cases');
      return {
        url: new RegExp(`${linkingCasePath}(?:[?#].*)?$`),
        ready: [
          page
            .locator('[role="tabpanel"]:visible')
            .getByRole('link', { name: formatCaseReferenceForDisplay(CASE_LINKING_RELATED_CASE_REFERENCE) })
            .first(),
        ],
      };
    },
  },
  {
    feature: 'case events',
    title: 'event outcome choice',
    persona: 'staff',
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures);
      return {
        url: eventUrl,
        ready: [fixtures.page.getByLabel('Outcome type'), fixtures.page.getByText('Select the outcome for this case')],
      };
    },
  },
  {
    feature: 'case events',
    title: 'event conditional outcome note',
    persona: 'staff',
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures);
      await fixtures.page.getByLabel('Outcome type').selectOption({ label: 'Needs more information' });
      return { url: eventUrl, ready: [fixtures.page.getByLabel('Outcome note')] };
    },
  },
  {
    feature: 'case events',
    title: 'event conditional required error',
    persona: 'staff',
    checks: ({ page, caseDetailsPage }) => errorFlowChecks(page, { submit: caseDetailsPage.continueButton }),
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures);
      await fixtures.page.getByLabel('Outcome type').selectOption({ label: 'Needs more information' });
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: eventUrl,
        ready: [fixtures.caseDetailsPage.generalProblemHeading, fixtures.page.getByText('Outcome note is required').first()],
      };
    },
  },
  {
    feature: 'case events',
    title: 'event decision details step',
    persona: 'staff',
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures);
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: eventUrl,
        ready: [fixtures.page.getByLabel('Decision reference'), fixtures.page.getByLabel('Internal note')],
      };
    },
  },
  {
    feature: 'case events',
    title: 'event check your answers',
    persona: 'staff',
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures);
      await fixtures.caseDetailsPage.continueCaseEvent();
      await fixtures.page.getByLabel('Decision reference').fill('EVT-123');
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: eventUrl,
        ready: [
          fixtures.caseDetailsPage.checkYourAnswersHeading,
          fixtures.createCasePage.checkYourAnswersTable.filter({ hasText: 'EVT-123' }),
        ],
      };
    },
  },
  {
    feature: 'case events',
    title: 'event callback rejection',
    persona: 'staff',
    setup: async (fixtures) => {
      await openOutcomeForm(fixtures, {
        midEventValidation: {
          status: 400,
          body: { callbackErrors: ['Mid-event callback rejected the outcome'], callbackWarnings: [] },
        },
      });
      await fixtures.caseDetailsPage.continueCaseEvent();
      return {
        url: eventUrl,
        ready: [fixtures.page.getByText('Mid-event callback rejected the outcome'), fixtures.page.getByLabel('Outcome type')],
      };
    },
  },
  {
    feature: 'create case',
    title: 'configured create case fields',
    persona: 'solicitor',
    setup: async (fixtures) => {
      await openCreateForm(fixtures);
      return {
        url: createCaseUrl,
        ready: [fixtures.page.getByLabel('Case title'), fixtures.page.getByLabel('Case type'), fixtures.page.locator('#Service')],
      };
    },
  },
  {
    feature: 'create case',
    title: 'keyboard form completion and case submission',
    persona: 'solicitor',
    setup: async (fixtures) => {
      await openCreateForm(fixtures);
      return { url: createCaseUrl, ready: [fixtures.page.getByLabel('Case title'), fixtures.page.getByLabel('Case type')] };
    },
    interaction: async (fixtures, testInfo) => {
      const { page, createCasePage, caseDetailsPage } = fixtures;
      await recordAccessibilityCheck(testInfo, 'Create Case form', 'ATCE-16', 'title starts with H1', () =>
        expectTitleStartsWithH1(page)
      );
      const formTitle = await page.title();
      const caseTitle = page.getByLabel('Case title');
      const caseType = page.getByLabel('Case type');
      const urgentReason = page.getByLabel('Reason for urgent handling');
      const caseReference = page.locator('#CaseReference');
      const service = page.locator('#Service');

      await tabToControl(page, caseTitle);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Keyboard accessibility case');
      await page.keyboard.press('Tab');
      await expect(caseType).toBeFocused();
      await page.keyboard.press('u');
      await expect(caseType.locator('option:checked')).toHaveText('Urgent');
      await expect(urgentReason).toBeVisible();
      await page.keyboard.press('Tab');
      await expect(urgentReason).toBeFocused();
      await page.keyboard.type('Keyboard supplied urgent reason');
      await page.keyboard.press('Tab');
      await expect(caseReference).toBeFocused();
      await page.keyboard.type('321');
      await page.keyboard.press('Tab');
      await expect(service).toBeFocused();
      await page.keyboard.press('f');
      await expect(service.locator('option:checked')).toHaveText('Family');
      await page.keyboard.press('Tab');
      await expect(createCasePage.continueButton).toBeFocused();

      const submission = routeCaseCreationFlow(page);
      await page.keyboard.press('Enter');
      await expect(createCasePage.checkYourAnswersHeading).toBeVisible();
      await expect(createCasePage.testSubmitButton).toBeVisible();
      await recordAccessibilityCheck(testInfo, 'Create Case review', 'ATCE-16', 'review title prefix', () =>
        expectTitleStartsWithH1(page)
      );
      await recordAccessibilityCheck(testInfo, 'Create Case review', 'ATCE-16', 'distinct from form', async () => {
        expect.soft(await page.title(), 'ATCE-16: form and review titles differ').not.toBe(formTitle);
      });
      await tabToControl(page, createCasePage.testSubmitButton);
      await page.keyboard.press('Enter');
      const request = (await submission) as { data?: Record<string, unknown> };
      expect(request.data).toMatchObject({
        CaseTitle: 'Keyboard accessibility case',
        CaseType: 'urgent',
        UrgentReason: 'Keyboard supplied urgent reason',
        CaseReference: '321',
        Service: { value: { code: 'family' } },
      });
      await expect(caseDetailsPage.container).toBeVisible();
      await recordAccessibilityCheck(testInfo, 'Case Details after submission', 'ATCE-16', 'distinct from create form', () =>
        expect.soft(page).not.toHaveTitle(formTitle, { timeout: 3000 })
      );
      return {
        url: /\/cases\/case-details\//,
        ready: [caseDetailsPage.container],
      };
    },
  },
  {
    feature: 'create case',
    title: 'urgent case conditional reason',
    persona: 'solicitor',
    setup: async (fixtures) => {
      await openCreateForm(fixtures);
      await fixtures.page.getByLabel('Case type').selectOption({ label: 'Urgent' });
      return { url: createCaseUrl, ready: [fixtures.page.getByLabel('Reason for urgent handling')] };
    },
  },
  {
    feature: 'create case',
    title: 'urgent case required reason error',
    checkErrorSummary: true,
    persona: 'solicitor',
    checks: ({ page, createCasePage }) =>
      errorFlowChecks(page, {
        submit: createCasePage.continueButton,
        correct: () => page.getByLabel('Reason for urgent handling').fill('Priority issue'),
      }),
    setup: async (fixtures, testInfo) => {
      await openCreateForm(fixtures);
      await fixtures.page.getByLabel('Case title').fill('Accessibility urgent case');
      await fixtures.page.getByLabel('Case type').selectOption({ label: 'Urgent' });
      await fixtures.page.locator('#CaseReference').fill('123');
      await fixtures.createCasePage.continueButton.click();
      await recordAccessibilityCheck(testInfo, 'Create Case validation', 'ATCE-16', 'error title prefix', () =>
        expectTitleStartsWithH1(fixtures.page, { errorPrefix: true })
      );
      return {
        url: createCaseUrl,
        ready: [
          fixtures.page.locator('.govuk-error-message').filter({ hasText: /reason for urgent handling/i }),
          fixtures.page.getByLabel('Reason for urgent handling'),
        ],
      };
    },
  },
  {
    feature: 'create case',
    title: 'date of birth field',
    persona: 'solicitor',
    setup: async (fixtures) => {
      await openCreateForm(fixtures, dynamicFieldConfigDateOfBirthCaseData());
      const group = dateOfBirthGroup(fixtures.page);
      return {
        url: createCaseUrl,
        ready: [
          group,
          group.getByRole('textbox', { name: 'Day' }),
          group.getByRole('textbox', { name: 'Month' }),
          group.getByRole('textbox', { name: 'Year' }),
        ],
      };
    },
  },
  {
    feature: 'create case',
    title: 'date of birth required error',
    persona: 'solicitor',
    checks: ({ page, createCasePage }) =>
      errorFlowChecks(page, {
        submit: createCasePage.continueButton,
        correct: async () => {
          const group = dateOfBirthGroup(page);
          await group.getByRole('textbox', { name: 'Day' }).fill('31');
          await group.getByRole('textbox', { name: 'Month' }).fill('3');
          await group.getByRole('textbox', { name: 'Year' }).fill('1980');
        },
      }),
    setup: async (fixtures) => {
      await openCreateForm(fixtures, dynamicFieldConfigDateOfBirthCaseData());
      await fixtures.createCasePage.continueButton.click();
      return {
        url: createCaseUrl,
        ready: [
          fixtures.page.locator('.govuk-error-summary'),
          fixtures.page
            .locator('.govuk-error-message, .error-message, .validation-error')
            .filter({ hasText: /date of birth/i })
            .first(),
          dateOfBirthGroup(fixtures.page),
        ],
      };
    },
  },
  {
    feature: 'create case',
    title: 'create case check your answers',
    persona: 'solicitor',
    setup: async (fixtures) => {
      await openCreateForm(fixtures);
      await fixtures.page.getByLabel('Case title').fill('Accessibility urgent case');
      await fixtures.page.getByLabel('Case type').selectOption({ label: 'Urgent' });
      await fixtures.page.getByLabel('Reason for urgent handling').fill('Priority issue');
      await fixtures.page.locator('#CaseReference').fill('123');
      await fixtures.page.locator('#Service').selectOption({ label: 'Family' });
      await fixtures.createCasePage.continueButton.click();
      return {
        url: createCaseUrl,
        ready: [
          fixtures.page.getByRole('heading', { name: 'Check your answers' }),
          fixtures.createCasePage.checkYourAnswersTable.filter({ hasText: 'Priority issue' }),
        ],
      };
    },
  },
  ...(['entry', 'validation', 'corrected review'] as const).map((state): JourneyAccessibilityState => ({
    feature: 'create case',
    title: `date of birth ${state}`,
    persona: 'solicitor',
    checks:
      state === 'validation'
        ? ({ page }) => [
            {
              name: 'ATCE-3: date error summary links back to the invalid field',
              run: async () => {
                const link = page.locator(dateErrorSummarySelector).first().locator('a').first();
                await expect(link, 'The date error summary should link back to the invalid field').toBeVisible();
                await expectFirstErrorSummaryLinkTargetsInvalidControl(page, dateErrorSummarySelector);
              },
            },
          ]
        : undefined,
    setup: async (fixtures, testInfo) => {
      const { page, createCasePage } = fixtures;
      await openCreateForm(fixtures, dateOfBirthAccessibilityCaseData());
      const day = page.locator('#dateOfBirth-day');
      const month = page.locator('#dateOfBirth-month');
      const year = page.locator('#dateOfBirth-year');
      await day.waitFor({ state: 'visible' });
      if (state === 'entry') {
        await recordAccessibilityCheck(
          testInfo,
          'Date of birth entry',
          'ATCE-2',
          'Date part labels and example hint',
          async () => {
            await expect.soft(day).toHaveAccessibleName(/day/i);
            await expect.soft(month).toHaveAccessibleName(/month/i);
            await expect.soft(year).toHaveAccessibleName(/year/i);
            await expect.soft(page.getByText('For example, 15 6 1990', { exact: true })).toBeVisible();
          }
        );
        return { url: createCaseUrl, ready: [day, month, year] };
      }

      await page.locator('#CaseReference').fill('123');
      await day.fill('31');
      await month.fill('2');
      await year.fill('1990');
      const [invalidValidation] = await Promise.all([
        page.waitForResponse(
          (response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/validate')
        ),
        createCasePage.continueButton.press('Enter'),
      ]);
      expect(invalidValidation.status()).toBe(422);
      await expect(day).toBeVisible();
      const error = dateOfBirthGroup(page)
        .locator('.error-message, .govuk-error-message, .validation-error')
        .filter({ hasText: /date|valid/i })
        .first();
      if (state === 'validation') {
        await recordAccessibilityCheck(testInfo, 'Date of birth validation', 'ATCE-3', 'Invalid date has a visible error', () =>
          expect.soft(error).toBeVisible({ timeout: 2000 })
        );
        await recordAccessibilityCheck(
          testInfo,
          'Date of birth validation',
          'ATCE-3',
          'Invalid submission focuses the error summary',
          () => expect.soft(page.locator(dateErrorSummarySelector).first()).toBeFocused({ timeout: 2000 })
        );
        return { url: createCaseUrl, ready: [day] };
      }

      await tabToControl(page, day);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('15');
      await page.keyboard.press('Tab');
      await expect(month).toBeFocused();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('6');
      await tabToControl(page, createCasePage.continueButton);
      await page.keyboard.press('Enter');
      await expect(page.locator(dateErrorSummarySelector)).toBeHidden();
      const review = page.getByRole('row').filter({
        has: page.getByRole('rowheader', { name: 'Date of birth', exact: true }),
      });
      await expect(review).toBeVisible();
      await recordAccessibilityCheck(
        testInfo,
        'Date of birth corrected review',
        'ATCE-2',
        'Corrected value shown before submission',
        () => expect.soft(review.getByRole('cell', { name: '15 Jun 1990', exact: true })).toBeVisible()
      );
      return { url: createCaseUrl, ready: [createCasePage.checkYourAnswersHeading, review] };
    },
  })),
  {
    feature: 'case file view',
    title: 'document sorting menu',
    persona: 'staff',
    setup: async (fixtures) => {
      await openDocuments(fixtures);
      await fixtures.caseFileViewPage.openSortMenu();
      return {
        url: documentUrl,
        ready: [
          fixtures.caseFileViewPage.sortAscendingOption,
          fixtures.caseFileViewPage.sortDescendingOption,
          fixtures.caseFileViewPage.sortRecentFirstOption,
          fixtures.caseFileViewPage.sortOldestFirstOption,
        ],
      };
    },
  },
  {
    feature: 'case file view',
    title: 'empty document tree',
    persona: 'staff',
    setup: async (fixtures) => {
      await openDocuments(fixtures, true);
      return {
        url: documentUrl,
        ready: [
          fixtures.caseFileViewPage.documentHeader.filter({ hasText: 'Documents (0)' }),
          fixtures.caseFileViewPage.treeContainer.getByText('No results found'),
        ],
      };
    },
  },
  {
    feature: 'case file view',
    title: 'loaded document viewer toolbar and text',
    persona: 'staff',
    setup: async (fixtures) => {
      await openDocuments(fixtures);
      await fixtures.caseFileViewPage.clickFile('Evidence', 'Alpha evidence.pdf');
      return {
        url: documentUrl,
        ready: [
          fixtures.caseFileViewPage.mediaViewerToolbar,
          fixtures.caseFileViewPage.mediaViewPanel.filter({ hasText: 'Case File View - Document Delivery Fixture' }),
        ],
      };
    },
  },
];

/**
 * ATCE-16 / GOV.UK: the browser title starts with the page's h1 (after "Error: " when the page shows errors).
 * The CCD event h1 is the page or event name, with the journey ("Create a case") as its caption, so the
 * expected text is read from the page rather than hard-coded.
 */
async function expectTitleStartsWithH1(page: Page, { errorPrefix = false }: { errorPrefix?: boolean } = {}): Promise<void> {
  const heading = (await page.locator('h1:visible').first().innerText()).replaceAll(/\s+/g, ' ').trim();
  const escaped = heading.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  await expect
    .soft(page, `ATCE-16: the title should start with the h1 "${heading}"`)
    .toHaveTitle(new RegExp(String.raw`^${errorPrefix ? String.raw`Error:\s*` : ''}${escaped}(?:\s|$)`, 'i'), { timeout: 3000 });
}
