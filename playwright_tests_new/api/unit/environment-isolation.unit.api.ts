import path from 'node:path';

import { expect, test } from '@playwright/test';

import { resolveUiStorageDirectory } from '../../E2E/utils/storage-state.utils.js';
import { resolveDynamicOrganisationCacheDirectory } from '../../E2E/utils/test-setup/dynamicOrganisationResolver.js';
import { resolveWelshLanguageLeaseRoot } from '../../integration/helpers/welshLanguageSession.helper.js';

test.describe('environment-scoped Playwright state', { tag: '@svc-internal' }, () => {
  test('derives UI storage, Welsh leases, and dynamic-organisation cache from the selected session directory', () => {
    const sessionDirectory = path.join(process.cwd(), '.sessions', 'demo', 'manage-case.demo', 'run-test');
    const env = {
      PW_SESSION_DIR: sessionDirectory,
      PW_DYNAMIC_ORGANISATION_CACHE_DIR: path.join(sessionDirectory, 'dynamic-organisations'),
    } as NodeJS.ProcessEnv;

    expect(resolveUiStorageDirectory(env)).toBe(path.join(sessionDirectory, 'ui-storage'));
    expect(resolveWelshLanguageLeaseRoot(env)).toBe(path.join(sessionDirectory, 'welsh-language-leases'));
    expect(resolveDynamicOrganisationCacheDirectory(env)).toBe(path.join(sessionDirectory, 'dynamic-organisations'));
  });

  test('does not share state roots between two environment profiles', () => {
    const aat = path.join(process.cwd(), '.sessions', 'aat', 'manage-case.aat', 'run-aat');
    const demo = path.join(process.cwd(), '.sessions', 'demo', 'manage-case.demo', 'run-demo');

    expect(resolveUiStorageDirectory({ PW_SESSION_DIR: aat })).not.toBe(resolveUiStorageDirectory({ PW_SESSION_DIR: demo }));
    expect(resolveWelshLanguageLeaseRoot({ PW_SESSION_DIR: aat })).not.toBe(
      resolveWelshLanguageLeaseRoot({ PW_SESSION_DIR: demo })
    );
  });
});
