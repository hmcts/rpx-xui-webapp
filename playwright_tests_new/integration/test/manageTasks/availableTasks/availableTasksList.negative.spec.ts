import { availableActionsList, buildTaskListMock } from '../../../mocks/taskList.mock';
import { expect, test } from '../../../../E2E/fixtures';
import { applySessionCookies, setupManageTasksBaseRoutes } from '../../../helpers';

const errorStates = [400, 403, 500, 503];
const userIdentifier = 'STAFF_ADMIN';
const broaderSupportedJurisdictionsMock = ['IA', 'PRIVATELAW', 'PUBLICLAW', 'CIVIL', 'ST_CIC', 'EMPLOYMENT', 'SSCS', 'DIVORCE'];

test.beforeEach(async ({ page }) => {
  await applySessionCookies(page, userIdentifier);
});

test.describe(`Available Task List as ${userIdentifier}`, { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  test(`User ${userIdentifier} sees filter errors if no services are selected`, async ({ taskListPage, page }) => {
    const taskListMockResponse = buildTaskListMock(10, '', availableActionsList);
    await test.step('Setup route mock for task list', async () => {
      await setupManageTasksBaseRoutes(page, {
        taskListResponse: taskListMockResponse,
        supportedJurisdictions: broaderSupportedJurisdictionsMock,
      });
      await page.route('**/workallocation/caseworker/getUsersByServiceName*', async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      });
    });

    await test.step('Navigate to the available tasks list page', async () => {
      await taskListPage.goto();
      await taskListPage.clickTaskTabAndWaitForView('Available tasks', 'AvailableTasks', 'opening available tasks list');
      await taskListPage.waitForTaskListShellReady('available tasks tab');
      await expect(taskListPage.taskListTable).toBeVisible();
      await taskListPage.exuiSpinnerComponent.wait();
      await taskListPage.expectAvailableTaskFilterControls();
    });

    await test.step('Verify table shows filter errors if no services are selected', async () => {
      expect
        .soft(await taskListPage.getResultsText())
        .toBe(`Showing 1 to ${Math.min(taskListMockResponse.tasks.length, 25)} of ${taskListMockResponse.total_records} results`);
      await taskListPage.setSelectAllServicesFilter(false);
      await taskListPage.applyCurrentFilters();
      await taskListPage.openFilterPanel();
      await expect(taskListPage.selectServicesError).toBeVisible();
      await expect(taskListPage.selectServicesError).toContainText('Select a service');
    });
  });

  test(`User ${userIdentifier} sees filter errors if no types of work are selected`, async ({ taskListPage, page }) => {
    const taskListMockResponse = buildTaskListMock(10, '', availableActionsList);
    await test.step('Setup route mock for task list', async () => {
      await setupManageTasksBaseRoutes(page, {
        taskListResponse: taskListMockResponse,
        supportedJurisdictions: broaderSupportedJurisdictionsMock,
      });
      await page.route('**/workallocation/caseworker/getUsersByServiceName*', async (route) => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
      });
    });

    await test.step('Navigate to the available tasks list page', async () => {
      await taskListPage.goto();
      await taskListPage.clickTaskTabAndWaitForView('Available tasks', 'AvailableTasks', 'opening available tasks list');
      await taskListPage.waitForTaskListShellReady('available tasks tab');
      await expect(taskListPage.taskListTable).toBeVisible();
      await taskListPage.exuiSpinnerComponent.wait();
      await taskListPage.expectAvailableTaskFilterControls();
    });

    await test.step('Verify table shows filter errors if no types of work are selected', async () => {
      expect
        .soft(await taskListPage.getResultsText())
        .toBe(`Showing 1 to ${Math.min(taskListMockResponse.tasks.length, 25)} of ${taskListMockResponse.total_records} results`);
      await taskListPage.setSelectAllTypesOfWorksFilter(false);
      await taskListPage.applyCurrentFilters();
      await taskListPage.openFilterPanel();
      await expect(taskListPage.selectTypesOfWorksError).toBeVisible();
      await expect(taskListPage.selectTypesOfWorksError).toContainText('Select a type of work');
    });
  });

  for (const status of errorStates) {
    test(`shows the error page when the Available Tasks search returns ${status}`, async ({ page }) => {
      let listErrorServed = false;
      await setupManageTasksBaseRoutes(page, {
        taskListHandler: async (route) => {
          const request = route.request().postDataJSON();
          if (request.view === 'AvailableTasks' && typeof request.refined === 'boolean') {
            listErrorServed = true;
            await route.fulfill({ status, json: {} });
          } else {
            await route.fulfill({ json: { tasks: [], total_records: 0 } });
          }
        },
      });

      await page.goto('/work/my-work/available', { waitUntil: 'commit' });
      await expect(page).toHaveURL(status === 403 ? /\/not-authorised$/ : /\/service-down$/);
      expect(listErrorServed).toBe(true);
    });
  }

  test('shows Service down when the Available Tasks search times out', async ({ page }) => {
    let listRequestAborted = false;
    await setupManageTasksBaseRoutes(page, {
      taskListHandler: async (route) => {
        const request = route.request().postDataJSON();
        if (request.view === 'AvailableTasks' && typeof request.refined === 'boolean') {
          listRequestAborted = true;
          await route.abort('timedout');
        } else {
          await route.fulfill({ json: { tasks: [], total_records: 0 } });
        }
      },
    });

    await page.goto('/work/my-work/available', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/service-down$/);
    expect(listRequestAborted).toBe(true);
  });
});
