import { createRequire } from 'node:module';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  AttemptTelemetry,
  installTraceHeaderRoute,
  testKeyFor,
  traceHeaderOptions,
} from '../../common/analytics/attemptTelemetry';

const require = createRequire(import.meta.url);
type AnyFn = (...args: unknown[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const trace = require('../../common/analytics/trace.cjs') as Record<string, AnyFn>;
const ledger = require('../../common/analytics/testLedger.cjs') as Record<string, AnyFn>;

const TARGET = 'https://xui-webapp-pr-1.preview.platform.hmcts.net';
const env = (extra: Record<string, string> = {}) => ({ TEST_URL: `${TARGET}/`, ...extra }) as NodeJS.ProcessEnv;
const attemptWith = (retry = 0) => new AttemptTelemetry({ testId: 'abc', testKey: 'key1', retry, build: 'job#7' });

test.describe('analytics trace id and header scoping', () => {
  test('trace id is 32 hex, stable for the same build, test and retry, and differs otherwise', () => {
    const id = trace.computeTraceId({ build: 'job#7', testKey: 'key1', retry: 0 });
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(trace.computeTraceId({ build: 'job#7', testKey: 'key1', retry: 0 })).toBe(id);
    for (const change of [{ build: 'job#8' }, { testKey: 'key2' }, { retry: 1 }]) {
      expect(trace.computeTraceId({ build: 'job#7', testKey: 'key1', retry: 0, ...change })).not.toBe(id);
    }
  });

  test('attempt carries a traceparent of the form 00-<trace>-<span>-01 and a fresh span per attempt', () => {
    const first = attemptWith();
    const second = attemptWith();
    expect(first.traceparent).toBe(`00-${first.traceId}-${first.spanId}-01`);
    expect(first.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(second.traceId).toBe(first.traceId);
    expect(second.spanId).not.toBe(first.spanId);
    expect(attemptWith(1).traceId).not.toBe(first.traceId);
    expect(trace.buildTraceparent('short', first.spanId)).toBeUndefined();
  });

  test('build id comes from Jenkins variables, or local', () => {
    expect(trace.resolveBuildId({ JOB_NAME: 'a/b/PR-1', BUILD_NUMBER: '12' })).toBe('a/b/PR-1#12');
    expect(trace.resolveBuildId({})).toBe('local');
  });

  test('header is added for the target host only, never for third-party or look-alike hosts', () => {
    const attempt = attemptWith();
    const headers = (url: string, e = env()) => trace.traceHeadersFor(url, e, attempt);
    expect(headers(`${TARGET}/api/user/details`)).toEqual({ traceparent: attempt.traceparent });
    expect(headers(TARGET)).toEqual({ traceparent: attempt.traceparent });
    for (const url of [
      'https://idam-web-public.aat.platform.hmcts.net/login',
      'https://example.com/',
      'https://fonts.googleapis.com/css',
      `${TARGET}.evil.example/`,
      'https://evil-xui-webapp-pr-1.preview.platform.hmcts.net/',
      '/relative/path',
      'not a url',
      'ftp://xui-webapp-pr-1.preview.platform.hmcts.net/',
    ]) {
      expect(headers(url)).toEqual({});
    }
  });

  test('header is off without a target, without an attempt, or when disabled', () => {
    const attempt = attemptWith();
    expect(trace.traceHeadersFor(`${TARGET}/x`, {}, attempt)).toEqual({});
    expect(trace.traceHeadersFor(`${TARGET}/x`, env(), undefined)).toEqual({});
    expect(trace.traceHeadersFor(`${TARGET}/x`, env({ PW_TRACEPARENT: 'false' }), attempt)).toEqual({});
  });

  test('extra hosts must be listed explicitly', () => {
    const attempt = attemptWith();
    const e = env({ PW_TRACEPARENT_HOSTS: 'api.internal.example, https://other.example:8443' });
    expect(trace.traceHeadersFor('https://api.internal.example/x', e, attempt)).toEqual({ traceparent: attempt.traceparent });
    expect(trace.traceHeadersFor('https://other.example:8443/x', e, attempt)).toEqual({ traceparent: attempt.traceparent });
    expect(trace.traceHeadersFor('https://other.example/x', e, attempt)).toEqual({});
  });

  test('the current attempt drives request-context options and adds no key when out of scope', () => {
    const saved = process.env.TEST_URL;
    process.env.TEST_URL = TARGET;
    const attempt = attemptWith();
    try {
      expect(traceHeaderOptions(TARGET)).toEqual({});
      trace.setCurrentAttempt(attempt);
      expect(traceHeaderOptions(TARGET)).toEqual({ extraHTTPHeaders: { traceparent: attempt.traceparent } });
      expect(traceHeaderOptions('https://third-party.example')).toEqual({});
      expect(traceHeaderOptions(undefined)).toEqual({});
    } finally {
      trace.clearCurrentAttempt(attempt);
      if (saved === undefined) delete process.env.TEST_URL;
      else process.env.TEST_URL = saved;
    }
  });

  test('browser context route matches the target host only and keeps other handlers and headers intact', async () => {
    const attempt = attemptWith();
    let predicate: ((url: URL) => boolean) | undefined;
    let handler: ((route: unknown) => void) | undefined;
    const context = {
      route: async (matcher: (url: URL) => boolean, routeHandler: (route: unknown) => void) => {
        predicate = matcher;
        handler = routeHandler;
      },
    };
    expect(await installTraceHeaderRoute(context as never, attempt, env())).toBe(true);
    expect(predicate?.(new URL(`${TARGET}/auth/login`))).toBe(true);
    expect(predicate?.(new URL('https://www.googletagmanager.com/gtm.js'))).toBe(false);
    expect(predicate?.(new URL('https://idam-web-public.aat.platform.hmcts.net/login'))).toBe(false);
    let fallbackOptions: { headers: Record<string, string> } | undefined;
    handler?.({
      request: () => ({ headers: () => ({ accept: 'text/html' }) }),
      fallback: (options: { headers: Record<string, string> }) => {
        fallbackOptions = options;
      },
    });
    expect(fallbackOptions?.headers).toEqual({ accept: 'text/html', traceparent: attempt.traceparent });
  });

  test('browser context route is not installed without a target host, when disabled, or when route throws', async () => {
    const attempt = attemptWith();
    let calls = 0;
    const context = {
      route: async () => {
        calls += 1;
      },
    };
    expect(await installTraceHeaderRoute(context as never, attempt, {} as NodeJS.ProcessEnv)).toBe(false);
    expect(await installTraceHeaderRoute(context as never, attempt, env({ PW_TRACEPARENT: 'off' }))).toBe(false);
    expect(await installTraceHeaderRoute(context as never, undefined, env())).toBe(false);
    expect(calls).toBe(0);
    const throwing = {
      route: async () => {
        throw new Error('context closed');
      },
    };
    expect(await installTraceHeaderRoute(throwing as never, attempt, env())).toBe(false);
  });

  test('worker and reporter agree on the test key', () => {
    const rootDir = path.resolve('/repo');
    const file = path.join(rootDir, 'playwright_tests_new', 'api', 'spec.ts');
    const key = testKeyFor({
      project: { name: 'node-api' },
      file,
      titlePath: ['api/spec.ts', 'suite', 'works'],
      config: { rootDir },
    } as never);
    const fromReporter = ledger.computeTestKey({
      repository: 'rpx-xui-webapp',
      project: 'node-api',
      file: path.join('playwright_tests_new', 'api', 'spec.ts'),
      titlePath: ['node-api', path.join('playwright_tests_new', 'api', 'spec.ts'), 'suite', 'works'],
    });
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect(key).toBe(fromReporter);
  });
});
