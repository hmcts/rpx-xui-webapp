import type { Page } from '@playwright/test';
import type { CaseDetailsPage } from '../../../../E2E/page-objects/pages/exui/caseDetails.po';
import { expect } from '../../../../E2E/fixtures';
import { applySessionCookies, caseDetailsUrl, setupPlatformServicesCaseListRoutes } from '../../../helpers';
import { buildHearingsCaseDetailsMock } from '../../../mocks/hearings.mock';
import { workFiltersUserIdentifier } from '../workFilters.setup';

const supportedJurisdictionsPath = '/api/wa-supported-jurisdiction/get';
const supportedJurisdictionsCacheKey = 'waSupportedJurisdictions_cache';

export const workAllocationTabs = [
  { id: 'ccdTasks', label: 'Tasks', launcher: 'TaskLauncher' },
  { id: 'ccdRoles', label: 'Roles and access', launcher: 'RolesLauncher' },
] as const;

export const workAllocationTab = (caseDetailsPage: CaseDetailsPage, label: string) =>
  caseDetailsPage.tabList.getByRole('tab', { name: new RegExp(`^${label}(?:,|$)`) });

type CaseTabsOptions = {
  jurisdiction: 'IA' | 'SSCS';
  caseType: 'Asylum' | 'Benefit';
  assignments: ('IA' | 'SSCS')[];
  suppliedTabs: readonly (typeof workAllocationTabs)[number][];
};

export async function mockWorkAllocationCase(page: Page, options: CaseTabsOptions): Promise<string> {
  const target = process.env.EXUI_BASE_URL ?? process.env.TEST_URL;
  const hostname = target ? new URL(target).hostname : '';
  const local = hostname === 'localhost' || hostname === '127.0.0.1';
  if (!local) {
    await applySessionCookies(page, workFiltersUserIdentifier);
  }
  await setupPlatformServicesCaseListRoutes(page, {
    roles: [...options.assignments.map((id) => `caseworker-${id.toLowerCase()}`), 'hmcts-legal-operations'],
    roleAssignmentInfo: options.assignments.map((jurisdiction) => ({
      jurisdiction,
      substantive: 'Y',
      roleType: 'ORGANISATION',
      roleCategory: 'LEGAL_OPERATIONS',
      roleName: 'hmcts-legal-operations',
    })),
  });

  if (local) {
    await page.route(/\/api\/configuration\?configurationKey=termsAndConditionsEnabled(?:&|$)/, (route) =>
      route.fulfill({ json: false })
    );
    await page.route('**/api/monitoring-tools*', (route) => route.fulfill({ json: [] }));
    await page.route('**/data/internal/profile*', (route) =>
      route.fulfill({
        json: { user: { idam: { roles: options.assignments.map((id) => `caseworker-${id.toLowerCase()}`) } }, roles: [] },
      })
    );
  }

  const caseDetails = buildHearingsCaseDetailsMock({ jurisdictionId: options.jurisdiction, caseTypeId: options.caseType });
  await page.route(`**/workallocation/case/task/${caseDetails.case_id}*`, (route) => route.fulfill({ json: [] }));
  await page.route('**/api/role-access/roles/post*', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/role-access/exclusions/post*', (route) => route.fulfill({ json: [] }));
  const [summaryTab] = caseDetails.tabs;
  const [summaryField] = summaryTab.fields;
  await page.route(
    (url) => url.pathname === `/data/internal/cases/${caseDetails.case_id}`,
    (route) =>
      route.fulfill({
        json: {
          ...caseDetails,
          tabs: [
            summaryTab,
            ...options.suppliedTabs.map(({ id, label, launcher }, index) => ({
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

  return caseDetailsUrl(options.jurisdiction, options.caseType, caseDetails.case_id);
}

export async function openCaseSummary(page: Page, caseDetailsPage: CaseDetailsPage, casePath: string): Promise<void> {
  await page.goto(`${casePath}#Case%20summary`, { waitUntil: 'commit' });
  await expect(page).toHaveURL((url) => url.pathname === casePath);
  await expect(caseDetailsPage.caseSummaryHeading).toBeVisible();
  await expect(caseDetailsPage.caseSummaryHeading).toHaveText('Case information');
}

export async function holdWaConfiguration(page: Page, services: string[], status = 200) {
  let release!: () => void;
  const responseGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  await page.route(
    (url) => url.pathname === supportedJurisdictionsPath,
    async (route) => {
      requests++;
      await responseGate;
      await route.fulfill({ status, json: status === 200 ? services : { message: 'Service unavailable' } });
    }
  );
  return {
    release,
    requests: () => requests,
    cache: () => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? 'null'), supportedJurisdictionsCacheKey),
    async deliver() {
      const response = page.waitForResponse(
        (candidate) => new URL(candidate.url()).pathname === supportedJurisdictionsPath && candidate.status() === status
      );
      release();
      const result = await response;
      if (status === 200) {
        expect(await result.json()).toEqual(services);
      }
    },
  };
}
