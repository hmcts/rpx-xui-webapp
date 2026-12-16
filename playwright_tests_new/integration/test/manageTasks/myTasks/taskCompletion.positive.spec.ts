import { expect, test } from '../../../../E2E/fixtures';
import { buildTaskListMock, myActionsList } from '../../../mocks/taskList.mock';
import { setupManageTasksBaseRoutes } from '../../../helpers';
import { judicialAMMenuRole } from '../../../helpers/amRoleAssignmentMock.helper';
import { setupTaskActionEndpointMocks } from '../../../helpers/taskActionApiMocks.helper';

const personas = [
  { name: 'staff', user: {} },
  { name: 'judge', user: { roleCategory: 'JUDICIAL', roles: ['caseworker-ia-iacjudge'], amMenuRole: judicialAMMenuRole } },
];
const assigneeId = '10bac6bf-80a7-4c81-b2db-516aba826be6';
const MY_WORK_LIST_URL_REGEX = /\/work\/my-work\/list/;

test.describe('Task Completion', { tag: ['@integration', '@integration-manage-tasks', '@integration-platform-services'] }, () => {
  for (const { name, user } of personas) {
    test(`A ${name} user can mark one of their assigned tasks as done`, async ({ taskListPage, page }) => {
      const taskListMockResponse = buildTaskListMock(160, assigneeId, myActionsList);
      const firstTask = taskListMockResponse.tasks[0];

      await test.step('Setup route mock for task list and complete action endpoints', async () => {
        await setupManageTasksBaseRoutes(page, {
          taskListResponse: taskListMockResponse,
          user: { ...user, userId: assigneeId },
        });

        await setupTaskActionEndpointMocks(page, 'complete', {
          taskId: firstTask.id,
          caseId: firstTask.case_id,
          jurisdiction: firstTask.jurisdiction,
          caseTypeId: firstTask.case_type_id,
          assigneeId: firstTask.assignee,
        });
      });

      await test.step('Navigate to task list and open complete action', async () => {
        await taskListPage.goto();
        await expect(taskListPage.taskListTable).toBeVisible();
        await taskListPage.exuiSpinnerComponent.wait();

        await taskListPage.openFirstManageActions('my tasks complete action');
        await expect(taskListPage.taskActionMarkAsDone).toBeVisible();
        await taskListPage.clickTaskAction(taskListPage.taskActionMarkAsDone, 'my tasks complete action');

        await expect(page).toHaveURL(new RegExp(`/work/${firstTask.id}/complete`));
        await expect(page.locator('#action-title')).toHaveText('Mark the task as done');
      });

      await test.step('Submit complete action and verify request/response', async () => {
        const completeResponsePromise = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            response.url().includes(`/workallocation/task/${firstTask.id}/complete`) &&
            response.status() === 204
        );

        const completeRequest = await taskListPage.submitActionAndWaitForRequest(
          (request) => request.method() === 'POST' && request.url().includes(`/workallocation/task/${firstTask.id}/complete`),
          'submitting my tasks complete action'
        );
        expect(completeRequest.postDataJSON()).toEqual({ hasNoAssigneeOnComplete: false });
        const completeResponse = await completeResponsePromise;
        expect(completeResponse.ok()).toBeTruthy();

        await expect(page).toHaveURL(MY_WORK_LIST_URL_REGEX);
        await expect(taskListPage.taskListTable).toBeVisible();
        await expect(taskListPage.exuiBodyComponent.message).toContainText(
          `You've marked a task as done. It has been removed from the task list.`
        );
      });
    });
  }
});
