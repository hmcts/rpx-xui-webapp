import { expect, test } from '../../../E2E/fixtures';
import { StaffAdministrationPage } from '../../../E2E/page-objects/pages/exui/staffAdministration.po';
import { setupGlobalSearchMockRoutes } from '../../helpers/caseSearchMockRoutes.helper';
import { setupManageTasksBaseRoutes } from '../../helpers/manageTasksMockRoutes.helper';
import { setupMigrationVisualRoutes } from '../../helpers/migrationVisualRoutes.helper';
import { setupStaffAdministrationMockRoutes } from '../../helpers/staffAdministrationMockRoutes.helper';
import { buildMigrationNavigationSearch } from '../../mocks/migrationNavigation.mock';
import { staffFilterOptions } from '../../mocks/staffAdministration.mock';

test.describe('Service choices', { tag: ['@integration', '@integration-platform-services'] }, () => {
  test('Search displays the service label with its service ID', async ({ page, globalSearchPage }) => {
    const search = buildMigrationNavigationSearch();
    await setupManageTasksBaseRoutes(page);
    await setupGlobalSearchMockRoutes(page, {
      ...search,
      waSupportedJurisdictions: ['IA'],
      searchResultsHandler: (route) => route.fulfill({ json: search.results }),
    });

    await page.goto('/search');
    await expect(globalSearchPage.servicesOption.getByRole('option', { name: 'Immigration and Asylum' })).toHaveAttribute(
      'value',
      'IA'
    );
  });

  test('Staff Admin gives each configured service a selectable control', async ({ page }) => {
    await setupMigrationVisualRoutes(page, ['staff-admin']);
    await setupStaffAdministrationMockRoutes(page);
    const staff = new StaffAdministrationPage(page);

    await page.goto('/staff');
    await staff.addUserButton.click();
    await expect(staff.addUserHeading).toBeVisible();
    for (const service of staffFilterOptions.services) {
      await expect(page.getByRole('checkbox', { name: service.service_description, exact: true })).toBeEnabled();
    }
  });
});
