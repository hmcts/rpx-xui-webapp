import { createHash } from 'node:crypto';
import { expect, test } from '../../../E2E/fixtures';
import { myAccessRoutePattern, myCasesRoutePattern, setupCaseListMocks, setupManageTasksBaseRoutes } from '../../helpers';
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
  { name: 'removes SSCS from a mixed saved filter', saved: ['services_all', 'IA', 'SSCS'], enabled: ['IA'] },
  { name: 'uses eligible defaults when every saved service is retired', saved: ['SSCS'], enabled: ['IA'] },
  { name: 'redirects to Case list without searching when no services are enabled', saved: ['SSCS'], enabled: [] },
  { name: 'redirects an AM-only user without a supported assignment', saved: ['SSCS'], enabled: ['IA'], deniedAMRole: true },
  {
    name: 'preserves access for an admitted IDAM user without a supported assignment',
    saved: ['IA', 'SSCS'],
    enabled: ['IA'],
    idamRole: true,
  },
  {
    name: 'keeps My Work open without searching from a retired-only IDAM selection',
    saved: ['SSCS'],
    enabled: ['IA', 'CIVIL'],
    idamRole: true,
    noSavedServiceSurvives: true,
  },
  {
    name: 'searches after a completed booking while the assigned-task lookup is stalled',
    saved: ['IA', 'SSCS'],
    enabled: ['IA'],
    completedBooking: true,
  },
];

const assignments = ['IA', 'SSCS'].map((jurisdiction) => ({
  jurisdiction,
  substantive: 'Y',
  roleType: 'ORGANISATION',
  roleCategory: 'LEGAL_OPERATIONS',
  roleName: 'hmcts-legal-operations',
  baseLocation: '765324',
}));
const savedLocation = workFiltersDefaultLocations[1];
const savedWorkType = 'hearing_work';
const roles = ['caseworker-ia', 'caseworker-sscs', 'hmcts-legal-operations'];

test.describe('First My Work search after restoring a filter', { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  for (const scenario of rollbackStates) {
    for (const target of routes) {
      test(`${target.view} ${scenario.name}`, async ({ page, taskListPage }) => {
        const targetURL = process.env.EXUI_BASE_URL ?? process.env.TEST_URL;
        const hostname = targetURL ? new URL(targetURL).hostname : '';
        const userRoles = scenario.idamRole ? ['hmcts-admin'] : roles;
        const roleAssignments =
          scenario.idamRole || scenario.deniedAMRole
            ? assignments.filter(({ jurisdiction }) => jurisdiction === 'SSCS')
            : assignments;
        const userId = ['localhost', '127.0.0.1'].includes(hostname)
          ? workFiltersUserId
          : await setupWorkFiltersUser(page, { roles: userRoles, roleAssignments });
        const exercisesReload = target.view === 'MyTasks' && scenario.saved.includes('services_all');
        let releaseAssignedTasks: (() => void) | undefined;
        let assignedTaskLookupStarted = false;
        const assignedTasks =
          exercisesReload || scenario.completedBooking
            ? new Promise<void>((resolve) => {
                releaseAssignedTasks = resolve;
              })
            : undefined;
        const requests: SearchPayload[] = [];
        let myAccessSearches = 0;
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
          user: { userId, roles: userRoles, roleAssignments, replaceRoleAssignments: true },
          taskListHandler: async (route) => {
            const request = route.request().postDataJSON() as SearchPayload;
            // The assigned-task lookup has the same view but no refined flag.
            if (typeof request.refined === 'boolean') {
              requests.push(request);
            } else {
              assignedTaskLookupStarted = true;
              await assignedTasks;
            }
            await route.fulfill({ json: tasksResponse });
          },
        });
        await page.route(myCasesRoutePattern, async (route) => {
          requests.push(route.request().postDataJSON() as SearchPayload);
          await route.fulfill({ json: buildMyCasesMock() });
        });
        await page.route(myAccessRoutePattern, async (route) => {
          myAccessSearches += 1;
          await route.fulfill({ json: buildMyCasesMock() });
        });
        await page.route(/\/api\/configuration\?configurationKey=termsAndConditionsEnabled(?:&|$)/, (route) =>
          route.fulfill({ json: false })
        );
        await page.route('**/api/monitoring-tools*', (route) => route.fulfill({ json: [] }));
        await page.route('**/api/locations/getLocationsById*', (route) => route.fulfill({ json: workFiltersDefaultLocations }));
        const ownerHash = createHash('sha256').update(`exui-filter-owner:${userId}`).digest('hex');
        const savedSetting = {
          id: 'my-work-filter',
          ownerHash,
          fields: [
            { name: 'services', value: scenario.saved },
            { name: 'locations', value: [savedLocation] },
            { name: 'types-of-work', value: [savedWorkType] },
          ],
        };
        await page.addInitScript(
          ({ setting, completedBooking, bookingLocation }) => {
            const seedKey = 'work-filter-rollback-seeded';
            if (!sessionStorage.getItem(seedKey)) {
              localStorage.setItem(setting.id, JSON.stringify(setting));
              sessionStorage.setItem(seedKey, 'true');
              if (completedBooking) {
                const bookingHandoffId = 'completed-work-filter-booking';
                sessionStorage.setItem('booking-filter-applied:' + bookingHandoffId, 'true');
                history.replaceState({ ...history.state, location: { ids: [bookingLocation] }, bookingHandoffId }, '');
              }
            }
          },
          {
            setting: savedSetting,
            completedBooking: scenario.completedBooking,
            bookingLocation: workFiltersDefaultLocations[0].epimms_id,
          }
        );

        if (scenario.noSavedServiceSurvives) {
          await page.clock.install();
        }
        await page.goto(target.path, { waitUntil: 'commit' });
        if (scenario.enabled.length === 0 || scenario.deniedAMRole) {
          await expect(page).toHaveURL((url) => url.pathname === '/cases');
          await expect(page.getByRole('heading', { name: 'Case list', exact: true })).toBeVisible();
          expect(requests).toHaveLength(0);
          return;
        }

        if (scenario.noSavedServiceSurvives) {
          const unavailable = page.getByText('Your saved services are no longer available for Work Allocation.', { exact: true });
          await expect.poll(async () => requests.length > 0 || (await unavailable.isVisible())).toBe(true);
          expect(requests).toHaveLength(0);
          await expect(unavailable).toBeVisible();
          await expect(page).toHaveURL((url) => url.pathname === target.path);
          await expect.poll(() => assignedTaskLookupStarted).toBe(true);
          // Advance past the initial task-list debounce before checking for an unintended search.
          await page.clock.runFor(250);
          expect(requests).toHaveLength(0);

          if (target.view === 'MyCases') {
            await page.getByRole('link', { name: /^My access/ }).click();
            await expect.poll(() => myAccessSearches).toBe(1);
            await expect(unavailable).toBeHidden();
            await page.reload({ waitUntil: 'domcontentloaded' });
            await expect.poll(() => myAccessSearches).toBe(2);
            await expect(unavailable).toBeHidden();
            await page.getByRole('link', { name: 'My cases', exact: true }).click();
            await expect(unavailable).toBeVisible();
          }

          await expect(page.getByRole('button', { name: /work filter/ })).toHaveCount(0);
          await page.reload({ waitUntil: 'domcontentloaded' });
          await expect(unavailable).toBeVisible();
          await page.clock.runFor(250);
          expect(requests).toHaveLength(0);
          expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), savedSetting.id)).toEqual(
            savedSetting
          );
          return;
        }

        try {
          await expect(page).toHaveURL((url) => url.pathname === target.path);
          if (scenario.completedBooking) {
            await expect.poll(() => assignedTaskLookupStarted).toBe(true);
          }
          await expect.poll(() => requests.length).toBeGreaterThan(0);
        } finally {
          releaseAssignedTasks?.();
        }
        expect(requests[0].view).toBe(target.view);
        const parameters = requests[0].searchRequest?.search_parameters ?? [];
        expect(parameters.find(({ key }) => key === target.serviceKey)?.values).toEqual(['IA']);
        expect(parameters.find(({ key }) => key === target.locationKey)?.values).toEqual([savedLocation.epimms_id]);
        if (target.view !== 'MyCases') {
          expect(parameters.find(({ key }) => key === 'work_type')?.values).toEqual([savedWorkType]);
        }

        if (scenario.idamRole) {
          await taskListPage.openFilterPanel();
          await expect(page.getByRole('checkbox', { name: 'Select all', exact: true })).toHaveCount(0);
        }

        if (exercisesReload) {
          const iaOption = await taskListPage.waitForServiceFilterOptionVisible('Immigration and Asylum');
          await expect(iaOption).toBeChecked();
          await expect(page.getByRole('checkbox', { name: 'Social security and child support' })).toHaveCount(0);
          const savedPreference = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), savedSetting.id);
          expect(await savedPreference()).toEqual(savedSetting);

          await page.getByRole('link', { name: 'My cases', exact: true }).click();
          await expect.poll(() => requests.find(({ view }) => view === 'MyCases')).toBeDefined();
          const firstCasesSearch = requests.find(({ view }) => view === 'MyCases');
          expect(firstCasesSearch?.searchRequest?.search_parameters).toEqual(
            expect.arrayContaining([
              { key: 'services', operator: 'IN', values: ['IA'] },
              { key: 'locations', operator: 'IN', values: [savedLocation.epimms_id] },
            ])
          );

          requests.length = 0;
          await page.reload({ waitUntil: 'commit' });
          await expect.poll(() => requests.length).toBeGreaterThan(0);
          expect(requests[0]).toEqual(firstCasesSearch);
          expect(await savedPreference()).toEqual(savedSetting);
        }
      });
    }
  }
});
