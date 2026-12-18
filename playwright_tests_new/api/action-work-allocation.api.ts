import { test, expect } from './fixtures';
import { expectStatus } from './utils/apiTestUtils';
import { createWorkAllocationActionFixture } from './utils/workAllocationActionFixture';
import { fetchOwnedTask, runSeededAction } from './utils/workAllocationUtils';

const OWNED_TASK_ACTION_TEST_TIMEOUT_MS = 10 * 60_000;

test.describe('Work allocation owned task actions', { tag: ['@svc-work-allocation', '@wa-action'] }, () => {
  test('supports the owned task action lifecycle for a newly provisioned task', async ({}, testInfo) => {
    testInfo.setTimeout(OWNED_TASK_ACTION_TEST_TIMEOUT_MS);
    const fixture = await test.step('Provision a new case and its unassigned task', () => createWorkAllocationActionFixture());
    const errors: unknown[] = [];
    const deps = {
      apiClient: fixture.client,
      expectedAssignee: fixture.actorId,
      withXsrfFn: async (_role: string, fn: (headers: Record<string, string>) => Promise<void>) => fn(fixture.headers),
    };
    try {
      await test.step('Reject cancellation and leave the task unassigned', async () => {
        const cancelResponse = await fixture.client.post(`workallocation/task/${fixture.taskId}/cancel`, {
          data: {},
          headers: fixture.headers,
          throwOnError: false,
        });
        expectStatus(cancelResponse.status, [403]);
        const task = await fetchOwnedTask(fixture.client, fixture);
        expect(task.task_state).toBe('unassigned');
        expect([undefined, null, '']).toContain(task.assignee);
      });

      for (const action of ['claim', 'unclaim', 'assign', 'unassign', 'claim', 'complete']) {
        await test.step(`${action} and verify the task state`, () => runSeededAction(action, fixture, deps));
      }
    } catch (error) {
      errors.push(error);
    }
    try {
      await fixture.cleanup();
    } catch (cleanupError) {
      errors.push(cleanupError);
    } finally {
      try {
        await fixture.dispose();
      } catch (disposeError) {
        errors.push(disposeError);
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, 'WA action lifecycle and owned fixture cleanup failed');
    if (errors.length === 1) throw errors[0];
  });
});
