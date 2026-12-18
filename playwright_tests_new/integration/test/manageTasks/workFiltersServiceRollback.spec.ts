import { createHash } from 'node:crypto';
import { expect, test } from '../../../E2E/fixtures';
import { myCasesRoutePattern, setupCaseListMocks, setupManageTasksBaseRoutes } from '../../helpers';
import { buildCaseListJurisdictionsMock, buildCaseListMock } from '../../mocks/caseList.mock';
import { buildMyCasesMock } from '../../mocks/myCases.mock';
import { buildTaskListMock, myActionsList } from '../../mocks/taskList.mock';
import { setupWorkFiltersUser, workFiltersDefaultLocations, workFiltersUserId } from './workFilters.setup';

type SearchPayload = {
  view?: string;
  refined?: boolean;
  searchRequest?: { search_parameters?: { key: string; values?: string[] }[] };
};

const routes = [
  { path: '/work/my-work/list', view: 'MyTasks', serviceKey: 'jurisdiction', locationKey: 'location' },
  { path: '/work/my-work/available', view: 'AvailableTasks', serviceKey: 'jurisdiction', locationKey: 'location' },
  { path: '/work/my-work/my-cases', view: 'MyCases', serviceKey: 'services', locationKey: 'locations' },
];

const rollbackStates = [
  { name: 'keeps the same-owner IA filter on the first list search', saved: ['IA'], enabled: ['IA'] },
  { name: 'redirects to Case list without searching when no services are enabled', saved: ['SSCS'], enabled: [] },
];

const assignments = ['IA', 'SSCS'].map((jurisdiction) => ({
  jurisdiction,
  substantive: 'Y',
  roleType: 'ORGANISATION',
  roleCategory: 'LEGAL_OPERATIONS',
  roleName: 'hmcts-legal-operations',
  baseLocation: '765324',
}));
const roles = ['caseworker-ia', 'caseworker-sscs', 'hmcts-legal-operations'];

test.describe('First My Work search after restoring a filter', { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  for (const scenario of rollbackStates) {
    for (const target of routes) {
      test(`${target.view} ${scenario.name}`, async ({ page }) => {
        const targetURL = process.env.EXUI_BASE_URL ?? process.env.TEST_URL;
        const hostname = targetURL ? new URL(targetURL).hostname : '';
        const userId = ['localhost', '127.0.0.1'].includes(hostname)
          ? workFiltersUserId
          : await setupWorkFiltersUser(page, { roles, roleAssignments: assignments });
        const requests: SearchPayload[] = [];
        const tasksResponse = buildTaskListMock(2, workFiltersUserId, myActionsList);
        await setupCaseListMocks(page, {
          jurisdictions: buildCaseListJurisdictionsMock(),
          searchResponse: buildCaseListMock(2),
        });
        await setupManageTasksBaseRoutes(page, {
          supportedJurisdictions: scenario.enabled,
          supportedJurisdictionDetails: scenario.enabled.map((serviceId) => ({
            serviceId,
            serviceName: 'Immigration and Asylum',
          })),
          user: { userId, roles, roleAssignments: assignments, replaceRoleAssignments: true },
          taskListHandler: async (route) => {
            const request = route.request().postDataJSON() as SearchPayload;
            // The assigned-task lookup has the same view but no refined flag.
            if (typeof request.refined === 'boolean' && (scenario.enabled.length === 0 || request.view === target.view)) {
              requests.push(request);
            }
            await route.fulfill({ json: tasksResponse });
          },
        });
        await page.route(myCasesRoutePattern, async (route) => {
          if (scenario.enabled.length === 0 || target.view === 'MyCases') {
            requests.push(route.request().postDataJSON() as SearchPayload);
          }
          await route.fulfill({ json: buildMyCasesMock() });
        });
        await page.route(/\/api\/configuration\?configurationKey=termsAndConditionsEnabled(?:&|$)/, (route) =>
          route.fulfill({ json: false })
        );
        await page.route('**/api/monitoring-tools*', (route) => route.fulfill({ json: [] }));
        await page.route('**/api/locations/getLocationsById*', (route) => route.fulfill({ json: workFiltersDefaultLocations }));
        const ownerHash = createHash('sha256').update(`exui-filter-owner:${userId}`).digest('hex');
        await page.addInitScript(
          ({ services, owner }) => {
            const key = 'my-work-filter';
            localStorage.setItem(
              key,
              JSON.stringify({
                id: key,
                ownerHash: owner,
                fields: [
                  { name: 'services', value: services },
                  { name: 'locations', value: [{ epimms_id: '765324' }] },
                ],
              })
            );
          },
          { services: scenario.saved, owner: ownerHash }
        );

        await page.goto(target.path, { waitUntil: 'commit' });
        if (scenario.enabled.length === 0) {
          await expect(page).toHaveURL((url) => url.pathname === '/cases');
          await expect(page.getByRole('heading', { name: 'Case list', exact: true })).toBeVisible();
          expect(requests).toHaveLength(0);
          return;
        }

        await expect.poll(() => requests.length).toBeGreaterThan(0);
        await expect(page).toHaveURL((url) => url.pathname === target.path);
        const parameters = requests[0].searchRequest?.search_parameters ?? [];
        expect(parameters.find(({ key }) => key === target.serviceKey)?.values).toEqual(['IA']);
        expect(parameters.find(({ key }) => key === target.locationKey)?.values).toContain('765324');
      });
    }
  }
});
