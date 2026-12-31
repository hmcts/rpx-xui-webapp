import { createHash } from 'node:crypto';
import { expect, test } from '../../../E2E/fixtures';
import { myCasesRoutePattern, setupManageTasksBaseRoutes, setupPlatformServicesCaseListRoutes } from '../../helpers';
import {
  buildWorkFiltersFullLocationResponses,
  buildWorkFiltersLocationSearchRequest,
  buildWorkFiltersLocationSearchResponse,
  type LocationSearchRequest,
  type WorkFiltersLocationSearchRequestBody,
  workFiltersLocationSearchScenarios,
} from '../../mocks/workFiltersLocationSearch.mock';
import { buildMyCasesMock } from '../../mocks/myCases.mock';
import { buildTaskListMock, myActionsList } from '../../mocks/taskList.mock';
import {
  setupWorkFiltersUser,
  workFiltersDefaultLocations,
  workFiltersLocationSearchSupportedJurisdictionDetails,
  workFiltersLocationSearchSupportedJurisdictions,
  workFiltersSupportedJurisdictionDetails,
  workFiltersSupportedJurisdictions,
  workFiltersUserId,
  workFiltersUserIdentifier,
  warmWorkFiltersSession,
} from './workFilters.setup';

type SearchParameter = {
  key?: string;
  values?: string[];
};

type SearchRequestPayload = {
  searchRequest?: {
    search_parameters?: SearchParameter[];
  };
  view?: string;
};

const getSearchParameterValues = (request: SearchRequestPayload, key: string): string[] =>
  request.searchRequest?.search_parameters?.find((parameter) => parameter.key === key)?.values ?? [];

const hasExactSearchParameterValues = (request: SearchRequestPayload, key: string, expectedValues: string[]): boolean => {
  const actualValues = getSearchParameterValues(request, key);
  return (
    actualValues.length === expectedValues.length && expectedValues.every((expectedValue) => actualValues.includes(expectedValue))
  );
};

const WORK_FILTERS_SESSION_BOOTSTRAP_TIMEOUT_MS =
  Number.parseInt(process.env.PW_WORK_FILTERS_SESSION_BOOTSTRAP_TIMEOUT_MS ?? '', 10) || 180_000;
const MY_WORK_FILTER_STORAGE_KEY = 'my-work-filter';

test.beforeAll(async ({ browserName: _browserName }, testInfo) => {
  testInfo.setTimeout(WORK_FILTERS_SESSION_BOOTSTRAP_TIMEOUT_MS);
  await warmWorkFiltersSession();
});

test.describe(`Work filters as ${workFiltersUserIdentifier}`, { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  test('does not show Work Allocation navigation for an SSCS-only user when only IA is enabled', async ({
    caseListPage,
    page,
  }) => {
    await setupPlatformServicesCaseListRoutes(page, {
      roles: ['caseworker-sscs', 'hmcts-legal-operations'],
      roleAssignmentInfo: [
        {
          jurisdiction: 'SSCS',
          substantive: 'Y',
          roleType: 'ORGANISATION',
          roleCategory: 'LEGAL_OPERATIONS',
          roleName: 'hmcts-legal-operations',
        },
      ],
    });
    await page.route('**/api/wa-supported-jurisdiction/get*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(['IA']) })
    );

    const supportedServices = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/wa-supported-jurisdiction/get' && response.ok()
    );
    await caseListPage.navigateTo();
    await supportedServices;
    await expect(caseListPage.exuiHeader.header.getByRole('link', { name: 'Case list' })).toBeVisible();
    await expect(caseListPage.exuiHeader.header.getByRole('link', { name: 'My work' })).toHaveCount(0);
  });

  test('My work offers only services enabled for Work Allocation', async ({ taskListPage, page }) => {
    const roleAssignments = ['IA', 'SSCS'].map((jurisdiction) => ({
      jurisdiction,
      substantive: 'Y',
      roleType: 'ORGANISATION',
      roleCategory: 'LEGAL_OPERATIONS',
      roleName: 'hmcts-legal-operations',
    }));
    const roles = ['caseworker-ia', 'caseworker-sscs', 'hmcts-legal-operations'];

    await setupManageTasksBaseRoutes(page, {
      taskListResponse: buildTaskListMock(6, workFiltersUserId, myActionsList),
      supportedJurisdictions: ['IA'],
      supportedJurisdictionDetails: [{ serviceId: 'IA', serviceName: 'Immigration and Asylum' }],
      user: { replaceRoleAssignments: true, roleAssignments, roles, userId: workFiltersUserId },
    });
    await setupWorkFiltersUser(page, { roles, roleAssignments });

    await taskListPage.gotoAndWaitForTaskRow('checking Work Allocation supported services');
    await expect(
      page.getByRole('navigation', { name: 'Primary navigation', exact: true }).getByRole('link', {
        name: 'My work',
        exact: true,
      })
    ).toBeVisible();
    await expect(await taskListPage.waitForServiceFilterOptionVisible('Immigration and Asylum')).toBeVisible();
    await expect(taskListPage.filterPanel.getByRole('checkbox', { name: /^Social security and child support$/i })).toHaveCount(0);
  });

  test('show and hide work filters across My tasks, Available tasks, and My cases', async ({ taskListPage, page }) => {
    const taskListResponse = buildTaskListMock(6, workFiltersUserId, myActionsList);
    const myCasesResponse = buildMyCasesMock();

    await setupWorkFiltersUser(page);

    await test.step('Mock task and case routes for each My work view', async () => {
      await setupManageTasksBaseRoutes(page, {
        taskListResponse,
        supportedJurisdictions: workFiltersSupportedJurisdictions,
        supportedJurisdictionDetails: workFiltersSupportedJurisdictionDetails,
      });

      await page.route(myCasesRoutePattern, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(myCasesResponse),
        });
      });
    });

    await test.step('My tasks filter opens, shows controls, and hides after apply', async () => {
      await taskListPage.gotoAndWaitForTaskRow('opening My tasks filters');
      await expect(taskListPage.myWorkFilterToggle).toContainText('Show work filter');

      await taskListPage.openFilterPanel();

      await expect(taskListPage.myWorkFilterToggle).toContainText('Hide work filter');
      await taskListPage.expectWorkFilterControls();

      await taskListPage.applyCurrentFilters();

      await expect(taskListPage.filterPanel).toBeHidden();
      await expect(taskListPage.myWorkFilterToggle).toContainText('Show work filter');
    });

    await test.step('Available tasks keeps the same services, location, and work type controls', async () => {
      await taskListPage.clickTaskTabAndWaitForView(
        'Available tasks',
        'AvailableTasks',
        'checking filter fields on Available tasks'
      );
      await taskListPage.waitForTaskListShellReady('available tasks filter view');
      await taskListPage.expectWorkFilterControls();
    });

    await test.step('My cases keeps services and location search controls', async () => {
      await taskListPage.gotoMyCases();
      await taskListPage.waitForTaskListShellReady('my cases filter view');
      await taskListPage.expectWorkFilterControls({ typesOfWorkVisible: 'ignore' });
    });
  });

  test('My tasks applies selected services and work types to the search request', async ({ taskListPage, page, tableUtils }) => {
    const baseTaskListResponse = buildTaskListMock(2, workFiltersUserId, myActionsList);
    const unfilteredTasks = [
      {
        ...baseTaskListResponse.tasks[0],
        case_name: 'Unfiltered IA task',
        case_name_field: 'Unfiltered IA task',
        case_category: 'Protection',
        case_category_field: 'Protection',
        case_management_category: 'Protection',
        location_name: 'Taylor House',
        location_field: 'Taylor House',
        task_title: 'Review application',
        task_field: 'Review application',
      },
      {
        ...baseTaskListResponse.tasks[1],
        case_name: 'Unfiltered secondary task',
        case_name_field: 'Unfiltered secondary task',
        case_category: 'Civil',
        case_category_field: 'Civil',
        case_management_category: 'Civil',
        location_name: 'Birmingham Civil and Family Justice Centre',
        location_field: 'Birmingham Civil and Family Justice Centre',
        task_title: 'Review hearing bundle',
        task_field: 'Review hearing bundle',
      },
    ];
    const taskListResponse = { tasks: unfilteredTasks, total_records: unfilteredTasks.length };
    const taskRequests: SearchRequestPayload[] = [];
    let selectedService: string | null = null;
    let selectedWorkType: string | null = null;
    const filteredTask = {
      ...baseTaskListResponse.tasks[0],
      case_name: 'Filtered work task',
      case_name_field: 'Filtered work task',
      case_category: 'Protection',
      case_category_field: 'Protection',
      case_management_category: 'Protection',
      location_name: 'Taylor House',
      location_field: 'Taylor House',
      task_title: 'Review filtered task',
      task_field: 'Review filtered task',
    };

    const expectedUserId = await setupWorkFiltersUser(page);

    await setupManageTasksBaseRoutes(page, {
      user: { userId: expectedUserId },
      supportedJurisdictions: workFiltersSupportedJurisdictions,
      supportedJurisdictionDetails: workFiltersSupportedJurisdictionDetails,
      taskListHandler: async (route) => {
        const request = route.request().postDataJSON() as SearchRequestPayload;
        taskRequests.push(request);
        const searchParameters = request.searchRequest?.search_parameters ?? [];
        const shouldReturnFilteredTask =
          Boolean(selectedService && selectedWorkType) &&
          searchParameters.some(
            (parameter) => parameter.key === 'jurisdiction' && parameter.values?.includes(selectedService ?? '')
          ) &&
          searchParameters.some(
            (parameter) => parameter.key === 'work_type' && parameter.values?.includes(selectedWorkType ?? '')
          );
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            shouldReturnFilteredTask
              ? {
                  tasks: [
                    {
                      ...filteredTask,
                      jurisdiction: selectedService,
                      work_type_id: selectedWorkType,
                    },
                  ],
                  total_records: 1,
                }
              : taskListResponse
          ),
        });
      },
    });

    await taskListPage.gotoAndWaitForTaskRow('capturing My tasks filter requests');
    selectedService = await taskListPage.selectOnlyFirstServiceFilter();
    expect(selectedService).toBeTruthy();

    selectedWorkType = await taskListPage.selectOnlyFirstTypeOfWorkFilter();
    expect(selectedWorkType).toBeTruthy();

    const initialRequestCount = taskRequests.length;
    await taskListPage.applyCurrentFilters();
    await expect.poll(() => taskRequests.length).toBe(initialRequestCount + 1);
    const savedFilter = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), MY_WORK_FILTER_STORAGE_KEY);
    expect(savedFilter.ownerHash).toBe(createHash('sha256').update(`exui-filter-owner:${expectedUserId}`).digest('hex'));
    expect(savedFilter).not.toHaveProperty('idamId');

    const latestRequest = taskRequests.at(-1);
    expect(latestRequest?.searchRequest?.search_parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'user', values: [expect.stringMatching(/^[0-9a-f-]{36}$/)] }),
        expect.objectContaining({ key: 'state', values: ['assigned'] }),
        expect.objectContaining({ key: 'jurisdiction', values: [selectedService] }),
        expect.objectContaining({ key: 'work_type', values: [selectedWorkType] }),
      ])
    );

    await expect.poll(() => taskListPage.getResultsText()).toBe('Showing 1 to 1 of 1 results');

    const table = await tableUtils.parseWorkAllocationTable(taskListPage.taskListTable);
    expect(table).toHaveLength(1);
    expect(table[0]['Case name']).toBe(filteredTask.case_name);
    expect(table[0]['Location']).toBe(filteredTask.location_name);
    expect(table[0]['Task']).toBe(filteredTask.task_title);
  });

  test('My cases restores owned service and location filters from local storage after reload', async ({
    taskListPage,
    page,
    tableUtils,
  }) => {
    const myCasesResponse = buildMyCasesMock();
    const expectedIaServiceLabel =
      workFiltersSupportedJurisdictionDetails.find((jurisdiction) => jurisdiction.serviceId === 'IA')?.serviceName ?? 'IA';
    const filteredMyCasesResponse = {
      cases: [{ ...myCasesResponse.cases[0], expectedServiceLabel: expectedIaServiceLabel }],
      total_records: 1,
      unique_cases: 1,
    };
    const myCasesRequests: SearchRequestPayload[] = [];

    const expectedUserId = await setupWorkFiltersUser(page);

    await page.addInitScript(
      ({ myWorkFilterStorageKey, ownerHash }) => {
        if (window.sessionStorage.getItem('work-filter-seeded')) {
          return;
        }
        window.sessionStorage.setItem('work-filter-seeded', 'true');
        window.localStorage.setItem(
          myWorkFilterStorageKey,
          JSON.stringify({
            id: myWorkFilterStorageKey,
            ownerHash,
            fields: [
              { name: 'services', value: ['IA'] },
              { name: 'locations', value: [{ epimms_id: '765324' }] },
            ],
          })
        );
      },
      {
        myWorkFilterStorageKey: MY_WORK_FILTER_STORAGE_KEY,
        ownerHash: createHash('sha256').update(`exui-filter-owner:${expectedUserId}`).digest('hex'),
      }
    );

    await setupManageTasksBaseRoutes(page, {
      taskListResponse: buildTaskListMock(6, workFiltersUserId, myActionsList),
      supportedJurisdictions: workFiltersSupportedJurisdictions,
      supportedJurisdictionDetails: workFiltersSupportedJurisdictionDetails,
      user: { userId: expectedUserId },
    });

    await page.route(myCasesRoutePattern, async (route) => {
      const request = route.request().postDataJSON() as SearchRequestPayload;
      myCasesRequests.push(request);
      const usesPersistedFilters =
        hasExactSearchParameterValues(request, 'services', ['IA']) &&
        hasExactSearchParameterValues(request, 'locations', ['765324']);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(usesPersistedFilters ? filteredMyCasesResponse : myCasesResponse),
      });
    });

    await taskListPage.gotoMyCases();
    await expect
      .poll(
        () =>
          myCasesRequests.find(
            (request) =>
              hasExactSearchParameterValues(request, 'services', ['IA']) &&
              hasExactSearchParameterValues(request, 'locations', ['765324'])
          ) ?? null,
        { message: 'persisted My cases filters were sent' }
      )
      .not.toBeNull();

    const filteredRequest = myCasesRequests.find(
      (request) =>
        hasExactSearchParameterValues(request, 'services', ['IA']) &&
        hasExactSearchParameterValues(request, 'locations', ['765324'])
    );
    expect(filteredRequest?.searchRequest?.search_parameters).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'services', values: ['IA'] }),
        expect.objectContaining({ key: 'locations', values: ['765324'] }),
      ])
    );

    myCasesRequests.length = 0;
    await page.reload();
    await expect
      .poll(() =>
        myCasesRequests.some(
          (request) =>
            hasExactSearchParameterValues(request, 'services', ['IA']) &&
            hasExactSearchParameterValues(request, 'locations', ['765324'])
        )
      )
      .toBe(true);
    const savedFilter = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), MY_WORK_FILTER_STORAGE_KEY);
    expect(savedFilter.ownerHash).toBe(createHash('sha256').update(`exui-filter-owner:${expectedUserId}`).digest('hex'));
    expect(savedFilter).not.toHaveProperty('idamId');

    const persistedServiceFilter = await taskListPage.waitForServiceFilterOptionVisible(expectedIaServiceLabel);
    await expect(persistedServiceFilter).toBeChecked();
    await expect(await taskListPage.waitForServiceFilterOptionVisible('Civil')).not.toBeChecked();

    await expect
      .poll(
        async () => {
          const table = await tableUtils.parseWorkAllocationTable(taskListPage.taskListTable);
          return {
            caseName: table[0]?.['Case name'],
            rowCount: table.length,
            service: table[0]?.['Service'],
            summary: await taskListPage.myCasesResultsAmount.textContent(),
          };
        },
        { message: 'My cases renders the persisted service and location filter result' }
      )
      .toEqual({
        caseName: filteredMyCasesResponse.cases[0].case_name,
        rowCount: 1,
        service: filteredMyCasesResponse.cases[0].expectedServiceLabel,
        summary: 'Showing 1 results',
      });
  });

  for (const previousOwner of ['another-user', 'missing-owner']) {
    test(`My cases rejects a local filter from ${previousOwner}`, async ({ taskListPage, page }) => {
      const currentUserId = await setupWorkFiltersUser(page);
      await setupManageTasksBaseRoutes(page, {
        user: { userId: currentUserId },
        taskListResponse: buildTaskListMock(6, workFiltersUserId, myActionsList),
        supportedJurisdictions: workFiltersSupportedJurisdictions,
        supportedJurisdictionDetails: workFiltersSupportedJurisdictionDetails,
      });
      const requests: SearchRequestPayload[] = [];
      await page.route(myCasesRoutePattern, async (route) => {
        requests.push(route.request().postDataJSON() as SearchRequestPayload);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(buildMyCasesMock()) });
      });
      await page.addInitScript(
        ({ key, ownerHash }) => {
          localStorage.setItem(
            key,
            JSON.stringify({
              id: key,
              ownerHash,
              fields: [
                { name: 'services', value: ['IA'] },
                { name: 'locations', value: [{ epimms_id: '231596' }] },
              ],
            })
          );
        },
        {
          key: MY_WORK_FILTER_STORAGE_KEY,
          ownerHash:
            previousOwner === 'missing-owner'
              ? undefined
              : createHash('sha256').update('exui-filter-owner:another-user').digest('hex'),
        }
      );

      await taskListPage.gotoMyCases();
      await expect.poll(() => requests.length).toBeGreaterThan(0);
      await expect(await taskListPage.waitForServiceFilterOptionVisible('Civil')).toBeChecked();
      expect(
        requests.some(
          (request) =>
            hasExactSearchParameterValues(request, 'services', ['IA']) &&
            hasExactSearchParameterValues(request, 'locations', ['231596'])
        )
      ).toBe(false);
      await expect
        .poll(() =>
          page.evaluate((key) => {
            const setting = JSON.parse(localStorage.getItem(key) ?? 'null');
            return setting?.ownerHash;
          }, MY_WORK_FILTER_STORAGE_KEY)
        )
        .toBe(createHash('sha256').update(`exui-filter-owner:${currentUserId}`).digest('hex'));
    });
  }

  test('My tasks restores default base locations using organisation service codes', async ({ taskListPage, page }) => {
    const taskListResponse = buildTaskListMock(6, workFiltersUserId, myActionsList);
    const fullLocationServiceCodes: string[] = [];

    await setupWorkFiltersUser(page);

    await setupManageTasksBaseRoutes(page, {
      user: {
        roleAssignments: [
          { jurisdiction: 'IA', substantive: 'Y', roleType: 'ORGANISATION', baseLocation: '765324' },
          { jurisdiction: 'CIVIL', substantive: 'Y', roleType: 'ORGANISATION', baseLocation: '231596' },
        ],
      },
      taskListResponse,
      supportedJurisdictions: workFiltersSupportedJurisdictions,
      supportedJurisdictionDetails: workFiltersSupportedJurisdictionDetails,
    });

    await page.route('**/workallocation/full-location*', async (route) => {
      const serviceCodes = new URL(route.request().url()).searchParams.get('serviceCodes');
      if (serviceCodes) {
        fullLocationServiceCodes.push(serviceCodes);
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(workFiltersDefaultLocations),
      });
    });

    await taskListPage.gotoAndWaitForTaskRow('restoring work filter base locations');
    await expect.poll(() => fullLocationServiceCodes.at(-1)?.split(',').sort()).toEqual(['CIVIL', 'IA']);

    await taskListPage.openFilterPanel();

    await expect(taskListPage.applyFilterButton).toBeEnabled();
    await taskListPage.expectSelectedLocations(['Taylor House', 'Birmingham Civil and Family Justice Centre']);
  });

  for (const scenario of workFiltersLocationSearchScenarios) {
    test(`My tasks location search keeps organisation-only scope when ${scenario.scenarioName}`, async ({
      taskListPage,
      page,
    }) => {
      const taskListResponse = buildTaskListMock(6, workFiltersUserId, myActionsList);
      const fullLocationRequests: string[] = [];
      const locationSearchRequests: LocationSearchRequest[] = [];
      const fullLocationResponses = buildWorkFiltersFullLocationResponses();

      await setupWorkFiltersUser(page, {
        roles: ['caseworker-ia', 'caseworker-ia-caseofficer', 'caseworker-sscs'],
        roleAssignments: scenario.roleAssignments,
      });

      await setupManageTasksBaseRoutes(page, {
        user: {
          roles: ['caseworker-ia', 'caseworker-ia-caseofficer', 'caseworker-sscs'],
          roleAssignments: scenario.roleAssignments,
        },
        taskListResponse,
        supportedJurisdictions: workFiltersLocationSearchSupportedJurisdictions,
        supportedJurisdictionDetails: workFiltersLocationSearchSupportedJurisdictionDetails,
      });

      await page.unroute('**/workallocation/full-location*').catch(() => undefined);
      await page.route('**/workallocation/full-location*', async (route) => {
        const serviceCodes = new URL(route.request().url()).searchParams.get('serviceCodes') ?? '';
        fullLocationRequests.push(serviceCodes);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(fullLocationResponses[serviceCodes] ?? []),
        });
      });

      await page.unroute('**/api/locations/getLocations*').catch(() => undefined);
      await page.route('**/api/locations/getLocations*', async (route) => {
        const requestBody = route.request().postDataJSON() as WorkFiltersLocationSearchRequestBody;
        locationSearchRequests.push(buildWorkFiltersLocationSearchRequest(requestBody));

        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(buildWorkFiltersLocationSearchResponse(requestBody)),
        });
      });

      await taskListPage.gotoAndWaitForTaskRow(`verifying ${scenario.scenarioName}`);

      await taskListPage.openFilterPanel();
      if (scenario.expectedFullLocationServiceCodes) {
        await expect.poll(() => fullLocationRequests.length).toBeGreaterThan(0);
        expect(fullLocationRequests.at(-1)?.split(',').sort()).toEqual([...scenario.expectedFullLocationServiceCodes].sort());
      } else {
        await expect.poll(() => fullLocationRequests.length).toBe(0);
      }

      await taskListPage.expectSelectedLocations(scenario.expectedInitialLocations);
      await taskListPage.removeAllSelectedLocations();
      await taskListPage.expectSelectedLocations([]);

      await taskListPage.searchForLocation('Court');
      await expect(taskListPage.allWorkLocationSearchInput).toHaveValue('Court');
      await expect
        .poll(() => locationSearchRequests.find((request) => request.searchTerm === 'Court') ?? null)
        .toEqual(
          expect.objectContaining({
            searchTerm: 'Court',
            serviceIds: [...scenario.expectedServiceCodes].sort(),
          })
        );
      await expect
        .poll(
          async () =>
            (await taskListPage.allWorkLocationSearchResults.allTextContents())
              .map((location) => location.trim())
              .filter(Boolean)
              .sort(),
          { message: `location search results for ${scenario.scenarioName}` }
        )
        .toEqual([...scenario.expectedSearchResults].sort());
    });
  }
});
