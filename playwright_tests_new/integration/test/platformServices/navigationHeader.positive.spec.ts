import { expect, test } from '../../../E2E/fixtures';
import { platformServicesHeaderScenarios, setupPlatformServicesCaseListRoutes, visibleNavigationTexts } from '../../helpers';

test.describe('platform services header parity', { tag: ['@integration', '@integration-platform-services'] }, () => {
  for (const scenario of platformServicesHeaderScenarios) {
    test(`renders ${scenario.name}`, async ({ caseListPage, page }) => {
      await setupPlatformServicesCaseListRoutes(page, {
        userId: scenario.userIdentifier,
        roles: [...scenario.roles],
        roleCategory: scenario.roleCategory,
        roleAssignmentInfo: scenario.roleAssignmentInfo,
      });

      await caseListPage.navigateTo();
      await expect(caseListPage.exuiHeader.header).toBeVisible();

      const leftNavigationTexts = await visibleNavigationTexts(caseListPage.exuiHeader.primaryNavigationLinks);
      const rightNavigationTexts = await visibleNavigationTexts(caseListPage.exuiHeader.searchNavigationLinks);

      expect(leftNavigationTexts).toEqual(scenario.expectedLeft);
      expect(rightNavigationTexts).toEqual(scenario.expectedRight);

      if (scenario.quickSearchVisible) {
        await expect(caseListPage.quickSearchCaseReferenceInput).toBeVisible();
      } else {
        await expect(caseListPage.quickSearchCaseReferenceInput).toBeHidden();
      }
    });
  }
});
