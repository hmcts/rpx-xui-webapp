import { baseConfig } from '../../../../api/configuration/menuConfigs/base-config';
import { expect, test } from '../../../E2E/fixtures';
import { setupPlatformServicesCaseListRoutes } from '../../helpers/platformServicesMockRoutes.helper';
import { buildXuiAppShellEnvironmentConfigMock } from '../../helpers/xuiAppShellMockRoutes.helper';

test.describe('work allocation navigation for Enforcement', { tag: ['@integration', '@integration-platform-services'] }, () => {
  for (const { jurisdiction, canAccessMyWork } of [
    { jurisdiction: 'CIVIL', canAccessMyWork: true },
    { jurisdiction: 'PROBATE', canAccessMyWork: false },
  ]) {
    test(`applies the work allocation jurisdiction gate to an Enforcement assignment in ${jurisdiction}`, async ({
      caseListPage,
      page,
    }) => {
      await setupPlatformServicesCaseListRoutes(page, {
        userId: 'enforcement-test-user',
        roles: ['caseworker-civil'],
        roleCategory: 'ENFORCEMENT',
        roleAssignmentInfo: [
          {
            roleName: 'caseworker-civil',
            roleCategory: 'ENFORCEMENT',
            roleType: 'ORGANISATION',
            jurisdiction,
            substantive: 'Y',
          },
        ],
      });
      await page.route(/\/external\/config\/ui(?:\/|\?|$)/, (route) =>
        route.fulfill({ json: buildXuiAppShellEnvironmentConfigMock({ headerConfig: baseConfig }) })
      );
      await page.route('**/api/wa-supported-jurisdiction/get*', (route) => route.fulfill({ json: ['CIVIL'] }));

      await caseListPage.navigateTo();
      await expect(caseListPage.exuiHeader.header).toBeVisible();
      const myWork = page.getByRole('link', { name: 'My work', exact: true });
      if (canAccessMyWork) {
        await expect(myWork).toHaveAttribute('href', '/work/my-work/list');
      } else {
        await expect(myWork).toHaveCount(0);
      }
    });
  }
});
