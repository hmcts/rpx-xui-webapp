import { promises as fs } from 'node:fs';

import { request } from '@playwright/test';

import { config as testConfig } from './utils/apiTestRuntimeConfig';
import { ensureStorageState } from './utils/auth';
import { test, expect, buildApiAttachment } from './fixtures';
import { expectStatus, guardedRequest, StatusSets } from './utils/apiTestUtils';
import {
  applyExpiredCookies,
  assertSecurityHeaders,
  assertUiConfigResponse,
  assertUserDetailsKeys,
  assertUserDetailsPayload,
  assertUserInfoDetails,
  buildExpiredCookies,
  formatAttachmentBody,
  resolveHeader,
  resolveUserInfo,
  shouldProcessUserDetails,
} from './utils/nodeAppUtils';

import nodeAppDataModels from './data/nodeAppDataModels';

test.describe('Node app endpoints', { tag: '@svc-node-app' }, () => {
  test('serves external configuration without authentication', async ({ anonymousClient }) => {
    const response = await anonymousClient.get<Record<string, unknown>>('external/config/ui');
    expectStatus(response.status, [200]);
    const expectedKeys = testConfig.configurationUi[testConfig.testEnv] ?? [];
    assertUiConfigResponse(response.data, expectedKeys);
  });

  test('serves external config/ui alias', async ({ anonymousClient }) => {
    const response = await anonymousClient.get<Record<string, unknown>>('external/config/ui');
    expectStatus(response.status, [200]);
    const expectedKeys = testConfig.configurationUi[testConfig.testEnv] ?? [];
    assertUiConfigResponse(response.data, expectedKeys);
  });

  test('auth/isAuthenticated returns session status', async ({ apiClient }) => {
    const response = await apiClient.get<boolean>('auth/isAuthenticated', { throwOnError: false });
    expectStatus(response.status, StatusSets.guardedBasic, { primary: 200 });
    if (response.status === 200) {
      expect(typeof response.data).toBe('boolean');
    }
  });

  test('auth/isAuthenticated returns false without session', async ({ anonymousClient }) => {
    const response = await anonymousClient.get<boolean>('auth/isAuthenticated');
    expectStatus(response.status, [200]);
    expect(response.data).toBe(false);
  });

  test('auth/login responds', async ({ anonymousClient }) => {
    const response = await anonymousClient.get('auth/login', { throwOnError: false });
    // auth/login performs OIDC discovery against IDAM; an IDAM outage surfaces as 5xx and is reported as degraded.
    expectStatus(response.status, [200, 302, 401, 403], {
      route: 'GET auth/login',
      tolerateDependencyUnavailable: [500, 502, 504],
    });
  });

  test('returns enriched user details for dedicated work-allocation solicitor session', async ({ apiClientFor }, testInfo) => {
    // Use the specifically provisioned, low-assignment Work Allocation solicitor.
    // The contract remains full-body: a response header alone is not proof of a usable payload.
    const apiClient = await apiClientFor('waSolicitor');
    const response = await guardedRequest(() =>
      apiClient.get<any>('api/user/details', { timeoutMs: 20_000, throwOnError: false })
    );

    expectStatus(response.status, [200]);
    if (!shouldProcessUserDetails(response.status)) {
      return;
    }
    const userInfo = resolveUserInfo(response.data);
    assertUserInfoDetails(userInfo);
    assertUserDetailsPayload(response.data);

    const expected = nodeAppDataModels.getUserDetails_oidc();
    assertUserDetailsKeys(response.data, expected);

    const attachment = buildApiAttachment(response.logEntry, {
      includeRaw: process.env.PLAYWRIGHT_DEBUG_API === '1',
    });
    const prettyBody = formatAttachmentBody(attachment);
    await testInfo.attach(`${attachment.name}-pretty`, {
      body: prettyBody,
      contentType: 'application/json',
    });
  });

  test('rejects unauthenticated calls to user details', async ({ anonymousClient }) => {
    const response = await anonymousClient.get('api/user/details', {
      throwOnError: false,
    });

    expectStatus(response.status, [401]);
  });

  test('applies security headers on open configuration endpoint', async () => {
    const ctx = await request.newContext({
      baseURL: testConfig.baseUrl.replace(/\/+$/, ''),
      ignoreHTTPSErrors: true,
    });
    const res = await ctx.get('external/config/ui', { failOnStatusCode: false });
    expect(res.status()).toBe(200);
    const headers = res.headers();
    const contentType = resolveHeader(headers, 'content-type');
    expect(contentType).toContain('application/json');
    const cacheControl = resolveHeader(headers, 'cache-control');
    const xcto = resolveHeader(headers, 'x-content-type-options');
    assertSecurityHeaders(cacheControl, xcto);
    await ctx.dispose();
  });

  test('stale session cookie returns guarded status', async () => {
    const statePath = await ensureStorageState('solicitor');
    const raw = await fs.readFile(statePath, 'utf8');
    const state = JSON.parse(raw);
    const expiredCookies = buildExpiredCookies(state);

    const ctx = await request.newContext({
      baseURL: testConfig.baseUrl.replace(/\/+$/, ''),
      ignoreHTTPSErrors: true,
      storageState: { cookies: expiredCookies, origins: [] },
    });
    const res = await ctx.get('api/user/details', { failOnStatusCode: false });
    expectStatus(res.status(), [401, 403]);
    await ctx.dispose();
  });

  test('returns configuration value for feature flag query', async ({ apiClient }) => {
    const response = await apiClient.get<any>('api/configuration?configurationKey=termsAndConditionsEnabled');
    expectStatus(
      response.status,
      StatusSets.guardedBasic.filter((s) => s !== 403)
    ); // 200 or 401
    expect(JSON.stringify(response.data).length).toBeLessThan(6);
  });

  test('healthCheck responds with healthState', async ({ anonymousClient }) => {
    const response = await anonymousClient.get<{ healthState?: boolean }>('api/healthCheck?path=', { throwOnError: false });
    // An empty path makes no downstream health calls (api/healthCheck/index.ts), so only 200 is valid.
    expectStatus(response.status, [200]);
    if (response.status === 200) {
      expect(typeof response.data?.healthState).toBe('boolean');
    }
  });
});

test.describe('Node app helper coverage', { tag: '@svc-node-app' }, () => {
  test('assertUserInfoDetails covers name variants', () => {
    assertUserInfoDetails({
      email: 'user@example.com',
      roles: ['role'],
      uid: 'uid-1',
      given_name: 'Given',
      family_name: 'Family',
    });
    assertUserInfoDetails({
      email: 'user@example.com',
      roles: ['role'],
      id: 'id-1',
      forename: 'Fore',
      surname: 'Sur',
    });
    assertUserInfoDetails({
      email: 'user@example.com',
      roles: ['role'],
      id: 'id-2',
    });
  });

  test('assertUserDetailsPayload handles role assignment and sessionTimeout', () => {
    assertUserDetailsPayload({
      roleAssignmentInfo: [],
      canShareCases: true,
      sessionTimeout: { idleModalDisplayTime: 5, pattern: '.*' },
    });
  });

  test('assertUserDetailsKeys handles role assignments when present', () => {
    const expected = nodeAppDataModels.getUserDetails_oidc();
    const assignment = { ...expected.roleAssignmentInfo[0], caseId: 'test-case' };
    assertUserDetailsKeys({ ...expected, roleAssignmentInfo: [assignment] }, expected);
    assertUserDetailsKeys({ ...expected, roleAssignmentInfo: [] }, expected);
  });

  test('only organisation assignments may identify a case access group instead of a case', () => {
    const expected = nodeAppDataModels.getUserDetails_oidc();
    const group: Record<string, unknown> = { ...expected.roleAssignmentInfo[0], caseAccessGroupId: 'test-group' };
    delete group.caseId;
    const caseRole = { ...expected.roleAssignmentInfo[0], roleType: 'CASE', caseId: 'test-case' };
    const ordinary = { roleType: 'ORGANISATION', jurisdiction: 'IA', baseLocation: '123456', isCaseAllocator: true };
    assertUserDetailsKeys({ ...expected, roleAssignmentInfo: [group, ordinary, caseRole] }, expected);
    for (const invalid of [
      { ...group, roleType: 'CASE' },
      { ...caseRole, caseId: '' },
      { ...caseRole, caseId: undefined },
      { ...group, caseAccessGroupId: ' ' },
      { ...group, caseAccessGroupId: undefined },
    ]) {
      expect(() => assertUserDetailsKeys({ ...expected, roleAssignmentInfo: [caseRole, invalid] }, expected)).toThrow();
    }
    delete group.caseType;
    expect(() => assertUserDetailsKeys({ ...expected, roleAssignmentInfo: [group] }, expected)).toThrow();
  });

  test('assertSecurityHeaders tolerates missing headers', () => {
    assertSecurityHeaders('no-store', 'nosniff');
    assertSecurityHeaders();
  });

  test('shouldProcessUserDetails returns false for non-200 status', () => {
    expect(shouldProcessUserDetails(200)).toBe(true);
    expect(shouldProcessUserDetails(500)).toBe(false);
  });

  test('resolveUserInfo and formatAttachmentBody handle variants', () => {
    expect(resolveUserInfo({ userInfo: { id: 'user-1' } })).toEqual({ id: 'user-1' });
    expect(resolveUserInfo(undefined)).toEqual({});
    expect(formatAttachmentBody({ body: 'text' })).toBe('text');
    expect(formatAttachmentBody({ body: { key: 'value' } })).toContain('"key": "value"');
  });

  test('resolveHeader handles casing differences', () => {
    expect(resolveHeader({ 'content-type': 'app/json' }, 'content-type')).toBe('app/json');
    expect(resolveHeader({ 'Content-Type': 'app/json' }, 'content-type')).toBe('app/json');
    expect(resolveHeader({ 'CONTENT-TYPE': 'app/json' }, 'content-type')).toBe('app/json');
    expect(resolveHeader({}, 'content-type')).toBeUndefined();
  });

  test('applyExpiredCookies handles empty and populated arrays', async () => {
    let calls = 0;
    const ctx = {
      storageState: async () => {
        calls += 1;
      },
    };
    await applyExpiredCookies(ctx, []);
    expect(calls).toBe(0);
    await applyExpiredCookies(ctx, [{ name: 'cookie', value: '1', expires: 0 }]);
    expect(calls).toBe(1);
  });

  test('buildExpiredCookies handles missing cookies', () => {
    expect(buildExpiredCookies({ cookies: [{ name: 'c', value: '1', expires: 0 }] })).toHaveLength(1);
    expect(buildExpiredCookies({})).toEqual([]);
  });
});
