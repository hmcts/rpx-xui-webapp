import { expect, test } from '../../../../E2E/fixtures';
import {
  holdWaConfiguration,
  mockWorkAllocationCase,
  openCaseSummary,
  workAllocationTab,
  workAllocationTabs,
} from './workAllocationCaseTabs.setup';

const scenarios = [
  { name: 'only IA is enabled', assignments: ['SSCS'], services: ['IA'], status: 200 },
  {
    name: 'the user has both IA and SSCS assignments but only IA is enabled',
    assignments: ['IA', 'SSCS'],
    services: ['IA'],
    status: 200,
  },
  { name: 'no services are enabled', assignments: ['SSCS'], services: [], status: 200 },
  { name: 'the supported-service lookup fails', assignments: ['SSCS'], services: [], status: 503 },
] satisfies { name: string; assignments: ('IA' | 'SSCS')[]; services: string[]; status: number }[];

test.describe('Unsupported Work Allocation case tabs', { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  for (const scenario of scenarios) {
    test(`hides the SSCS case tabs when ${scenario.name}`, async ({ page, caseDetailsPage }) => {
      const casePath = await mockWorkAllocationCase(page, {
        jurisdiction: 'SSCS',
        caseType: 'Benefit',
        assignments: scenario.assignments,
        suppliedTabs: workAllocationTabs,
      });
      const config = await holdWaConfiguration(page, scenario.services, scenario.status);
      try {
        await openCaseSummary(page, caseDetailsPage, casePath);
        // The viewer must remove tabs that CCD rendered, even if the header shares the same lookup.
        for (const { label } of workAllocationTabs) {
          await expect(workAllocationTab(caseDetailsPage, label)).toBeVisible();
        }

        await config.deliver();
        for (const { label } of workAllocationTabs) {
          await expect(workAllocationTab(caseDetailsPage, label)).toHaveCount(0);
        }
        await expect(caseDetailsPage.caseSummaryHeading).toBeVisible();

        if (scenario.assignments.length === 1 && scenario.services.length === 1) {
          await expect.poll(config.cache).toEqual(['IA']);
          const requestsBeforeReload = config.requests();
          await page.reload({ waitUntil: 'commit' });
          await expect(caseDetailsPage.caseSummaryHeading).toBeVisible();
          for (const { label } of workAllocationTabs) {
            await expect(workAllocationTab(caseDetailsPage, label)).toHaveCount(0);
          }
          expect(config.requests()).toBe(requestsBeforeReload);
        }
      } finally {
        config.release();
      }
    });
  }
});
