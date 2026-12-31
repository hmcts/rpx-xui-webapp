import { expect, test } from '../../../../E2E/fixtures';
import { TASK_LIST_MALFORMED_JSON_BODY } from '../../../testData';
import { applySessionCookies, setupManageTasksBaseRoutes } from '../../../helpers';

test.beforeEach(async ({ page }) => {
  await applySessionCookies(page, userIdentifier);
});

const errorStates = [400, 403, 500, 503];
const userIdentifier = 'STAFF_ADMIN';
test.describe(`My Tasks as ${userIdentifier}`, { tag: ['@integration', '@integration-manage-tasks'] }, () => {
  for (const status of errorStates) {
    test(`shows the error page when the My Tasks search returns ${status}`, async ({ page }) => {
      let listErrorServed = false;
      await setupManageTasksBaseRoutes(page, {
        taskListHandler: async (route) => {
          const request = route.request().postDataJSON();
          if (typeof request.refined === 'boolean') {
            listErrorServed = true;
            await route.fulfill({ status, json: {} });
          } else {
            await route.fulfill({ json: { tasks: [], total_records: 0 } });
          }
        },
      });

      await page.goto('/work/my-work/list', { waitUntil: 'commit' });
      await expect(page).toHaveURL(status === 403 ? /\/not-authorised$/ : /\/service-down$/);
      expect(listErrorServed).toBe(true);
    });
  }

  test('shows Service down when the My Tasks search times out', async ({ page }) => {
    let listRequestAborted = false;
    await setupManageTasksBaseRoutes(page, {
      taskListHandler: async (route) => {
        const request = route.request().postDataJSON();
        if (typeof request.refined === 'boolean') {
          listRequestAborted = true;
          await route.abort('timedout');
        } else {
          await route.fulfill({ json: { tasks: [], total_records: 0 } });
        }
      },
    });

    await page.goto('/work/my-work/list', { waitUntil: 'commit' });
    await expect(page).toHaveURL(/\/service-down$/);
    expect(listRequestAborted).toBe(true);
  });

  test(`User ${userIdentifier} sees a service down message, if the api returns malformed json`, async ({
    taskListPage,
    page,
  }) => {
    await test.step('Setup route mock for malformed task list response', async () => {
      await setupManageTasksBaseRoutes(page, {
        taskListHandler: async (route) => {
          const request = route.request().postDataJSON();
          if (typeof request.refined === 'boolean') {
            await route.fulfill({ contentType: 'application/json', body: JSON.stringify(TASK_LIST_MALFORMED_JSON_BODY) });
          } else {
            await route.fulfill({ json: { tasks: [], total_records: 0 } });
          }
        },
      });
    });
    await test.step('Navigate to the my tasks list page', async () => {
      await taskListPage.gotoExpectingServiceDown();
    });
    await test.step('Verify the service down message is shown ', async () => {
      expect(await taskListPage.exuiBodyComponent.serviceDownError.textContent()).toContain(
        'Sorry, there is a problem with the service'
      );
      expect(await taskListPage.exuiBodyComponent.serviceDownError.textContent()).toContain('Try again later.');
    });
  });
});
