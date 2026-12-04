import { expect } from '@playwright/test';
import { test } from './utils/legacy-session-test.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promises as fsp } from 'node:fs';

import { CookieUtils } from '../E2E/utils/cookie.utils.js';
import { UserUtils } from '../E2E/utils/user.utils.js';
import type { IdamPage } from '@hmcts/playwright-common';
import { isSessionFresh, loadSessionCookies, __test__ as sessionCaptureTest } from '../common/sessionCapture.js';
import { resolveSessionStorageKey } from '../common/sessionIdentity.js';
import type { BrowserContext, Cookie } from 'playwright-core';
import { withEnv } from './utils/testEnv';

const mockPassword = process.env.PW_MOCK_PASSWORD ?? String(Date.now());
const unavailableApiBootstrap = async () => ({
  status: 'unavailable' as const,
  stage: 'configuration' as const,
  reason: 'browser fallback coverage',
});
const baseCookie = (name: string, value: string): Cookie => ({
  name,
  value,
  domain: 'example.test',
  path: '/',
  expires: -1,
  httpOnly: false,
  secure: false,
  sameSite: 'Lax',
});

test.describe('Session and cookie utilities coverage', { tag: '@svc-internal' }, () => {
  test('isSessionFresh returns false when stat fails', () => {
    const fsStub = {
      existsSync: () => true,
      statSync: () => {
        throw new Error('boom');
      },
    } as any;
    expect(isSessionFresh('session.json', 1000, { fs: fsStub, now: () => 1000 })).toBe(false);
  });

  test('UserUtils returns credentials for known users and errors on unknown', () => {
    return withEnv(
      {
        PW_IAC_CASEOFFICER_R1_EMAIL: 'caseofficer-r1@example.test',
        PW_IAC_CASEOFFICER_R1_PASSWORD: mockPassword,
        PW_IAC_JUDGE_WA_R1_EMAIL: undefined,
        PW_IAC_JUDGE_WA_R1_PASSWORD: undefined,
        IAC_CASEOFFICER_R1_USERNAME: undefined,
        IAC_CASEOFFICER_R1_PASSWORD: undefined,
        IAC_JUDGE_WA_R1_USERNAME: undefined,
        IAC_JUDGE_WA_R1_PASSWORD: undefined,
      },
      () => {
        const userUtils = new UserUtils();
        const creds = userUtils.getUserCredentials('IAC_CaseOfficer_R1');
        expect(creds.email).toContain('@');
        expect(creds.password).toBeTruthy();
        expect(() => userUtils.getUserCredentials('UNKNOWN_USER')).toThrow('User "UNKNOWN_USER" not found');
        expect(() => userUtils.getUserCredentials('IAC_Judge_WA_R1')).toThrow('credentials are missing');
      }
    );
  });

  test('CookieUtils writes and updates session files', async () => {
    const cookieUtils = new CookieUtils();
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'cookie-utils-'));
    const sessionPath = path.join(tmpDir, 'session.json');

    const initial = { cookies: [baseCookie('__userid__', 'user-1')] };
    await fsp.writeFile(sessionPath, JSON.stringify(initial), 'utf8');
    await cookieUtils.addManageCasesAnalyticsCookie(sessionPath);
    const updated = JSON.parse(await fsp.readFile(sessionPath, 'utf8'));
    const added = updated.cookies.find((cookie: any) => cookie.name === 'hmcts-exui-cookies-user-1-mc-accepted');
    expect(added).toBeDefined();
    expect(added.value).toBe('true');

    const noUserPath = path.join(tmpDir, 'no-user.json');
    cookieUtils.writeManageCasesSession(noUserPath, [baseCookie('other', '1')]);
    const noUserState = JSON.parse(await fsp.readFile(noUserPath, 'utf8'));
    expect(noUserState.cookies).toHaveLength(1);

    const withUserPath = path.join(tmpDir, 'with-user.json');
    cookieUtils.writeManageCasesSession(withUserPath, [baseCookie('__userid__', 'user-2')]);
    const withUserState = JSON.parse(await fsp.readFile(withUserPath, 'utf8'));
    const withUserCookie = withUserState.cookies.find((cookie: any) => cookie.name === 'hmcts-exui-cookies-user-2-mc-accepted');
    expect(withUserCookie).toBeDefined();
    expect(withUserCookie.value).toBe('true');

    const nestedPath = path.join(tmpDir, 'nested', 'session.json');
    cookieUtils.writeManageCasesSession(nestedPath, [baseCookie('__userid__', 'user-3')]);
    const nestedState = JSON.parse(await fsp.readFile(nestedPath, 'utf8'));
    expect(nestedState.cookies.find((cookie: any) => cookie.name === 'hmcts-exui-cookies-user-3-mc-accepted')).toBeDefined();

    const noUserAnalyticsPath = path.join(tmpDir, 'no-user-analytics.json');
    await fsp.writeFile(noUserAnalyticsPath, JSON.stringify({ cookies: [baseCookie('other', '1')] }), 'utf8');
    await cookieUtils.addManageCasesAnalyticsCookie(noUserAnalyticsPath);
    const noUserAnalytics = JSON.parse(await fsp.readFile(noUserAnalyticsPath, 'utf8'));
    expect(noUserAnalytics.cookies.length).toBe(2);
  });

  test('CookieUtils surfaces errors when session data is invalid', async () => {
    const cookieUtils = new CookieUtils();
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'cookie-utils-error-'));
    const badPath = path.join(tmpDir, 'bad.json');
    await fsp.writeFile(badPath, '{bad-json', 'utf8');
    await expect(cookieUtils.addManageCasesAnalyticsCookie(badPath)).rejects.toThrow('Failed to read or write session data');

    const failingFs = {
      readFileSync: fs.readFileSync,
      writeFileSync: () => {
        throw new Error('write failed');
      },
      existsSync: fs.existsSync,
      mkdirSync: fs.mkdirSync,
    };
    const cookieUtilsFailing = new CookieUtils(failingFs);
    expect(() => cookieUtilsFailing.writeManageCasesSession(path.join(tmpDir, 'fail.json'), [])).toThrow(
      'Failed to write session file'
    );
  });

  test('sessionCapture helpers handle fresh, stale, and missing sessions', async () => {
    await withEnv(
      {
        PW_IAC_CASEOFFICER_R1_EMAIL: 'caseofficer-r1@example.test',
        PW_IAC_CASEOFFICER_R1_PASSWORD: mockPassword,
      },
      async () => {
        const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-utils-'));
        const originalCwd = process.cwd();
        process.chdir(tmpDir);
        try {
          const sessionsDir = path.join(tmpDir, '.sessions');
          await fsp.mkdir(sessionsDir, { recursive: true });

          const userUtils = new UserUtils();
          const storageKey = resolveSessionStorageKey('IAC_CaseOfficer_R1', { userUtils });
          const storagePath = path.join(sessionsDir, `${storageKey}.storage.json`);

          expect(isSessionFresh(storagePath)).toBe(false);

          await fsp.writeFile(
            storagePath,
            JSON.stringify({
              cookies: [baseCookie('Idam.Session', 'session'), baseCookie('__auth__', 'auth')],
            }),
            'utf8'
          );
          expect(isSessionFresh(storagePath, 60 * 1000)).toBe(true);

          const oldTime = Date.now() - 10 * 60 * 1000;
          await fsp.utimes(storagePath, oldTime / 1000, oldTime / 1000);
          expect(isSessionFresh(storagePath, 60 * 1000)).toBe(false);

          const loaded = loadSessionCookies('IAC_CaseOfficer_R1');
          expect(loaded.cookies.length).toBe(2);

          await fsp.writeFile(storagePath, JSON.stringify({ cookies: {} }), 'utf8');
          expect(() => loadSessionCookies('IAC_CaseOfficer_R1')).toThrow('Storage file corrupted');
          expect(await fsp.readFile(storagePath, 'utf8')).toBe(JSON.stringify({ cookies: {} }));

          await fsp.writeFile(storagePath, JSON.stringify({ origins: [] }), 'utf8');
          expect(() => loadSessionCookies('IAC_CaseOfficer_R1')).toThrow('Storage file corrupted');
          expect(await fsp.readFile(storagePath, 'utf8')).toBe(JSON.stringify({ origins: [] }));

          await fsp.writeFile(storagePath, '{bad-json', 'utf8');
          expect(() => loadSessionCookies('IAC_CaseOfficer_R1')).toThrow('Storage file corrupted');
          expect(await fsp.readFile(storagePath, 'utf8')).toBe('{bad-json');

          await fsp.rm(storagePath, { force: true });
          expect(() => loadSessionCookies('IAC_CaseOfficer_R1')).toThrow('Failed parsing storage file');
        } finally {
          process.chdir(originalCwd);
        }
      }
    );
  });

  test('isSessionFresh rejects sessions whose auth cookies target a different host', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-target-'));
    const sessionPath = path.join(tmpDir, 'session.storage.json');

    const aatCookies = [
      { ...baseCookie('Idam.Session', 'aat-session'), domain: 'idam-web-public.aat.platform.hmcts.net' },
      { ...baseCookie('__auth__', 'aat-auth'), domain: 'manage-case.aat.platform.hmcts.net' },
    ];

    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: aatCookies }), 'utf8');

    expect(
      isSessionFresh(sessionPath, 60 * 1000, {
        targetUrl: 'http://localhost:3000',
        idamUrl: 'https://idam-web-public.aat.platform.hmcts.net',
      })
    ).toBe(false);
    expect(
      isSessionFresh(sessionPath, 60 * 1000, {
        targetUrl: 'https://manage-case.aat.platform.hmcts.net',
        idamUrl: 'https://idam-web-public.aat.platform.hmcts.net',
      })
    ).toBe(true);

    const localCookies = [
      { ...baseCookie('Idam.Session', 'local-session'), domain: 'localhost' },
      { ...baseCookie('__auth__', 'local-auth'), domain: 'localhost' },
    ];

    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: localCookies }), 'utf8');
    expect(
      isSessionFresh(sessionPath, 60 * 1000, {
        targetUrl: 'http://localhost:3000',
        idamUrl: 'http://localhost:3000',
      })
    ).toBe(true);
  });

  test('isSessionFresh preserves host-only and dotted-domain cookie semantics', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-cookie-domain-'));
    const sessionPath = path.join(tmpDir, 'session.storage.json');
    const targetUrl = 'https://manage.example.test';
    const idamUrl = 'https://idam.example.test';
    const parentDomainCookies = [
      { ...baseCookie('Idam.Session', 'session'), domain: 'example.test' },
      { ...baseCookie('__auth__', 'auth'), domain: 'example.test' },
    ];

    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: parentDomainCookies }), 'utf8');
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    const dottedDomainCookies = parentDomainCookies.map((cookie) => ({ ...cookie, domain: '.example.test' }));
    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: dottedDomainCookies }), 'utf8');
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(true);
  });

  test('isSessionFresh rejects incomplete and expired authentication state', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-auth-contract-'));
    const sessionPath = path.join(tmpDir, 'session.storage.json');
    const targetUrl = 'https://manage-case.example.test';
    const idamUrl = 'https://idam.example.test';
    const idamCookie = { ...baseCookie('Idam.Session', 'session'), domain: 'idam.example.test' };
    const authCookie = { ...baseCookie('__auth__', 'auth'), domain: 'manage-case.example.test' };
    const nowSeconds = Math.floor(Date.now() / 1_000);

    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: [idamCookie] }), 'utf8');
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: [authCookie] }), 'utf8');
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    await fsp.writeFile(
      sessionPath,
      JSON.stringify({ cookies: [{ ...idamCookie, expires: nowSeconds + 60 }, authCookie] }),
      'utf8'
    );
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    await fsp.writeFile(
      sessionPath,
      JSON.stringify({ cookies: [idamCookie, { ...authCookie, expires: nowSeconds + 60 }] }),
      'utf8'
    );
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    const expiredAuthCookie = { ...authCookie, expires: nowSeconds - 1 };
    await fsp.writeFile(
      sessionPath,
      JSON.stringify({ cookies: [idamCookie, expiredAuthCookie, baseCookie('analytics', 'valid')] }),
      'utf8'
    );
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);

    const malformedIdamCookie = { ...idamCookie, expires: undefined };
    await fsp.writeFile(sessionPath, JSON.stringify({ cookies: [malformedIdamCookie, authCookie] }), 'utf8');
    expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);
  });

  test('rejects empty or whitespace-only authentication cookie values before reuse or persistence', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-empty-auth-cookie-'));
    const sessionPath = path.join(tmpDir, 'session.storage.json');
    const targetUrl = 'https://manage-case.example.test';
    const idamUrl = 'https://idam.example.test';
    const idamCookie = { ...baseCookie('Idam.Session', 'session'), domain: 'idam.example.test' };
    const authCookie = { ...baseCookie('__auth__', 'auth'), domain: 'manage-case.example.test' };

    for (const invalidCookieValue of ['', '   ']) {
      for (const invalidCookieName of ['Idam.Session', '__auth__'] as const) {
        const cookies = [idamCookie, authCookie].map((cookie) =>
          cookie.name === invalidCookieName ? { ...cookie, value: invalidCookieValue } : cookie
        );
        await fsp.writeFile(sessionPath, JSON.stringify({ cookies }), 'utf8');

        expect(isSessionFresh(sessionPath, 60 * 1000, { targetUrl, idamUrl })).toBe(false);
        await expect(
          sessionCaptureTest.requirePersistableSessionCookies(
            { cookies: async () => cookies } as Pick<BrowserContext, 'cookies'>,
            'BLANK_AUTH_COOKIE',
            targetUrl,
            idamUrl
          )
        ).rejects.toThrow('Cannot persist unauthenticated session');
      }
    }
  });

  test('loadSessionCookies uses explicit sessionKey for dynamic identities', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-identity-'));
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const sessionsDir = path.join(tmpDir, '.sessions');
      await fsp.mkdir(sessionsDir, { recursive: true });
      const identity = {
        userIdentifier: 'EMPLOYMENT_DYNAMIC_CASEWORKER',
        email: 'dynamic@example.test',
        password: 'secret',
        sessionKey: 'dynamic-employment-user-123',
      };
      const storagePath = path.join(sessionsDir, `${resolveSessionStorageKey(identity)}.storage.json`);
      await fsp.writeFile(storagePath, JSON.stringify({ cookies: [baseCookie('session', 'value')] }), 'utf8');

      const loaded = loadSessionCookies(identity);

      expect(loaded.storageFile).toBe(storagePath);
      expect(loaded.cookies).toHaveLength(1);
    } finally {
      process.chdir(originalCwd);
    }
  });

  test('session freshness max age defaults to one hour and honors env override', () => {
    expect(sessionCaptureTest.resolveSessionMaxAgeMs({} as NodeJS.ProcessEnv)).toBe(60 * 60 * 1000);
    expect(sessionCaptureTest.resolveSessionMaxAgeMs({ PW_SESSION_MAX_AGE_MS: '120000' } as NodeJS.ProcessEnv)).toBe(120000);
    expect(sessionCaptureTest.resolveSessionMaxAgeMs({ PW_SESSION_MAX_AGE_MS: '0' } as NodeJS.ProcessEnv)).toBe(60 * 60 * 1000);
    expect(sessionCaptureTest.resolveSessionMaxAgeMs({ PW_SESSION_MAX_AGE_MS: 'bad' } as NodeJS.ProcessEnv)).toBe(60 * 60 * 1000);
  });

  test('persistSession writes cookies and surfaces errors', async () => {
    const tmpDir = await fsp.mkdtemp(path.join(process.cwd(), 'test-results', 'session-persist-'));
    const sessionPath = path.join(tmpDir, 'session.json');
    const ctx = {
      addCookies: async () => {},
      storageState: async () => ({}),
    };
    const cookieUtils = {
      writeManageCasesSession: (pathValue: string, cookies: any[]) => {
        fs.writeFileSync(pathValue, JSON.stringify({ cookies }), 'utf8');
      },
    } as any;

    await sessionCaptureTest.persistSession(sessionPath, [baseCookie('a', 'b')], ctx as any, 'user', {
      cookieUtils,
      fs,
    });

    await expect(
      sessionCaptureTest.persistSession(sessionPath, [], ctx as any, 'user', {
        cookieUtils: {
          writeManageCasesSession: () => {
            throw new Error('boom');
          },
        } as any,
        fs,
      })
    ).rejects.toThrow('boom');
  });

  test('sessionCaptureWith skips fresh sessions and handles header wait failures', async () => {
    let mkdirCalls = 0;
    const fsStub = {
      existsSync: () => false,
      mkdirSync: () => {
        mkdirCalls += 1;
      },
      writeFileSync: () => {},
    } as any;

    const lockfileStub = {
      lock: async () => async () => {},
    } as any;

    const userUtils = {
      getUserCredentials: () => ({ email: 'user@example.com', password: mockPassword }),
    } as any;

    await sessionCaptureTest.sessionCaptureWith(['USER'], {
      fs: fsStub,
      userUtils,
      isSessionFresh: () => true,
      lockfile: lockfileStub,
    });
    expect(mkdirCalls).toBe(2); // Called once per sessionCaptureWith invocation

    let persistCalls = 0;
    const pageState = {
      currentUrl: 'https://example.test/login',
      loggedIn: false,
    };
    const performLogin = () => {
      pageState.loggedIn = true;
      pageState.currentUrl = 'https://example.test/cases';
    };
    const createLocator = (
      key: string,
      handlers: {
        isVisible?: () => Promise<boolean>;
        waitFor?: () => Promise<void>;
        fill?: () => Promise<void>;
        press?: () => Promise<void>;
        click?: () => Promise<void>;
      }
    ) => {
      const locator = {
        first: () => locator,
        // Chaining methods are used by @hmcts/playwright-common's IdamPage constructor (visibleSubmitBtn).
        filter: () => locator,
        isVisible: async () => (handlers.isVisible ? handlers.isVisible() : false),
        waitFor: async () => {
          if (!handlers.waitFor) {
            throw new Error(`Unexpected waitFor on locator ${key}`);
          }
          return handlers.waitFor();
        },
        fill: async () => {
          if (!handlers.fill) {
            throw new Error(`Unexpected fill on locator ${key}`);
          }
          return handlers.fill();
        },
        press: async () => {
          if (!handlers.press) {
            throw new Error(`Unexpected press on locator ${key}`);
          }
          return handlers.press();
        },
        click: async () => {
          if (!handlers.click) {
            throw new Error(`Unexpected click on locator ${key}`);
          }
          return handlers.click();
        },
      };
      return locator;
    };
    const usernameLocator = createLocator('idam-username', {
      isVisible: async () => !pageState.loggedIn,
      waitFor: async () => undefined,
      fill: async () => undefined,
    });
    const passwordLocator = createLocator('idam-password', {
      isVisible: async () => !pageState.loggedIn,
      fill: async () => undefined,
      press: async () => performLogin(),
    });
    const submitLocator = createLocator('idam-submit', {
      isVisible: async () => !pageState.loggedIn,
      click: async () => performLogin(),
    });
    const shellLocator = createLocator('exui-shell', {
      waitFor: async () => new Promise<void>(() => undefined),
    });
    const headerLocator = createLocator('exui-header', {
      isVisible: async () => false,
      waitFor: async () => {
        throw new Error('missing header');
      },
    });
    const createCaseLinkLocator = createLocator('create-case-link', {
      isVisible: async () => false,
    });
    const caseListLinkLocator = createLocator('case-list-link', {
      isVisible: async () => false,
    });
    const nextStepLocator = createLocator('case-action-dropdown', {
      isVisible: async () => false,
    });
    const jurisdictionLocator = createLocator('jurisdiction-select', {
      isVisible: async () => false,
    });
    const acceptCookiesLocator = createLocator('accept-cookies', {
      isVisible: async () => false,
    });
    const signInHeadingLocator = createLocator('sign-in-heading', {
      isVisible: async () => false,
    });
    const hiddenFallbackLocator = createLocator('hidden-fallback', {
      isVisible: async () => false,
    });
    const resolveSelectorLocator = (selector: string) => {
      switch (selector) {
        case '[data-testid="idam-username-input"], #username, input[name="username"], input[type="email"]':
        case 'input#email, input[name="email"], input[name="emailAddress"], input[autocomplete="email"]':
          return usernameLocator;
        case '[data-testid="idam-password-input"], #password, input[name="password"], input[type="password"]':
        case 'input#password, input[name="password"], input[type="password"]':
          return passwordLocator;
        case 'button:has-text("Sign in"), button:has-text("Continue")':
        case '[data-testid="idam-submit-button"], [name="save"], button[type="submit"], input[type="submit"]':
          return submitLocator;
        case 'exui-header, exui-case-home':
          return shellLocator;
        case 'exui-header':
          return headerLocator;
        case '#next-step':
          return nextStepLocator;
        case '#cc-jurisdiction':
          return jurisdictionLocator;
        case 'exui-service-down':
          return hiddenFallbackLocator;
        default:
          throw new Error(`Unexpected selector ${selector}`);
      }
    };
    const resolveRoleLocator = (role: string, name: string) => {
      if (role === 'button' && name === '/accept (additional|analytics) cookies/i') {
        return acceptCookiesLocator;
      }
      if (role === 'button' && name === '/^(continue|sign in)$/i') {
        return submitLocator;
      }
      if (role === 'link' && name === 'Create case') {
        return createCaseLinkLocator;
      }
      if (role === 'link' && name === 'Case list') {
        return caseListLinkLocator;
      }
      if (role === 'heading' && name === 'Sign in or create an account') {
        return signInHeadingLocator;
      }
      if (role === 'heading' && name === '/something went wrong/i') {
        return hiddenFallbackLocator;
      }
      throw new Error(`Unexpected role locator ${role}:${name}`);
    };
    const page = {
      goto: async () => {
        pageState.currentUrl = 'https://example.test/login';
      },
      url: () => pageState.currentUrl,
      locator: (selector: string) => resolveSelectorLocator(selector),
      getByRole: (role: string, options?: { name?: string | RegExp }) =>
        resolveRoleLocator(role, options?.name instanceof RegExp ? options.name.toString() : String(options?.name ?? '')),
      waitForSelector: async (selector: string) => {
        if (selector === 'exui-header') {
          throw new Error('missing header');
        }
        throw new Error(`Unexpected waitForSelector ${selector}`);
      },
      waitForLoadState: async () => {},
      waitForTimeout: async () => {},
    } as any;
    const context = {
      newPage: async () => page,
      cookies: async () =>
        pageState.loggedIn ? [baseCookie('Idam.Session', 'session-1'), baseCookie('__auth__', 'auth-1')] : [],
      addCookies: async () => {},
      close: async () => {},
      storageState: async () => ({}),
    } as any;
    page.context = () => context;
    const browser = {
      newContext: async () => context,
      close: async () => {},
    } as any;
    const chromiumOk = {
      launch: async () => browser,
    } as any;
    const idamPageFactory = (() => ({
      usernameInput: usernameLocator,
      passwordInput: passwordLocator,
      submitBtn: submitLocator,
      login: async () => {
        performLogin();
      },
    })) as unknown as (page: any) => IdamPage;
    await sessionCaptureTest.sessionCaptureWith(['USER'], {
      fs: fsStub,
      userUtils,
      isSessionFresh: () => false,
      bootstrapApiSession: unavailableApiBootstrap,
      chromiumLauncher: chromiumOk,
      idamPageFactory,
      persistSession: async () => {
        persistCalls += 1;
      },
      env: { TEST_URL: 'https://example.test' } as NodeJS.ProcessEnv,
      config: { urls: { exuiDefaultUrl: 'https://example.test' } } as any,
      lockfile: lockfileStub,
    });
    expect(persistCalls).toBe(1);
  });

  test('sessionCaptureWith surfaces launch failures', async () => {
    const fsStub = {
      existsSync: () => true,
      mkdirSync: () => {},
      writeFileSync: () => {},
    } as any;
    const lockfileStub = {
      lock: async () => async () => {},
    } as any;
    const userUtils = {
      getUserCredentials: () => ({ email: 'user@example.com', password: mockPassword }),
    } as any;
    const chromiumLauncher = {
      launch: async () => {
        throw new Error('launch failed');
      },
    } as any;
    await expect(
      sessionCaptureTest.sessionCaptureWith(['USER'], {
        fs: fsStub,
        userUtils,
        isSessionFresh: () => false,
        bootstrapApiSession: unavailableApiBootstrap,
        chromiumLauncher,
        lockfile: lockfileStub,
      })
    ).rejects.toThrow('launch failed');
  });

  test('sessionCaptureWith surfaces login failures', async () => {
    const fsStub = {
      existsSync: () => true,
      mkdirSync: () => {},
      writeFileSync: () => {},
    } as any;
    const lockfileStub = {
      lock: async () => async () => {},
    } as any;
    const userUtils = {
      getUserCredentials: () => ({ email: 'user@example.com', password: mockPassword }),
    } as any;
    const acceptCookiesLocator = {
      first: () => acceptCookiesLocator,
      isVisible: async () => false,
    };
    const shellLocator = {
      first: () => shellLocator,
      waitFor: async () => {
        throw new Error('missing shell');
      },
    };
    const hiddenFallbackLocator = {
      first: () => hiddenFallbackLocator,
      isVisible: async () => false,
    };
    const page = {
      goto: async () => {},
      url: () => 'https://example.test/login',
      locator: (selector: string) => {
        if (selector === 'exui-header, exui-case-home') {
          return shellLocator;
        }
        if (selector === 'exui-header') {
          return shellLocator;
        }
        if (selector === 'input#email, input[name="email"], input[name="emailAddress"], input[autocomplete="email"]') {
          return hiddenFallbackLocator;
        }
        if (selector === 'button:has-text("Sign in"), button:has-text("Continue")') {
          return hiddenFallbackLocator;
        }
        if (selector === '[data-testid="idam-submit-button"], [name="save"], button[type="submit"], input[type="submit"]') {
          return hiddenFallbackLocator;
        }
        if (selector === 'exui-service-down') {
          return hiddenFallbackLocator;
        }
        throw new Error(`Unexpected selector ${selector}`);
      },
      getByRole: (role: string, options?: { name?: string | RegExp }) => {
        if (role === 'button' && options?.name instanceof RegExp) {
          return acceptCookiesLocator;
        }
        throw new Error(`Unexpected role ${role}`);
      },
      waitForLoadState: async () => {},
      waitForTimeout: async () => {},
      waitForSelector: async () => {},
    } as any;
    const context = {
      newPage: async () => page,
      cookies: async () => [],
      addCookies: async () => {},
      storageState: async () => ({}),
    } as any;
    const browser = {
      newContext: async () => context,
      close: async () => {},
    } as any;
    const chromiumOk = {
      launch: async () => browser,
    } as any;
    const usernameInput = {
      first: () => usernameInput,
      isVisible: async () => true,
      waitFor: async () => {},
      fill: async () => {},
    };
    const passwordInput = {
      first: () => passwordInput,
      fill: async () => {},
      press: async () => {
        throw new Error('login failed');
      },
    };
    const submitBtn = {
      first: () => submitBtn,
      filter: () => submitBtn,
      isVisible: async () => true,
      click: async () => {
        throw new Error('login failed');
      },
    };
    const idamPageFactory = (() => ({
      usernameInput,
      passwordInput,
      submitBtn,
      login: async () => {
        throw new Error('login failed');
      },
    })) as unknown as (page: any) => IdamPage;
    await expect(
      sessionCaptureTest.sessionCaptureWith(['USER'], {
        fs: fsStub,
        userUtils,
        isSessionFresh: () => false,
        bootstrapApiSession: unavailableApiBootstrap,
        chromiumLauncher: chromiumOk,
        idamPageFactory,
        persistSession: async () => {},
        env: { TEST_URL: 'https://example.test' } as NodeJS.ProcessEnv,
        config: { urls: { exuiDefaultUrl: 'https://example.test' } } as any,
        lockfile: lockfileStub,
      })
    ).rejects.toThrow(/login failed/i);
  });

  test('sessionCaptureWith reuses a freshly written session instead of waiting on a held lock', async () => {
    let lockAttempts = 0;
    let launchAttempts = 0;
    let freshSessionAvailable = false;

    const fsStub = {
      existsSync: () => true,
      mkdirSync: () => {},
      writeFileSync: () => {},
    } as any;

    const lockfileStub = {
      lock: async () => {
        lockAttempts += 1;
        if (lockAttempts === 1) {
          freshSessionAvailable = true;
          const error = new Error('Lock file is already being held');
          (error as Error & { code?: string }).code = 'ELOCKED';
          throw error;
        }
        return async () => {};
      },
    } as any;

    const userUtils = {
      getUserCredentials: () => ({ email: 'shared@example.com', password: mockPassword }),
    } as any;

    await sessionCaptureTest.sessionCaptureWith(['USER'], {
      fs: fsStub,
      userUtils,
      isSessionFresh: () => freshSessionAvailable,
      chromiumLauncher: {
        launch: async () => {
          launchAttempts += 1;
          throw new Error('browser launch should not be needed');
        },
      } as any,
      lockfile: lockfileStub,
    });

    expect(lockAttempts).toBe(1);
    expect(launchAttempts).toBe(0);
  });

  test('acquireSessionLock does not make locks stale inside the active wait budget', async () => {
    let lockAttempts = 0;
    let configuredStaleMs: number | undefined;

    const lockfileStub = {
      lock: async (_lockPath: string, options: { stale: number; update: number }) => {
        lockAttempts += 1;
        configuredStaleMs = options.stale;
        expect(options.update).toBe(sessionCaptureTest.sessionCaptureLockUpdateMs);
        if (lockAttempts === 1) {
          const error = new Error('Lock file is already being held');
          (error as Error & { code?: string }).code = 'ELOCKED';
          throw error;
        }
        return async () => {};
      },
    } as any;

    const release = await sessionCaptureTest.acquireSessionLock({
      lockfileApi: lockfileStub,
      lockFilePath: '/tmp/shared-session.lock',
      userIdentifier: 'USER',
      isSessionReusable: () => false,
      force: false,
    });

    expect(typeof release).toBe('function');
    expect(lockAttempts).toBe(2);
    expect(configuredStaleMs).toBe(sessionCaptureTest.sessionCaptureLockStaleMs);
    expect(configuredStaleMs).toBeGreaterThan(sessionCaptureTest.sessionCaptureLockWaitMs);
  });
});
