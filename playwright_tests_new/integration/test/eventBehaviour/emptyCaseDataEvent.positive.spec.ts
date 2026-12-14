import { expect, test } from '../../../E2E/fixtures';
import { applySessionCookies, setupCaseworkerJurisdictionsRoute, setupXuiAppShellBaseRoutes } from '../../helpers';
import { buildCaseEventTriggerMock } from '../../mocks/caseEventTrigger.builder';
import { buildAsylumCaseMock } from '../../mocks/cases/asylumCase.mock';

const reviewEvent = { id: 'reviewCase', name: 'Review case', order: 1 };
const reviewNote = { id: 'reviewNote', label: 'Review note' };
const jurisdictions = [
  { jurisdiction: 'IA', jurisdictionName: 'Immigration and Asylum', caseType: 'Asylum', caseId: '1900000000000001' },
  { jurisdiction: 'CIVIL', jurisdictionName: 'Civil', caseType: 'CIVIL', caseId: '1900000000000002' },
];

test.describe('Existing case event with empty data', { tag: ['@integration', '@integration-event-behaviour'] }, () => {
  for (const { jurisdiction, jurisdictionName, caseType, caseId } of jurisdictions) {
    test(`${jurisdiction} ${caseType} opens and reviews a non-create event from empty case data`, async ({
      page,
      caseDetailsPage,
    }) => {
      await applySessionCookies(page, 'STAFF_ADMIN');
      await setupXuiAppShellBaseRoutes(page);
      await setupCaseworkerJurisdictionsRoute(page, [jurisdiction], [{ serviceId: jurisdiction, serviceName: jurisdictionName }]);

      const caseDetails = buildAsylumCaseMock({
        caseId,
        jurisdictionId: jurisdiction,
        caseTypeId: caseType,
        tabs: [{ id: 'overview', label: 'Overview', order: 1, fields: [] }],
        triggers: [reviewEvent],
      });
      const casePath = `/cases/case-details/${jurisdiction}/${caseType}/${caseId}`;
      const triggerPath = `${casePath}/trigger/${reviewEvent.id}`;
      const trigger = buildCaseEventTriggerMock({ caseId, eventId: reviewEvent.id, eventName: reviewEvent.name });
      const eventResponse = {
        ...trigger,
        case_fields: [
          {
            ...reviewNote,
            value: null,
            formatted_value: null,
            field_type: { id: 'Text', type: 'Text' },
            display_context: 'OPTIONAL',
          },
        ],
        wizard_pages: trigger.wizard_pages.map((wizardPage) => ({
          ...wizardPage,
          wizard_page_fields: [{ case_field_id: reviewNote.id, order: 1 }],
        })),
      };
      const submittedEvents: string[] = [];
      await page.route(new RegExp(`/data/internal/cases/${caseId}(?:[?]|$)`), (route) =>
        route.fulfill({
          json: {
            ...caseDetails,
            data: {},
            metadataFields: caseDetails.metadataFields.map((field) =>
              field.id === '[CASE_REFERENCE]' ? { ...field, value: caseId, formatted_value: caseId } : field
            ),
            case_type: {
              ...caseDetails.case_type,
              name: caseType,
              jurisdiction: { ...caseDetails.case_type.jurisdiction, name: jurisdictionName },
            },
          },
        })
      );
      await page.route(`**/workallocation/case/task/${caseId}*`, (route) => route.fulfill({ json: [] }));
      await page.route(`**/workallocation/case/tasks/${caseId}/event/${reviewEvent.id}/**`, (route) =>
        route.fulfill({ json: { task_required_for_event: false, tasks: [] } })
      );
      await page.route(`**/data/internal/cases/${caseId}/event-triggers/${reviewEvent.id}*`, (route) =>
        route.fulfill({ json: eventResponse })
      );
      // Keep the optional note empty when CCD validates the event page.
      await page.route(`**/data/case-types/${caseType}/validate*`, (route) => route.fulfill({ json: { data: {}, errors: [] } }));
      await page.route(`**/data/cases/${caseId}/events*`, async (route) => {
        submittedEvents.push(route.request().method());
        await route.abort();
      });

      const wizardHeading = page.getByRole('heading', { name: reviewEvent.name, level: 1, exact: true });
      await page.goto(casePath, { waitUntil: 'commit' });
      await expect(page).toHaveURL(new RegExp(`${casePath}(?:$|[?#])`));
      await expect(caseDetailsPage.caseActionsDropdown.getByRole('option', { name: reviewEvent.name, exact: true })).toHaveCount(
        1
      );

      await caseDetailsPage.selectCaseAction(reviewEvent.name, { expectedLocator: wizardHeading });
      await expect(page).toHaveURL(new RegExp(`${triggerPath}(?:$|[/?#])`));
      await expect(wizardHeading).toBeVisible();
      const emptyNote = page.getByRole('textbox', { name: /^Review note(?: \(Optional\))?$/ });
      await expect(emptyNote).toBeEditable();
      await expect(emptyNote).toHaveValue('');

      await caseDetailsPage.continueCaseEvent();
      await expect(page).toHaveURL(new RegExp(`${triggerPath}/submit(?:$|[?#])`));
      await expect(wizardHeading).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Page refreshed', exact: true })).toBeHidden();
      await page.getByRole('button', { name: 'Submit', exact: true }).click({ trial: true });
      expect(submittedEvents).toEqual([]);
    });
  }
});
