import { expect, test } from '@playwright/test';
import { createTaskRequestWaiterHarness, finishNodeTurn } from './task-list-request-waiter.mock';

test.describe('task tab request waiter lifetime', { tag: '@svc-internal' }, () => {
  test('handles a pageerror waiter expiry while the click is still pending', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    await harness.waitForClick();

    harness.pageErrors[0].reject(new Error('synthetic pageerror waiter expired during pending click'));
    await finishNodeTurn();
    expect(harness.requestMatchers[0](harness.request)).toBe(true);
    harness.requests[0].resolve(harness.request);
    harness.clicks[0].resolve(undefined);

    expect(await outcome).toEqual({ request: harness.request, error: undefined });
    expect(harness.clicks).toHaveLength(1);
  });

  test('retains an actual page error when the request waiter expires during the click', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    await harness.waitForClick();

    harness.requests[0].reject(new Error('synthetic request waiter expired during pending click'));
    await finishNodeTurn();
    harness.pageErrors[0].resolve(new Error('application rendering failed'));
    harness.clicks[0].resolve(undefined);

    expect((await outcome).error?.message).toBe('Page error while opening available tasks: application rendering failed');
    expect(harness.clicks).toHaveLength(1);
  });

  test('preserves a terminal click error when both waiters expire during the click', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    await harness.waitForClick();
    const clickError = new Error('Target page closed during click');

    harness.requests[0].reject(new Error('request waiter cancelled by page close'));
    harness.pageErrors[0].reject(new Error('pageerror waiter cancelled by page close'));
    await finishNodeTurn();
    harness.clicks[0].reject(clickError);

    expect((await outcome).error).toBe(clickError);
    expect(harness.clicks).toHaveLength(1);
  });

  test('handles outstanding waiter rejections after a terminal click has already failed', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    await harness.waitForClick();
    const clickError = new Error('click timed out');
    harness.clicks[0].reject(clickError);
    expect((await outcome).error).toBe(clickError);

    harness.requests[0].reject(new Error('request waiter expired after click failure'));
    harness.pageErrors[0].reject(new Error('pageerror waiter expired after click failure'));
    await finishNodeTurn();
    expect(harness.clicks).toHaveLength(1);
  });

  test('keeps the observed request priority when a page error also arrives', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    await harness.waitForClick();
    harness.requests[0].resolve(harness.request);
    harness.pageErrors[0].resolve(new Error('later application error'));
    harness.clicks[0].resolve(undefined);

    expect(await outcome).toEqual({ request: harness.request, error: undefined });
    expect(harness.clicks).toHaveLength(1);
  });

  test('keeps the existing two attempts and final diagnostic when no request is observed', async () => {
    const harness = createTaskRequestWaiterHarness();
    const outcome = harness.run();
    for (let attempt = 0; attempt < 2; attempt++) {
      await harness.waitForClick(attempt);
      harness.requests[attempt].reject(new Error('request waiter expired'));
      harness.pageErrors[attempt].reject(new Error('pageerror waiter expired'));
      harness.clicks[attempt].resolve(undefined);
    }

    expect((await outcome).error?.message).toContain('No submit request was observed while opening available tasks.');
    expect(harness.clicks).toHaveLength(2);
  });
});
