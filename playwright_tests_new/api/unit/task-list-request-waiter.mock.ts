import type { Request } from '@playwright/test';
import { setImmediate } from 'node:timers/promises';
import { TaskListPage } from '../../E2E/page-objects/pages/exui/taskList.po';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

export const finishNodeTurn = () => setImmediate();

export function createTaskRequestWaiterHarness() {
  const requests: Deferred<Request>[] = [];
  const pageErrors: Deferred<Error>[] = [];
  const clicks: Deferred<void>[] = [];
  const clickStarted: Deferred<void>[] = [];
  const requestMatchers: Array<(request: Request) => boolean> = [];
  const request = {
    method: () => 'POST',
    url: () => 'https://task-list.test/workallocation/task',
    postDataJSON: () => ({ view: 'AvailableTasks' }),
  } as Request;
  const button = {
    first() {
      return this;
    },
    filter() {
      return this;
    },
    async waitFor() {},
    async scrollIntoViewIfNeeded() {},
    click() {
      const index = clicks.length;
      const click = deferred<void>();
      clicks.push(click);
      (clickStarted[index] ??= deferred<void>()).resolve(undefined);
      return click.promise;
    },
    async evaluate() {
      return { disabled: false, text: 'Available tasks', ariaDisabled: null };
    },
  };
  const page = {
    waitForRequest(matcher: (request: Request) => boolean) {
      const pending = deferred<Request>();
      requests.push(pending);
      requestMatchers.push(matcher);
      return pending.promise;
    },
    waitForEvent() {
      const pending = deferred<Error>();
      pageErrors.push(pending);
      return pending.promise;
    },
    url: () => 'https://task-list.test/work/my-work/list',
  };
  const subject = Object.assign(Object.create(TaskListPage.prototype), {
    page,
    taskTableTabs: button,
  }) as TaskListPage;

  return {
    requests,
    pageErrors,
    clicks,
    requestMatchers,
    request,
    waitForClick(index = 0) {
      return (clickStarted[index] ??= deferred<void>()).promise;
    },
    run() {
      return subject.clickTaskTabAndWaitForView('Available tasks', 'AvailableTasks', 'opening available tasks').then(
        (observedRequest) => ({ request: observedRequest, error: undefined }),
        (error: Error) => ({ request: undefined, error })
      );
    },
  };
}
