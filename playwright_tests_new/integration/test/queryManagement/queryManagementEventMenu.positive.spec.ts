import type { Page } from '@playwright/test';
import { expect, test } from '../../../E2E/fixtures';
import { applySessionCookies, setupQueryManagementMockRoutes } from '../../helpers';
import { buildCaseEventTriggerMock } from '../../mocks/caseEventTrigger.builder';
import {
  buildQueryManagementCaseDetailsMock,
  QUERY_MANAGEMENT_CASE_REFERENCE,
  QUERY_MANAGEMENT_CASE_TYPE,
  QUERY_MANAGEMENT_JURISDICTION,
  QUERY_MANAGEMENT_RAISE_QUERY_TRIGGER_ID,
  QUERY_MANAGEMENT_RAISE_QUERY_TRIGGER_NAME,
} from '../../mocks/queryManagement.mock';
import { TEST_USERS } from '../../testData';

const caseDetailsPath = `/cases/case-details/${QUERY_MANAGEMENT_JURISDICTION}/${QUERY_MANAGEMENT_CASE_TYPE}/${QUERY_MANAGEMENT_CASE_REFERENCE}`;
const editAppeal = { id: 'editAppeal', name: 'Edit appeal', order: 1 };
const raiseQuery = {
  id: QUERY_MANAGEMENT_RAISE_QUERY_TRIGGER_ID,
  name: QUERY_MANAGEMENT_RAISE_QUERY_TRIGGER_NAME,
  order: 2,
};
const appealReferenceField = { id: 'appealReferenceNumber', label: 'Appeal reference number' };
const editAppealTrigger = buildCaseEventTriggerMock({
  caseId: QUERY_MANAGEMENT_CASE_REFERENCE,
  eventId: editAppeal.id,
  eventName: editAppeal.name,
});
const editAppealResponse = {
  ...editAppealTrigger,
  case_fields: [
    {
      ...appealReferenceField,
      field_type: { id: 'Text', type: 'Text' },
      display_context: 'OPTIONAL',
    },
  ],
  wizard_pages: editAppealTrigger.wizard_pages.map((wizardPage) => ({
    ...wizardPage,
    wizard_page_fields: [{ case_field_id: appealReferenceField.id, order: 1 }],
  })),
};

async function openCaseWithEventMenu(page: Page, queryManagementEnabled: boolean) {
  await applySessionCookies(page, TEST_USERS.SOLICITOR);
  await setupQueryManagementMockRoutes(page, { caseTasks: [] });

  // CCD supplies the events the solicitor can start for this case type.
  await page.route(new RegExp(`/data/internal/cases/${QUERY_MANAGEMENT_CASE_REFERENCE}(?:\\?|$)`), (route) =>
    route.fulfill({
      json: {
        ...buildQueryManagementCaseDetailsMock(),
        triggers: queryManagementEnabled ? [editAppeal, raiseQuery] : [editAppeal],
      },
    })
  );
  await page.route(`**/data/internal/cases/${QUERY_MANAGEMENT_CASE_REFERENCE}/event-triggers/${editAppeal.id}*`, (route) =>
    route.fulfill({ json: editAppealResponse })
  );

  await page.goto(caseDetailsPath, { waitUntil: 'commit' });
  await expect(page).toHaveURL(new RegExp(`${caseDetailsPath}(?:$|[?#])`));
}

test.describe('Manage Case event menu', { tag: ['@integration', '@integration-query-management'] }, () => {
  test('opens Raise a query when Query Management is enabled for the case type', async ({
    page,
    caseDetailsPage,
    queryManagementPage,
  }) => {
    await openCaseWithEventMenu(page, true);

    const menu = caseDetailsPage.caseActionsDropdown;
    await expect(menu).toBeEnabled();
    await expect(menu.getByRole('option', { name: editAppeal.name, exact: true })).toHaveCount(1);
    await expect(menu.getByRole('option', { name: raiseQuery.name, exact: true })).toHaveCount(1);

    const destination = new RegExp(`/query-management/query/${QUERY_MANAGEMENT_CASE_REFERENCE}(?:$|[?#])`);
    await caseDetailsPage.selectCaseAction(raiseQuery.name, {
      expectedLocator: queryManagementPage.raiseANewQueryHeading,
    });
    await expect(page).toHaveURL(destination);
    await expect(queryManagementPage.raiseANewQueryHeading).toBeVisible();
  });

  test('opens Edit appeal when the case type does not offer Query Management', async ({ page, caseDetailsPage }) => {
    await openCaseWithEventMenu(page, false);

    const menu = caseDetailsPage.caseActionsDropdown;
    await expect(menu).toBeEnabled();
    await expect(menu.getByRole('option', { name: editAppeal.name, exact: true })).toHaveCount(1);
    await expect(menu.getByRole('option', { name: raiseQuery.name, exact: true })).toHaveCount(0);

    const destination = new RegExp(`${caseDetailsPath}/trigger/${editAppeal.id}(?:$|[/?#])`);
    const appealReference = page.getByRole('textbox', { name: /^Appeal reference number(?: \(Optional\))?$/ });
    await caseDetailsPage.selectCaseAction(editAppeal.name, {
      expectedLocator: appealReference,
    });
    await expect(page).toHaveURL(destination);
    await expect(appealReference).toBeEditable();
  });
});
