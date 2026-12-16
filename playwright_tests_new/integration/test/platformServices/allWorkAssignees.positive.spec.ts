import { expect, test } from '../../../E2E/fixtures';
import { setupManageTasksBaseRoutes } from '../../helpers';
import {
  allWorkTasksSupportedJurisdictionDetails,
  allWorkTasksSupportedJurisdictions,
} from '../../mocks/manageTasksAllWork.mock';
import { buildTaskListMock } from '../../mocks/taskList.mock';

test(
  'All work shows the resolved judicial assignee, the supplied staff name and the configured services',
  { tag: ['@integration', '@integration-platform-services'] },
  async ({ page, taskListPage }) => {
    const judicialId = 'judicial-assignee';
    const judicialTask = { ...buildTaskListMock(1, judicialId).tasks[0], role_category: 'JUDICIAL' };
    const staffTask = { ...buildTaskListMock(1, 'staff-assignee').tasks[0], assigneeName: 'Staff Reviewer' };
    await setupManageTasksBaseRoutes(page, {
      supportedJurisdictions: allWorkTasksSupportedJurisdictions,
      supportedJurisdictionDetails: allWorkTasksSupportedJurisdictionDetails,
      taskListResponse: { tasks: [judicialTask, staffTask], total_records: 2 },
    });
    await page.route('**/api/role-access/roles/getJudicialUsers', (route) =>
      route.fulfill({ json: [{ sidam_id: judicialId, full_name: 'Judge Reviewer' }] })
    );

    const judicialLookup = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/api/role-access/roles/getJudicialUsers')
    );
    await taskListPage.gotoAllWorkTasks();
    expect((await judicialLookup).postDataJSON()).toMatchObject({ userIds: [judicialId] });
    await expect(taskListPage.taskListTable.getByRole('row').filter({ hasText: judicialTask.case_name })).toContainText(
      'Judge Reviewer'
    );
    await expect(taskListPage.taskListTable.getByRole('row').filter({ hasText: staffTask.case_name })).toContainText(
      'Staff Reviewer'
    );

    await taskListPage.waitForAllWorkFilterControlsReady();
    const services = taskListPage.allWorkServiceFilter;
    for (const { serviceId, serviceName } of allWorkTasksSupportedJurisdictionDetails) {
      await expect(services.getByRole('option', { name: serviceName, exact: true })).toHaveAttribute('value', serviceId);
    }
  }
);
