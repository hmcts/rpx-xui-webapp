import { expect, test } from '../../fixtures';
import { applySessionCookies } from '../../../common/sessionCapture';
import { getUtcDayRangeForLocalDate } from '../../page-objects/pages/exui/bookingUi.po';
import { findLiveBookableLocation } from '../../utils/test-setup/bookingLiveLocation.helper';

test.describe('Live booking location handoff', { tag: ['@e2e', '@e2e-booking-live'] }, () => {
  test.describe.configure({ retries: 0 });
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'Create one live booking per run in the Chromium project.');
  });
  test('carries a real multi-day booking location into My Tasks and keeps it after reload', async ({
    page,
    bookingUiPage,
    taskListPage,
  }) => {
    await applySessionCookies(page, 'BOOKING_UI-FT-ON-1');
    const userDetailsResponse = await page.request.get('/api/user/details');
    expect(userDetailsResponse.ok()).toBe(true);
    const userDetails = await userDetailsResponse.json();
    const userId = userDetails.userInfo?.id ?? userDetails.userInfo?.uid;
    expect(userId).toBeTruthy();

    await bookingUiPage.goto();
    await bookingUiPage.selectOption('Create a new booking');
    await bookingUiPage.continue();
    const location = await findLiveBookableLocation(page, userDetails.roleAssignmentInfo ?? []);
    const locationResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/locations/getLocations'
    );
    await bookingUiPage.locationSearch.fill(location.site_name.slice(0, 8));
    const lookup = await locationResponse;
    expect(lookup.status()).toBe(200);
    expect(
      String(lookup.request().postDataJSON().serviceIds)
        .split(',')
        .map((service) => service.trim())
    ).toEqual(expect.arrayContaining(['IA', 'CIVIL']));
    expect((await lookup.json()).some((venue: { epimms_id: string }) => venue.epimms_id === location.epimms_id)).toBe(true);
    const venueOption = bookingUiPage.locationAutocompleteOptions.filter({ hasText: location.site_name });
    await expect(venueOption).toHaveCount(1);
    await venueOption.click();
    await bookingUiPage.continue();

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    await bookingUiPage.chooseDateRangeBooking();
    await bookingUiPage.enterBookingDate(
      'startDate',
      String(start.getDate()),
      String(start.getMonth() + 1),
      String(start.getFullYear())
    );
    await bookingUiPage.enterBookingDate('endDate', String(end.getDate()), String(end.getMonth() + 1), String(end.getFullYear()));
    await bookingUiPage.continue();
    const summary = await bookingUiPage.getSummaryListPairs();
    expect(summary).toEqual(
      expect.arrayContaining([
        { key: 'Location', value: location.court_name },
        {
          key: 'Duration',
          value: `${start.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })} to ${end.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}`,
        },
      ])
    );

    const createdResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/am/createBooking' && response.request().method() === 'POST'
    );
    const refreshedResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/am/role-mapping/judicial/refresh' && response.request().method() === 'POST'
    );
    const scopedTasksResponse = page.waitForResponse((response) => {
      if (new URL(response.url()).pathname !== '/workallocation/task' || response.request().method() !== 'POST') {
        return false;
      }
      const body = response.request().postDataJSON();
      return (
        body?.view === 'MyTasks' &&
        body?.searchRequest?.search_parameters?.some(
          (parameter: { key: string; operator: string; values: string[] }) =>
            parameter.key === 'location' &&
            parameter.operator === 'IN' &&
            parameter.values.length === 1 &&
            parameter.values[0] === location.epimms_id
        )
      );
    });
    // Register both observations before confirmation. An earlier failure can end the test before either is awaited.
    void refreshedResponse.catch(() => undefined);
    void scopedTasksResponse.catch(() => undefined);
    const [created] = await Promise.all([createdResponse, bookingUiPage.confirmBooking()]);
    expect(created.status(), 'Create the multi-day booking').toBe(201);
    expect(created.request().postDataJSON()).toEqual({
      userId,
      locationId: location.epimms_id,
      regionId: location.region_id,
      ...getUtcDayRangeForLocalDate(start, end),
    });
    expect((await refreshedResponse).status(), 'Refresh judicial role assignments after the booking was created').toBe(200);
    const scopedTasks = await scopedTasksResponse;
    expect(scopedTasks.status()).toBe(200);
    await expect(page).toHaveURL(/\/work\/my-work\/list/);
    await expect(taskListPage.taskListTable).toBeVisible();
    await taskListPage.openFilterPanel();
    await expect(taskListPage.visibleSelectedLocationTags).toHaveCount(1);
    await expect(taskListPage.visibleSelectedLocationTags).toContainText([location.site_name]);

    const workLocationResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/locations/getLocations'
    );
    await taskListPage.allWorkLocationSearchInput.fill(location.site_name.slice(0, 8));
    const workLookup = await workLocationResponse;
    expect(workLookup.status()).toBe(200);
    expect(
      String(workLookup.request().postDataJSON().serviceIds)
        .split(',')
        .map((service) => service.trim())
    ).toEqual(expect.arrayContaining(['IA', 'CIVIL']));
    expect((await workLookup.json()).some((venue: { epimms_id: string }) => venue.epimms_id === location.epimms_id)).toBe(true);

    const reloadedScopedTasks = page.waitForResponse((response) => {
      if (new URL(response.url()).pathname !== '/workallocation/task' || response.request().method() !== 'POST') {
        return false;
      }
      const body = response.request().postDataJSON();
      return (
        body?.view === 'MyTasks' &&
        body?.searchRequest?.search_parameters?.some(
          (parameter: { key: string; operator: string; values: string[] }) =>
            parameter.key === 'location' &&
            parameter.operator === 'IN' &&
            parameter.values.length === 1 &&
            parameter.values[0] === location.epimms_id
        )
      );
    });
    await page.reload();
    expect((await reloadedScopedTasks).status()).toBe(200);
    await expect(taskListPage.taskListTable).toBeVisible();
    await taskListPage.openFilterPanel();
    await expect(taskListPage.visibleSelectedLocationTags).toHaveCount(1);
    await expect(taskListPage.visibleSelectedLocationTags).toContainText([location.site_name]);
  });
});
