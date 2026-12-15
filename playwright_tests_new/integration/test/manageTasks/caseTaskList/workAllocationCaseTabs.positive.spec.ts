import { expect, test } from '../../../../E2E/fixtures';
import { applySessionCookies, caseDetailsUrl, setupPlatformServicesCaseListRoutes } from '../../../helpers';
import { buildHearingsCaseDetailsMock } from '../../../mocks/hearings.mock';
import { workFiltersUserIdentifier } from '../workFilters.setup';

const benefitCase = buildHearingsCaseDetailsMock({ jurisdictionId: 'SSCS', caseTypeId: 'Benefit' });
const workAllocationTabs = [
  { id: 'ccdTasks', label: 'Tasks', launcher: 'TaskLauncher' },
  { id: 'ccdRoles', label: 'Roles and access', launcher: 'RolesLauncher' },
];

test.describe('Work Allocation case tabs', { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  test('hides SSCS case tabs when only IA is enabled for Work Allocation', async ({ page, caseDetailsPage }) => {
    await applySessionCookies(page, workFiltersUserIdentifier);
    await setupPlatformServicesCaseListRoutes(page, {
      roles: ['caseworker-sscs', 'hmcts-legal-operations'],
      roleAssignmentInfo: [
        {
          jurisdiction: 'SSCS',
          substantive: 'Y',
          roleType: 'ORGANISATION',
          roleCategory: 'LEGAL_OPERATIONS',
          roleName: 'hmcts-legal-operations',
        },
      ],
    });

    const caseDataPath = `/data/internal/cases/${benefitCase.case_id}`;
    const [summaryTab] = benefitCase.tabs;
    const [summaryField] = summaryTab.fields;
    await page.route(
      (url) => url.pathname === caseDataPath,
      (route) =>
        route.fulfill({
          json: {
            ...benefitCase,
            tabs: [
              summaryTab,
              ...workAllocationTabs.map(({ id, label, launcher }, index) => ({
                id,
                label,
                order: index + 2,
                fields: [
                  {
                    ...summaryField,
                    id: launcher,
                    label,
                    value: null,
                    field_type: { ...summaryField.field_type, id: launcher, type: launcher },
                  },
                ],
              })),
            ],
          },
        })
    );

    const supportedJurisdictionsPath = '/api/wa-supported-jurisdiction/get';
    let sendConfiguration!: () => void;
    const configurationReady = new Promise<void>((resolve) => {
      sendConfiguration = resolve;
    });
    await page.route(
      (url) => url.pathname === supportedJurisdictionsPath,
      async (route) => {
        await configurationReady;
        await route.fulfill({ json: ['IA'] });
      }
    );

    const casePath = caseDetailsUrl('SSCS', 'Benefit', benefitCase.case_id);
    try {
      await page.goto(`${casePath}#Case%20summary`, { waitUntil: 'commit' });
      await expect(page).toHaveURL((url) => url.pathname === casePath);
      await expect(caseDetailsPage.caseSummaryHeading).toHaveText('Case information');

      // CCD supplies both tabs. Seeing them first makes their removal evidence that the viewer applied the WA response.
      for (const { label } of workAllocationTabs) {
        await expect(caseDetailsPage.tabList.getByRole('tab', { name: label, exact: true })).toBeVisible();
      }
      const configurationResponse = page.waitForResponse(
        (response) => new URL(response.url()).pathname === supportedJurisdictionsPath && response.ok()
      );
      sendConfiguration();
      expect(await (await configurationResponse).json()).toEqual(['IA']);
    } finally {
      sendConfiguration();
    }

    for (const { label } of workAllocationTabs) {
      await expect(caseDetailsPage.tabList.getByRole('tab', { name: label, exact: true })).toHaveCount(0);
    }
    await expect(caseDetailsPage.caseSummaryHeading).toHaveText('Case information');
  });
});
