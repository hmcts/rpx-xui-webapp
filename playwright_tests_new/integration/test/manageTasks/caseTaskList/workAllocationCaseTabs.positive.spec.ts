import { expect, test } from '../../../../E2E/fixtures';
import {
  holdWaConfiguration,
  mockWorkAllocationCase,
  openCaseSummary,
  workAllocationTab,
  workAllocationTabs,
} from './workAllocationCaseTabs.setup';

test.describe('Supported Work Allocation case tabs', { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  test('shows usable Tasks and Roles and access on an IA case with IA-only support', async ({ page, caseDetailsPage }) => {
    const casePath = await mockWorkAllocationCase(page, {
      jurisdiction: 'IA',
      caseType: 'Asylum',
      assignments: ['IA'],
      suppliedTabs: [],
    });
    const config = await holdWaConfiguration(page, ['IA']);
    try {
      await openCaseSummary(page, caseDetailsPage, casePath);
      await config.deliver();
      for (const { label } of workAllocationTabs) {
        const tab = workAllocationTab(caseDetailsPage, label);
        await expect(tab).toBeVisible();
        await tab.click({ trial: true });
      }
    } finally {
      config.release();
    }
  });

  test('shows each tab once when SSCS is enabled and CCD supplies Tasks', async ({ page, caseDetailsPage }) => {
    const casePath = await mockWorkAllocationCase(page, {
      jurisdiction: 'SSCS',
      caseType: 'Benefit',
      assignments: ['SSCS'],
      suppliedTabs: [workAllocationTabs[0]],
    });
    const config = await holdWaConfiguration(page, ['IA', 'SSCS']);
    try {
      await openCaseSummary(page, caseDetailsPage, casePath);
      const tasks = workAllocationTab(caseDetailsPage, 'Tasks');
      const roles = workAllocationTab(caseDetailsPage, 'Roles and access');
      await expect(tasks).toBeVisible();
      await expect(roles).toHaveCount(0);
      await config.deliver();
      await expect(roles).toBeVisible();
      await expect(tasks).toHaveCount(1);
      await expect(roles).toHaveCount(1);
      await tasks.click({ trial: true });
      await roles.click({ trial: true });
    } finally {
      config.release();
    }
  });
});
