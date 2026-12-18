import fs from 'node:fs';
import path from 'node:path';

import { IdamPage } from '@hmcts/playwright-common';
import { chromium, request, type Browser, type BrowserContext, type Page } from '@playwright/test';
import * as lockfile from 'proper-lockfile';

import { completeIdamCredentialFlow } from '../../common/sessionCapture.js';
import config from './config.utils.js';
import { readUiStorageMetadata, resolveUiStoragePathForUser, writeUiStorageMetadata } from './storage-state.utils.js';
import { UserUtils } from './user.utils.js';

type EnsureStorageOptions = {
  strict?: boolean;
  baseUrl?: string;
};

type UiStorageIdentity = {
  userIdentifier: string;
  email: string;
  password: string;
};

const DEFAULT_UI_LOGIN_TIMEOUT_MS = 60_000;
const DEFAULT_UI_STORAGE_VALIDATION_TIMEOUT_MS = 15_000;
const DEFAULT_UI_BROWSER_CLOSE_TIMEOUT_MS = 5_000;
const UI_STORAGE_REFRESH_LOCK_MIN_RETRIES = 30;
const UI_STORAGE_REFRESH_LOCK_RETRY_BASE = {
  factor: 1.2,
  minTimeout: 1_000,
  maxTimeout: 5_000,
} as const;

const buildStorageRefreshLockPath = (storagePath: string): string => `${storagePath}.refresh.lock`;

const resolveLoginTimeoutMs = (): number => {
  const raw = process.env.PW_UI_LOGIN_TIMEOUT_MS;
  if (!raw) {
    return DEFAULT_UI_LOGIN_TIMEOUT_MS;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? DEFAULT_UI_LOGIN_TIMEOUT_MS : Math.max(5_000, parsed);
};

const resolveStorageValidationTimeoutMs = (): number => {
  const raw = process.env.PW_UI_STORAGE_VALIDATION_TIMEOUT_MS;
  if (!raw) {
    return DEFAULT_UI_STORAGE_VALIDATION_TIMEOUT_MS;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? DEFAULT_UI_STORAGE_VALIDATION_TIMEOUT_MS : Math.max(1_000, parsed);
};

const resolveBrowserCloseTimeoutMs = (): number => {
  const raw = process.env.PW_UI_BROWSER_CLOSE_TIMEOUT_MS;
  if (!raw) {
    return DEFAULT_UI_BROWSER_CLOSE_TIMEOUT_MS;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? DEFAULT_UI_BROWSER_CLOSE_TIMEOUT_MS : Math.max(1_000, parsed);
};

const calculateRetryBudgetMs = (retryOptions: {
  retries: number;
  factor: number;
  minTimeout: number;
  maxTimeout: number;
}): number =>
  Array.from({ length: retryOptions.retries }, (_unused, attemptIndex) =>
    Math.min(retryOptions.minTimeout * retryOptions.factor ** attemptIndex, retryOptions.maxTimeout)
  ).reduce((total, retryDelayMs) => total + retryDelayMs, 0);

const resolveRetryCountForBudget = (minimumBudgetMs: number): number => {
  let retries = UI_STORAGE_REFRESH_LOCK_MIN_RETRIES;
  while (
    calculateRetryBudgetMs({
      ...UI_STORAGE_REFRESH_LOCK_RETRY_BASE,
      retries,
    }) <= minimumBudgetMs
  ) {
    retries += 1;
  }
  return retries;
};

const resolveStorageRefreshLockOptions = (loginTimeoutMs = resolveLoginTimeoutMs()) => {
  const requiredWaitBudgetMs = loginTimeoutMs * 2;
  return {
    staleMs: loginTimeoutMs,
    retries: {
      ...UI_STORAGE_REFRESH_LOCK_RETRY_BASE,
      retries: resolveRetryCountForBudget(requiredWaitBudgetMs),
    },
  };
};

const withUiStorageStateRefreshLock = async <T>(storagePath: string, action: () => Promise<T>): Promise<T> => {
  const lockPath = buildStorageRefreshLockPath(storagePath);
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  fs.closeSync(fs.openSync(lockPath, 'a'));
  const lockOptions = resolveStorageRefreshLockOptions();
  const release = await lockfile.lock(lockPath, {
    retries: lockOptions.retries,
    stale: lockOptions.staleMs,
    realpath: false,
  });
  try {
    return await action();
  } finally {
    await release();
  }
};

const resolveStorageTtlMs = (): number => {
  const raw = process.env.PW_UI_STORAGE_TTL_MIN;
  if (!raw) {
    return 15 * 60_000;
  }
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    return 15 * 60_000;
  }
  return Math.max(0, parsed) * 60_000;
};

const hasRequiredAuthCookies = (cookies: { name: string }[]) => {
  const names = new Set(cookies.map((cookie) => cookie.name));
  return names.has('Idam.Session') && names.has('__auth__');
};

const hasExpiredAuthCookies = (cookies: { name: string; expires?: number }[]) => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  return cookies.some((cookie) => {
    if (!['Idam.Session', '__auth__'].includes(cookie.name)) {
      return false;
    }
    if (!cookie.expires || cookie.expires <= 0) {
      return false;
    }
    return cookie.expires <= nowSeconds;
  });
};

const shouldRefreshStorageState = async (
  storagePath: string,
  baseUrl: string,
  options?: {
    ignoreTtl?: boolean;
    validateAuthenticatedState?: (storagePath: string, baseUrl: string) => Promise<boolean>;
    expectedIdentity?: { userIdentifier: string; email: string };
  }
): Promise<boolean> => {
  if (!fs.existsSync(storagePath)) {
    return true;
  }

  try {
    const state = JSON.parse(fs.readFileSync(storagePath, 'utf8'));
    const cookies = Array.isArray(state.cookies) ? state.cookies : [];
    if (!hasRequiredAuthCookies(cookies)) {
      return true;
    }
    if (hasExpiredAuthCookies(cookies)) {
      return true;
    }
  } catch {
    return true;
  }

  const expectedIdentity = options?.expectedIdentity;
  if (expectedIdentity) {
    const metadata = readUiStorageMetadata(storagePath);
    if (
      !metadata ||
      metadata.userIdentifier !== expectedIdentity.userIdentifier.trim() ||
      metadata.email !== expectedIdentity.email.trim().toLowerCase()
    ) {
      return true;
    }
  }

  if (options?.ignoreTtl) {
    const stillAuthenticated = await (options.validateAuthenticatedState ?? isStorageStateAuthenticated)(storagePath, baseUrl);
    return !stillAuthenticated;
  }

  const ttlMs = resolveStorageTtlMs();
  if (ttlMs <= 0) {
    return true;
  }

  const ageMs = Date.now() - fs.statSync(storagePath).mtimeMs;
  if (ageMs <= ttlMs) {
    return false;
  }

  const stillAuthenticated = await isStorageStateAuthenticated(storagePath, baseUrl);
  return !stillAuthenticated;
};

const waitForIdamLogin = async (page: Page) => {
  const usernameInput = page
    .locator(
      'input#username, input[name="username"], input[type="email"], input#email, input[name="email"], input[name="emailAddress"], input[autocomplete="email"]'
    )
    .first();
  const appReady = page.locator('exui-header, exui-case-home');
  const timeoutMs = resolveLoginTimeoutMs();

  const outcome = await Promise.race([
    usernameInput.waitFor({ state: 'visible', timeout: timeoutMs }).then(() => 'login'),
    appReady
      .first()
      .waitFor({ state: 'visible', timeout: timeoutMs })
      .then(() => 'app'),
  ]).catch(() => null);

  if (outcome === 'app') {
    return null;
  }

  if (outcome !== 'login') {
    const location = new URL(page.url());
    throw new Error(`Login page did not render at ${location.origin}${location.pathname}`);
  }

  return usernameInput;
};

const waitForAuthCookies = async (
  context: BrowserContext,
  timeoutMs = resolveLoginTimeoutMs()
): Promise<{ ok: boolean; reason?: string }> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cookies = await context.cookies();
    if (hasRequiredAuthCookies(cookies)) {
      return { ok: true };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { ok: false, reason: 'Required auth cookies were not observed before timeout' };
};

const isStorageStateAuthenticated = async (storagePath: string, baseUrl: string): Promise<boolean> => {
  const requestContext = await request.newContext({
    baseURL: baseUrl,
    storageState: storagePath,
    ignoreHTTPSErrors: true,
  });
  try {
    const response = await requestContext.get('/api/user/details', {
      failOnStatusCode: false,
      timeout: resolveStorageValidationTimeoutMs(),
    });
    return response.ok();
  } catch {
    return false;
  } finally {
    await requestContext.dispose();
  }
};

const closeContextSafely = async (context: BrowserContext): Promise<void> => {
  try {
    await context.close();
  } catch {
    // no-op
  }
};

const closeBrowserSafely = async (browser: Browser): Promise<void> => {
  const timeoutMs = resolveBrowserCloseTimeoutMs();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      browser.close(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // no-op
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};

export async function ensureUiStorageStateForIdentity(
  identity: UiStorageIdentity,
  options?: EnsureStorageOptions
): Promise<string> {
  const storagePath = resolveUiStoragePathForUser(identity.userIdentifier, { email: identity.email });
  const baseUrl =
    options?.baseUrl ?? config.urls.baseURL ?? config.urls.exuiDefaultUrl ?? 'https://manage-case.aat.platform.hmcts.net';
  const strict = options?.strict ?? false;

  const shouldRefresh = await shouldRefreshStorageState(storagePath, baseUrl, {
    ignoreTtl: strict,
    expectedIdentity: {
      userIdentifier: identity.userIdentifier,
      email: identity.email,
    },
  });
  if (!shouldRefresh) {
    return storagePath;
  }

  await withUiStorageStateRefreshLock(storagePath, async () => {
    const refreshStillRequired = await shouldRefreshStorageState(storagePath, baseUrl, {
      ignoreTtl: strict,
      expectedIdentity: {
        userIdentifier: identity.userIdentifier,
        email: identity.email,
      },
    });
    if (!refreshStillRequired) {
      return;
    }

    fs.mkdirSync(path.dirname(storagePath), { recursive: true });

    const browser = await chromium.launch();
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    page.setDefaultTimeout(resolveLoginTimeoutMs());
    const loginUrl = new URL('/auth/login', baseUrl);
    let rejectedCallbackStatus: number | undefined;
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (url.origin === loginUrl.origin && url.pathname === '/oauth2/callback' && response.status() >= 400) {
        rejectedCallbackStatus = response.status();
      }
    });

    try {
      const loginResponse = await page.goto(loginUrl.href, { waitUntil: 'domcontentloaded' });
      if (loginResponse && loginResponse.status() >= 400) {
        throw new Error(`UI sign-in entry returned HTTP ${loginResponse.status()} at ${loginUrl.origin}`);
      }

      const usernameInput = await waitForIdamLogin(page);
      if (usernameInput) {
        const idamPage = new IdamPage(page);
        await completeIdamCredentialFlow(page, idamPage, usernameInput, identity.email, identity.password);
        if (typeof (idamPage as unknown as { waitForSpinner?: () => Promise<void> }).waitForSpinner === 'function') {
          await (idamPage as unknown as { waitForSpinner: () => Promise<void> }).waitForSpinner();
        } else {
          await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => undefined);
        }
      }

      if (rejectedCallbackStatus !== undefined) {
        throw new Error(`UI sign-in callback returned HTTP ${rejectedCallbackStatus} at ${loginUrl.origin}`);
      }
      const authCookies = await waitForAuthCookies(context);
      if (!authCookies.ok) {
        throw new Error(`UI login failed for ${identity.userIdentifier}: ${authCookies.reason ?? 'unknown reason'}`);
      }

      const tempStoragePath = `${storagePath}.${process.pid}.${Date.now()}.tmp`;
      await context.storageState({ path: tempStoragePath });
      fs.renameSync(tempStoragePath, storagePath);
      writeUiStorageMetadata(storagePath, {
        userIdentifier: identity.userIdentifier,
        email: identity.email,
      });
    } finally {
      await closeContextSafely(context);
      await closeBrowserSafely(browser);
    }
  });

  if (strict) {
    const authenticated = await isStorageStateAuthenticated(storagePath, baseUrl);
    if (!authenticated) {
      throw new Error(`Storage state validation failed for ${identity.userIdentifier} at ${baseUrl}`);
    }
  }

  return storagePath;
}

export async function ensureUiStorageStateForUser(userIdentifier: string, options?: EnsureStorageOptions): Promise<string> {
  const userUtils = new UserUtils();
  const credentials = userUtils.getUserCredentials(userIdentifier);
  return ensureUiStorageStateForIdentity(
    {
      userIdentifier,
      email: credentials.email,
      password: credentials.password,
    },
    options
  );
}

export const __test__ = {
  buildStorageRefreshLockPath,
  calculateRetryBudgetMs,
  defaultUiLoginTimeoutMs: DEFAULT_UI_LOGIN_TIMEOUT_MS,
  resolveLoginTimeoutMs,
  resolveBrowserCloseTimeoutMs,
  resolveStorageRefreshLockOptions,
  shouldRefreshStorageState,
  uiStorageRefreshLockRetries: resolveStorageRefreshLockOptions(DEFAULT_UI_LOGIN_TIMEOUT_MS).retries,
  uiStorageRefreshLockStaleMs: resolveStorageRefreshLockOptions(DEFAULT_UI_LOGIN_TIMEOUT_MS).staleMs,
  withUiStorageStateRefreshLock,
};
