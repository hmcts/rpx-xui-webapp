import { expect, test } from '../../../E2E/fixtures';
import {
  applyEventBehaviourSessionCookies,
  setupCaseworkerJurisdictionsRoute,
  setupEventBehaviourShellMockRoutes,
} from '../../helpers';
import { buildCaseEventTriggerMock } from '../../mocks/caseEventTrigger.builder';
import { buildAsylumCaseMock } from '../../mocks/cases/asylumCase.mock';

const reviewEvent = { id: 'reviewCase', name: 'Review case', order: 1 };
const reviewGuidance = { id: 'reviewGuidance', label: 'Check the case before continuing' };
const jurisdictions = [
  { jurisdiction: 'IA', jurisdictionName: 'Immigration and Asylum', caseType: 'Asylum', caseId: '1900000000000001' },
  { jurisdiction: 'CIVIL', jurisdictionName: 'Civil', caseType: 'CIVIL', caseId: '1900000000000002' },
];

test.describe('Existing case event with empty data', { tag: ['@integration', '@integration-event-behaviour'] }, () => {
  for (const { jurisdiction, jurisdictionName, caseType, caseId } of jurisdictions) {
    test(`${jurisdiction} ${caseType} opens and reviews a non-create event from empty case data`, async ({
      page,
      baseURL,
      caseDetailsPage,
    }) => {
      await applyEventBehaviourSessionCookies(page, baseURL);
      await setupEventBehaviourShellMockRoutes(page);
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
            ...reviewGuidance,
            value: null,
            formatted_value: null,
            field_type: { id: 'Label', type: 'Label' },
            display_context: 'READONLY',
          },
        ],
        wizard_pages: trigger.wizard_pages.map((wizardPage) => ({
          ...wizardPage,
          wizard_page_fields: [{ case_field_id: reviewGuidance.id, order: 1 }],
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
      const validationPath = `/data/case-types/${caseType}/validate`;
      await page.route(`**${validationPath}?*`, (route) => {
        const payload = route.request().postDataJSON() as { data: Record<string, unknown> };
        return route.fulfill({ json: { data: payload.data, errors: [] } });
      });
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
      // A configured guidance label renders a page without adding a case data control.
      await expect(page.getByText(reviewGuidance.label, { exact: true })).toBeVisible();

      const [validationRequest] = await Promise.all([
        page.waitForRequest((request) => {
          const url = new URL(request.url());
          return (
            request.method() === 'POST' &&
            url.pathname === validationPath &&
            url.searchParams.get('pageId') === trigger.wizard_pages[0].id
          );
        }),
        caseDetailsPage.continueCaseEvent(),
      ]);
      const validationPayload = validationRequest.postDataJSON() as {
        event: { id: string };
        case_reference: string;
        data: unknown;
        event_data: unknown;
      };
      expect(validationPayload.event.id).toBe(reviewEvent.id);
      expect(validationPayload.case_reference).toBe(caseId);
      expect(validationPayload.data).toEqual({});
      expect(validationPayload.event_data).toEqual({});
      await expect(page).toHaveURL(new RegExp(`${triggerPath}/submit(?:$|[?#])`));
      await expect(wizardHeading).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Page refreshed', exact: true })).toBeHidden();
      await page.getByRole('button', { name: 'Submit', exact: true }).click({ trial: true });
      expect(submittedEvents).toEqual([]);
    });
  }
});
