import { expect, test } from '../../../E2E/fixtures';
import { caseDetailsUrl, hearingManagerRoles } from '../../helpers/hearingJourneySetup.helper';
import { setupHearingsMockRoutes } from '../../helpers/hearingsMockRoutes.helper';
import {
  buildHearingsCaseDetailsMock,
  HEARINGS_CASE_REFERENCE,
  HEARINGS_WA_SUPPORTED_JURISDICTIONS,
  LISTED_HEARING_SCENARIO,
} from '../../mocks/hearings.mock';

test(
  'preserves the CCD order for Hearings, Roles and access, and Tasks after refresh',
  { tag: ['@integration', '@integration-case-viewer-mock-session'] },
  async ({ page }) => {
    await setupHearingsMockRoutes(page, { userRoles: hearingManagerRoles, hearings: [LISTED_HEARING_SCENARIO] });
    const candidateCase = buildHearingsCaseDetailsMock();
    const summary = candidateCase.tabs[0];
    const configuredTabs = [
      { id: 'configuredHearings', label: 'Hearings', launcher: 'HearingsLauncher' },
      { id: 'configuredRoles', label: 'Roles and access', launcher: 'RolesLauncher' },
      { id: 'configuredTasks', label: 'Tasks', launcher: 'TaskLauncher' },
    ];
    candidateCase.tabs.push(
      ...configuredTabs.map(({ id, label, launcher }, index) => ({
        id,
        label,
        order: index + 2,
        fields: [{ ...summary.fields[0], id: launcher }],
      }))
    );
    await page.route(`**/data/internal/cases/${HEARINGS_CASE_REFERENCE}`, (route) => route.fulfill({ json: candidateCase }));
    let jurisdictionRequests = 0;
    await page.route('**/api/wa-supported-jurisdiction/get*', async (route) => {
      jurisdictionRequests += 1;
      await route.fulfill({ json: HEARINGS_WA_SUPPORTED_JURISDICTIONS });
    });

    const tabs = page.getByRole('tablist').getByRole('tab');
    const expectedOrder = ['Case summary', 'Hearings', 'Roles and access', 'Tasks'];
    await page.goto(caseDetailsUrl());
    await expect(tabs).toHaveText(expectedOrder);
    expect(jurisdictionRequests).toBeGreaterThan(0);
    const coldRequestCount = jurisdictionRequests;

    await page.reload();
    await expect(tabs).toHaveText(expectedOrder);
    expect(jurisdictionRequests).toBe(coldRequestCount);
  }
);
