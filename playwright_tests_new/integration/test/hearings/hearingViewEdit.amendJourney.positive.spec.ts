import { expect, test } from '../../../E2E/fixtures';
import { createRequire } from 'node:module';
import { HEARINGS_LISTED_HEARING_ID, LISTED_HEARING_SCENARIO } from '../../mocks/hearings.mock';
import { HEARING_MANAGER_CR84_ON_USER, hearingManagerRoles, openHearingsTab } from '../../helpers';

const require = createRequire(import.meta.url);
const SHV_SCR_1 = require('../../mocks/fixtures/hearings/mock_SHV_SCR_1.json');

test.describe(
  `Hearings CR84 amend journey as ${HEARING_MANAGER_CR84_ON_USER}`,
  { tag: ['@integration', '@integration-hearings'] },
  () => {
    test('clears only the reviewed section action-needed label after the user continues', async ({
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

      await hearingViewEditSummaryPage.rowChangeButton('Reasonable adjustments').click();
      await expect(page).toHaveURL(/\/hearings\/request\/hearing-requirements/);
      await expect(page.getByRole('heading', { name: /^hearing requirements$/i })).toBeVisible();
      await page.getByRole('button', { name: /^continue$/i }).click();

      await hearingViewEditSummaryPage.waitForReady();
      await expect(hearingViewEditSummaryPage.sectionTag('Hearing requirements', 'ACTION NEEDED')).toHaveCount(0);
      await expect(
        hearingViewEditSummaryPage.sectionTag('Length, date and priority level of hearing', 'ACTION NEEDED')
      ).toBeVisible();
    });
  }
);
