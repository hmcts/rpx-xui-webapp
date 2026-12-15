import { test, expect } from './fixtures';
import { withXsrf } from './utils/apiTestUtils';
import type { AddressLookupResponse } from './utils/types';
import { expectAddressLookupShape } from './utils/assertions';

test.describe('Postcode lookup', { tag: '@svc-postcode-lookup' }, () => {
  test('returns address data for postcode E1', async ({ apiClient }) => {
    await withXsrf('solicitor', async (headers) => {
      const response = await apiClient.get<AddressLookupResponse>('api/addresses?postcode=E1', {
        headers,
        throwOnError: false,
      });

      expect(response.status).toBe(200);
      const addresses = expectAddressLookupShape(response.data);
      expect(addresses.results?.length).toBeGreaterThan(0);
    });
  });
});
