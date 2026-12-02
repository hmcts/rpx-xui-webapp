import type { Page } from '@playwright/test';

type BookableRole = { bookable?: boolean | string; jurisdiction?: string };
type AllowedLocation = { locationId?: string };
type LocationsByService = { locations?: AllowedLocation[] };

export type LiveBookingLocation = {
  epimms_id: string;
  region_id: string;
  site_name: string;
  court_name: string;
};

export async function findLiveBookableLocation(page: Page, roles: BookableRole[]): Promise<LiveBookingLocation> {
  const services = Array.from(
    new Set(
      roles
        .filter((role) => role.bookable === true || role.bookable === 'true')
        .map((role) => role.jurisdiction)
        .filter(Boolean)
    )
  );
  if (services.length < 2) {
    throw new Error('The test account needs at least two bookable services for this live regression.');
  }

  const allowedLocations = await page.evaluate(() => sessionStorage.getItem('bookableUserLocations'));
  if (!allowedLocations) {
    throw new Error('The test account has no bookable location data.');
  }
  const allowedIds = new Set(
    (JSON.parse(allowedLocations) as LocationsByService[])
      .flatMap((entry) => entry.locations ?? [])
      .map((location) => location.locationId)
      .filter(Boolean)
  );
  const response = await page.request.get(`/workallocation/full-location?serviceCodes=${encodeURIComponent(services.join(','))}`);
  if (!response.ok()) {
    throw new Error(`Live full-location lookup failed with HTTP ${response.status()}.`);
  }
  const locations = (await response.json()) as LiveBookingLocation[];
  const location = locations.find(
    (candidate) => allowedIds.has(candidate.epimms_id) && candidate.site_name && candidate.court_name && candidate.region_id
  );
  if (!location) {
    throw new Error('The test account has no selectable venue in the live full-location response.');
  }
  return location;
}
