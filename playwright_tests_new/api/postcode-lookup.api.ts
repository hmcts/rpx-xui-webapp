import { test, expect } from './fixtures';
import { withXsrf, expectStatus, StatusSets } from './utils/apiTestUtils';
import type { AddressLookupResponse } from './utils/types';
import { expectAddressLookupShape } from './utils/assertions';
import { isPostcodeLookupBlocked, shouldAssertAddress } from './utils/postcodeLookupUtils';

test.describe('Postcode lookup', { tag: '@svc-postcode-lookup' }, () => {
  test('returns address data for postcode E1', async ({ apiClient }) => {
    await withXsrf('solicitor', async (headers) => {
      const response = await apiClient.get<AddressLookupResponse>('api/addresses?postcode=E1', {
        headers,
        throwOnError: false,
      });

      test.skip(
        isPostcodeLookupBlocked(response.status, response.headers['content-type'], response.data),
        'The environment gateway blocked the postcode lookup before it returned address data.'
      );
      expectStatus(
        response.status,
        StatusSets.guardedBasic.filter((status) => status !== 403),
        { primary: 200, route: '/api/addresses' }
      );
      if (!shouldAssertAddress(response.status)) {
        return;
      }

      expectAddressLookupShape(response.data);
    });
  });
});

test.describe('Postcode lookup helper coverage', { tag: '@svc-postcode-lookup' }, () => {
  test('shouldAssertAddress handles guarded status', () => {
    expect(shouldAssertAddress(200)).toBe(true);
    expect(shouldAssertAddress(500)).toBe(false);
  });

  test('recognises the gateway block without masking other forbidden responses', () => {
    expect(isPostcodeLookupBlocked(403, 'text/html; charset=utf-8', '<h2>The request is blocked.</h2>')).toBe(true);
    expect(isPostcodeLookupBlocked(403, 'application/json', { message: 'Forbidden' })).toBe(false);
    expect(isPostcodeLookupBlocked(403, 'text/html', '<h2>Forbidden</h2>')).toBe(false);
  });
});
