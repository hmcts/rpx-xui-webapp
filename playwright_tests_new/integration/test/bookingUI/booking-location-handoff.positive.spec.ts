import { createHash } from 'node:crypto';
import { expect, test } from '../../../E2E/fixtures';
import { setupBookableBookingUiRoutesForTest } from '../../helpers/bookingUiMockRoutes.helper';
import { singleLocationMock } from '../../mocks/bookingUI.mock';

const london = singleLocationMock[0];
const aberdeen = { ...london, epimms_id: '219164', site_name: 'Aberdeen Tribunal Hearing Centre' };
const selectedLocations = [london, aberdeen];
const errorMessage = 'We could not load all your booking locations. Try again.';

test.describe('Incomplete booking location handoff', { tag: ['@integration', '@integration-booking-ui'] }, () => {
  for (const scenario of [
    { name: 'no selected IDs', firstResponse: [], reload: false, failRetry: false },
    { name: 'only some selected IDs', firstResponse: [london], reload: true, failRetry: false },
    { name: 'no selected IDs followed by a failed retry', firstResponse: [], reload: false, failRetry: true },
  ]) {
    test(`preserves the saved filter when lookup returns ${scenario.name} and recovers on ${scenario.reload ? 'reload' : 'retry'}`, async ({
      page,
      taskListPage,
    }, testInfo) => {
      const state = await setupBookableBookingUiRoutesForTest(page, testInfo);
      const savedFilter = {
        id: 'my-work-filter',
        ownerHash: createHash('sha256').update(`exui-filter-owner:${state.sessionUserId}`).digest('hex'),
        fields: [
          { name: 'services', value: ['IA'] },
          { name: 'locations', value: [london] },
          { name: 'types-of-work', value: ['hearing_work'] },
        ],
      };
      await page.addInitScript(
        ({ ids, saved }) => {
          if (!history.state?.location?.ids) {
            history.replaceState({ ...history.state, location: { ids } }, '');
          }
          if (!localStorage.getItem('my-work-filter')) {
            localStorage.setItem('my-work-filter', JSON.stringify(saved));
          }
        },
        { ids: selectedLocations.map((location) => location.epimms_id), saved: savedFilter }
      );
      let lookupCount = 0;
      let releaseRetry!: () => void;
      const retryGate = new Promise<void>((resolve) => {
        releaseRetry = resolve;
      });
      await page.route('**/workallocation/full-location*', async (route) => {
        lookupCount += 1;
        if (scenario.failRetry && lookupCount === 2) {
          await retryGate;
          await route.fulfill({ status: 503, json: {} });
          return;
        }
        await route.fulfill({ json: lookupCount === 1 ? scenario.firstResponse : selectedLocations });
      });
      await page.goto('/work/my-work/list');
      const summary = page.getByRole('alert').filter({ hasText: errorMessage });
      await expect(summary).toBeVisible();
      await expect(summary.getByRole('link', { name: errorMessage })).toHaveAttribute('href', '#booking-location-retry');
      const retryButton = page.getByRole('button', { name: 'Try again', exact: true });
      await expect(retryButton).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('my-work-filter')!))).toEqual(savedFilter);
      const handoffId = await page.evaluate(() => history.state.bookingHandoffId);
      expect(handoffId).toBeTruthy();
      const completionKey = `booking-filter-applied:${handoffId}`;
      expect(await page.evaluate((key) => sessionStorage.getItem(key), completionKey)).toBeNull();

      if (scenario.reload) {
        await page.reload();
      } else {
        await retryButton.click();
        if (scenario.failRetry) {
          const failedLookup = page.waitForResponse(
            (response) => new URL(response.url()).pathname === '/workallocation/full-location' && response.status() === 503
          );
          try {
            await expect(retryButton).toBeDisabled();
            await expect(page.getByRole('button', { name: 'Show work filter' })).toHaveCount(0);
            expect(await page.evaluate(() => JSON.parse(localStorage.getItem('my-work-filter')!))).toEqual(savedFilter);
          } finally {
            releaseRetry();
          }
          await failedLookup;
          await expect(summary).toBeVisible();
          await expect(retryButton).toBeEnabled();
          const recoveredRequest = page.waitForRequest((request) => {
            if (new URL(request.url()).pathname !== '/workallocation/task' || request.method() !== 'POST') {
              return false;
            }
            const body = request.postDataJSON();
            const location = body?.searchRequest?.search_parameters?.find((parameter) => parameter.key === 'location');
            return body?.view === 'MyTasks' && selectedLocations.every((item) => location?.values?.includes(item.epimms_id));
          });
          await retryButton.click();
          expect((await recoveredRequest).postDataJSON().searchRequest.search_parameters).toEqual(
            expect.arrayContaining([
              { key: 'location', operator: 'IN', values: selectedLocations.map((location) => location.epimms_id) },
            ])
          );
        }
      }
      await expect(taskListPage.taskListTable).toBeVisible();
      await expect(summary).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
      await taskListPage.openFilterPanel();
      await expect(taskListPage.selectedLocationTags).toHaveText(selectedLocations.map((location) => location.site_name));
      expect(await page.evaluate(() => history.state.bookingHandoffId)).toBe(handoffId);
      expect(await page.evaluate((key) => sessionStorage.getItem(key), completionKey)).toBe('true');
      const savedLocations = await page.evaluate(
        () => JSON.parse(localStorage.getItem('my-work-filter')!).fields.find((field) => field.name === 'locations').value
      );
      expect(savedLocations.map((location) => location.epimms_id)).toEqual(
        selectedLocations.map((location) => location.epimms_id)
      );
    });
  }
});
