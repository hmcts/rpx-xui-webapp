import { baseConfig } from '../../../../api/configuration/menuConfigs/base-config';
import { expect, test } from '../../../E2E/fixtures';
import { setupPlatformServicesCaseListRoutes } from '../../helpers/platformServicesMockRoutes.helper';
import { setupRolesAndAccessMockRoutes } from '../../helpers/rolesAndAccessMockRoutes.helper';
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
      const menu = page.getByRole('navigation', { name: 'Primary navigation' });
      await expect(menu.getByRole('link', { name: 'Create case', exact: true })).toBeVisible();
      const myWork = menu.getByRole('link', { name: 'My work', exact: true });
      if (canAccessMyWork) {
        await expect(myWork).toHaveAttribute('href', '/work/my-work/list');
      } else {
        await expect(myWork).toHaveCount(0);
      }
    });
  }
});

test(
  'shows the named Enforcement assignment before Exclusions on case details',
  { tag: ['@integration', '@integration-platform-services'] },
  async ({ page, caseDetailsPage }) => {
    const caseId = '1000000000000200';
    await setupRolesAndAccessMockRoutes(page, { caseId, isCaseAllocator: false });
    await page.route('**/api/role-access/roles/post*', (route) =>
      route.fulfill({
        json: [
          {
            id: 'enforcement-assignment',
            actorId: 'enforcement-test-user',
            name: 'Alex Example',
            roleName: 'Bailiff',
            roleCategory: 'ENFORCEMENT',
            start: '2026-01-11T12:00:00.000Z',
            end: '2026-02-11T12:00:00.000Z',
            actions: [],
          },
        ],
      })
    );

    await caseDetailsPage.openRolesAndAccessTab(caseId);
    const section = page.locator('exui-role-access-section').filter({
      has: page.getByRole('heading', { name: 'Enforcement', exact: true }),
    });
    const assignment = section.getByRole('row', { name: /Alex Example/ });
    await expect(assignment.getByRole('cell', { name: 'Bailiff' })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Allocate an enforcement role' })).toHaveCount(0);
    const headings = page.getByRole('heading', { level: 2, name: /^(Enforcement|Exclusions)$/ });
    await expect(headings).toHaveText(['Enforcement', 'Exclusions']);
  }
);
