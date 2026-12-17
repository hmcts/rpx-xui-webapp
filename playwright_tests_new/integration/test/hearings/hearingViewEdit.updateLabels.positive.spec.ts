import { expect, test } from '../../../E2E/fixtures';
import { createRequire } from 'node:module';
import { HEARINGS_LISTED_HEARING_ID, LISTED_HEARING_SCENARIO } from '../../mocks/hearings.mock';
import { HEARING_MANAGER_CR84_ON_USER, hearingManagerRoles, openHearingsTab } from '../../helpers';

const require = createRequire(import.meta.url);
const SHV_SCR_1 = require('../../mocks/fixtures/hearings/mock_SHV_SCR_1.json');

test.describe(
  `Hearings semi/automatic update labels as ${HEARING_MANAGER_CR84_ON_USER}`,
  { tag: ['@integration', '@integration-hearings'] },
  () => {
    test('shows action-needed labels on impacted sections before manual acceptance', async ({
      page,
      caseDetailsPage,
      hearingsTabPage,
      hearingViewEditSummaryPage,
      hearingViewSummaryPage,
    }) => {
      await openHearingsTab(page, caseDetailsPage, {
        userIdentifier: HEARING_MANAGER_CR84_ON_USER,
        routeConfig: {
          userRoles: hearingManagerRoles,
          hearings: [LISTED_HEARING_SCENARIO],
          summaryHearing: LISTED_HEARING_SCENARIO,
          hearingsApiOverrides: {
            loadServiceHearingValues: {
              body: SHV_SCR_1,
            },
          },
        },
      });

      await hearingsTabPage.waitForReady(HEARINGS_LISTED_HEARING_ID);
      await hearingsTabPage.openViewDetails(HEARINGS_LISTED_HEARING_ID);
      await hearingViewSummaryPage.waitForReady();
      await hearingViewSummaryPage.editHearingButton.click();

      await hearingViewEditSummaryPage.waitForReady();
      await expect(hearingViewEditSummaryPage.sectionTag('Hearing requirements', 'ACTION NEEDED')).toBeVisible();
      await expect(
        hearingViewEditSummaryPage.sectionTag('Length, date and priority level of hearing', 'ACTION NEEDED')
      ).toBeVisible();
      await expect(hearingViewEditSummaryPage.rowChangeButton('Enter any additional instructions for the hearing')).toBeVisible();
      await expect(hearingViewEditSummaryPage.rowValue('Case internal name')).toContainText(
        '1234567812345678 update case internal name'
      );
      await expect(hearingViewEditSummaryPage.rowTag('Case internal name', 'AMENDED')).toBeVisible();
      await expect(hearingViewEditSummaryPage.rowValue('Private hearing required')).toContainText('Yes');
      await expect(hearingViewEditSummaryPage.rowTag('Private hearing required', 'AMENDED')).toBeVisible();
    });
  }
);
