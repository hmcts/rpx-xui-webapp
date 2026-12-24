import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';

import { ApiClient as PlaywrightApiClient, type ApiClientError, type ApiLogEntry, createLogger } from '@hmcts/playwright-common';
import { test as base, request, type TestInfo } from '@playwright/test';
import { attachServiceFailure, flushPendingServiceFailures } from '../common/analytics/serviceFailure';
import { withPhase } from '../common/analytics/phase';
import { analyticsFixtures } from '../common/analytics/attemptFixture';
import { type AttemptTelemetry, notePhase, traceHeadersFor } from '../common/analytics/attemptTelemetry';
import { isNetworkTransportError as hasNetworkTransportError } from '../common/failureClassification.js';

export { expect } from '@playwright/test';
export { buildApiAttachment } from '@hmcts/playwright-common';

import { config } from './utils/apiTestRuntimeConfig';
import { describeLoginIdentity, ensureStorageState, getCredentials, getStoredCookie, type ApiUserRole } from './utils/auth';

const baseUrl = stripTrailingSlash(config.baseUrl);
type LoggerInstance = ReturnType<typeof createLogger>;

export interface ApiFixtures {
  apiClient: PlaywrightApiClient;
  anonymousClient: PlaywrightApiClient;
  apiClientFor: (role: ApiUserRole) => Promise<PlaywrightApiClient>;
  apiLogs: ApiLogEntry[];
  logger: LoggerInstance;
  /** Per-attempt trace; `traceId` is the W3C trace id sent as `traceparent` to the target environment. */
  analyticsAttempt: AttemptTelemetry | undefined;
}

type FailureType =
  | 'AUTHENTICATION_ROUTE_UNAVAILABLE'
  | 'DOWNSTREAM_API_5XX'
  | 'DOWNSTREAM_API_4XX'
  | 'SLOW_API_RESPONSE'
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_ERROR'
  | 'ASSERTION_FAILURE'
  | 'UNKNOWN';

type ApiError = {
  url: string;
  status: number;
  method: string;
};

function sanitizeUrl(url: string): string {
  return url.split('?')[0];
}

function redactRequestContextDetails(message: string): string {
  return message
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/^(\s*-\s*(?:authorization|cookie|x-xsrf-token):\s*).+$/gim, '$1[REDACTED]');
}

function createRedactedApiLogger(logger: LoggerInstance): LoggerInstance {
  const safeLogger = Object.create(logger) as LoggerInstance;
  safeLogger.error = ((message: string, metadata?: Record<string, unknown>) => {
    const apiCall = metadata?.apiCall;
    if (!apiCall || typeof apiCall !== 'object' || !('error' in apiCall)) {
      return logger.error(message, metadata);
    }

    const entry = apiCall as ApiLogEntry;
    return logger.error(message, {
      ...metadata,
      apiCall: {
        ...entry,
        error: entry.error ? redactRequestContextDetails(entry.error) : entry.error,
      },
    });
  }) as LoggerInstance['error'];
  return safeLogger;
}

function describeApiTarget(url: string): string {
  try {
    const pathname = new URL(url).pathname.replace(/\/+$/, '') || '/';
    if (pathname.startsWith('/workallocation/')) {
      return `Work Allocation API route ${pathname}`;
    }
    if (pathname === '/external/config/ui' || pathname === '/external/configuration-ui') {
      return 'XUI external UI configuration route';
    }
    if (pathname.startsWith('/auth/')) {
      return 'XUI authentication route';
    }
    return `XUI API route ${pathname}`;
  } catch {
    return 'XUI API route';
  }
}

function formatApiClientFailure(error: ApiClientError): string {
  const entry = error.logEntry;
  const target = describeApiTarget(entry.url);
  const transportFailure =
    error.status === 0
      ? /timeout|timed out|ETIMEDOUT/i.test(entry.error ?? '')
        ? 'transport: timeout'
        : 'transport: request failure'
      : '';
  const details = [
    `target: ${target}`,
    transportFailure,
    entry.correlationId ? `correlationId: ${entry.correlationId}` : '',
    typeof error.elapsedMs === 'number' ? `elapsed: ${error.elapsedMs}ms` : '',
  ].filter(Boolean);

  return `${entry.method} ${sanitizeUrl(entry.url)} responded with ${error.status} (${details.join('; ')})`;
}

function isNetworkTransportError(entry: Pick<ApiLogEntry, 'status' | 'error'>): boolean {
  return entry.status === 0 && hasNetworkTransportError(entry.error || '');
}

function recordApiClientFailure(entries: ApiLogEntry[], error: ApiClientError): void {
  entries.push(error.logEntry);
  error.message = formatApiClientFailure(error);
}

function classifyFailure(
  error: string,
  serverErrors: ApiError[],
  clientErrors: ApiError[],
  slowCalls: Array<{ url: string; duration: number; method: string }>,
  networkTimeout: boolean,
  networkError = false
): FailureType {
  if (/auth\/login responded with (?:502|503|504)/i.test(error)) {
    return 'AUTHENTICATION_ROUTE_UNAVAILABLE';
  }
  if (networkError) {
    return 'NETWORK_ERROR';
  }
  if (serverErrors.length > 0) {
    return 'DOWNSTREAM_API_5XX';
  }
  if (clientErrors.length > 0) {
    return 'DOWNSTREAM_API_4XX';
  }
  if (error.toLowerCase().includes('timeout') || networkTimeout) {
    return 'NETWORK_TIMEOUT';
  }
  if (slowCalls.length > 0) {
    return 'SLOW_API_RESPONSE';
  }
  if (error.includes('expect') || error.includes('Expected') || error.includes('Received')) {
    return 'ASSERTION_FAILURE';
  }
  return 'UNKNOWN';
}

/** Names the failing service for HTTP 4xx/5xx, timeouts and connection errors seen by the API fixtures (contract section 3). */
async function attachApiServiceFailures(testInfo: TestInfo, entries: ApiLogEntry[]): Promise<void> {
  for (const entry of entries) {
    const status = typeof entry.status === 'number' ? entry.status : 0;
    if (status > 0 && status < 400) continue;
    await attachServiceFailure(testInfo, {
      url: entry.url,
      method: entry.method,
      status,
      durationMs: entry.durationMs,
      correlationId: entry.correlationId,
    });
  }
}

function annotateApiIdentity(testInfo: TestInfo, role: ApiUserRole): void {
  testInfo.annotations.push({
    type: 'API login identity',
    description: describeLoginIdentity(role, getCredentials(role)),
  });
}

export const test = base.extend<ApiFixtures>({
  ...analyticsFixtures,
  logger: async ({ browserName: _browserName }, use, workerInfo) => {
    void _browserName;
    const logger = createLogger({
      serviceName: 'rpx-xui-node-api',
      defaultMeta: { workerId: workerInfo.workerIndex },
      format: 'pretty',
    });
    await use(logger);
  },
  apiLogs: async ({ browserName: _browserName }, use, testInfo) => {
    void _browserName;
    const entries: ApiLogEntry[] = [];
    await flushPendingServiceFailures(testInfo);
    await use(entries);
    notePhase(testInfo, 'teardown');
    if (['failed', 'timedOut', 'interrupted'].includes(testInfo.status ?? '')) {
      await attachApiServiceFailures(testInfo, entries);
    }
    const needsDiagnostics = ['failed', 'timedOut', 'skipped'].some((status) => status === testInfo.status);

    await writeApiCallArtifacts(testInfo, entries, needsDiagnostics);

    if (needsDiagnostics) {
      const errorMessage = testInfo.error?.message || '';
      const apiErrors = entries
        .filter((entry) => typeof entry.status === 'number' && entry.status >= 400)
        .map((entry) => ({
          url: sanitizeUrl(entry.url),
          status: entry.status!,
          method: entry.method,
        }));
      const serverErrors = apiErrors.filter((e) => e.status >= 500);
      const clientErrors = apiErrors.filter((e) => e.status >= 400 && e.status < 500);

      const slowThreshold = Number.parseInt(process.env.API_SLOW_THRESHOLD_MS || '5000', 10);
      const slowCalls = entries
        .filter((entry) => typeof entry.durationMs === 'number' && entry.durationMs > slowThreshold)
        .map((entry) => ({
          url: sanitizeUrl(entry.url),
          duration: entry.durationMs!,
          method: entry.method,
        }));

      const networkTimeout =
        /timeout|timed out|ETIMEDOUT|ECONNRESET|socket hang up/i.test(errorMessage) ||
        entries.some((entry) => /timeout|timed out|ETIMEDOUT/i.test(entry.error || ''));
      const networkError = entries.some(isNetworkTransportError);

      const failureType = classifyFailure(errorMessage, serverErrors, clientErrors, slowCalls, networkTimeout, networkError);

      const diagnosis = [
        `Test ${testInfo.status}: ${testInfo.title}`,
        `Failure type: ${failureType}`,
        ...testInfo.annotations
          .filter((annotation) => annotation.type === 'API login identity')
          .map((annotation) => `Login identity: ${annotation.description ?? 'unknown'}`),
        errorMessage ? `Error: ${errorMessage.substring(0, 300)}` : '',
        `API summary: total=${apiErrors.length + slowCalls.length}, 5xx=${serverErrors.length}, 4xx=${clientErrors.length}, slow>${slowCalls.length}`,
      ]
        .filter(Boolean)
        .join('\n');

      testInfo.annotations.push({
        type: 'Failure type',
        description: failureType,
      });

      if (failureType === 'DOWNSTREAM_API_5XX' || failureType === 'DOWNSTREAM_API_4XX') {
        const errorList = [...serverErrors, ...clientErrors].map((e) => `${e.method} ${e.url} → HTTP ${e.status}`).join(' | ');
        testInfo.annotations.push({
          type: 'API errors',
          description: errorList.substring(0, 500),
        });
      }

      if (slowCalls.length > 0) {
        const slowList = slowCalls
          .map((s) => `${s.method} ${s.url} → ${Math.round(s.duration)}ms`)
          .slice(0, 3)
          .join(' | ');
        testInfo.annotations.push({
          type: 'Slow calls',
          description: slowList,
        });
      }

      await testInfo.attach('Failure diagnosis', {
        body: diagnosis,
        contentType: 'text/plain',
      });
    }
  },
  apiClient: async ({ logger, apiLogs }, use, testInfo) => {
    annotateApiIdentity(testInfo, 'solicitor');
    const client = await withPhase(testInfo, 'auth', () => createNodeApiClient('solicitor', logger, apiLogs));
    try {
      await use(client);
    } finally {
      await client.dispose();
    }
  },
  anonymousClient: async ({ logger, apiLogs }, use) => {
    const client = await createNodeApiClient('anonymous', logger, apiLogs);
    try {
      await use(client);
    } finally {
      await client.dispose();
    }
  },
  apiClientFor: async ({ logger, apiLogs }, use, testInfo) => {
    const clients: PlaywrightApiClient[] = [];
    const factory = async (role: ApiUserRole): Promise<PlaywrightApiClient> => {
      annotateApiIdentity(testInfo, role);
      const client = await withPhase(testInfo, 'auth', () => createNodeApiClient(role, logger, apiLogs));
      clients.push(client);
      return client;
    };

    try {
      await use(factory);
    } finally {
      await Promise.all(clients.map((client) => client.dispose()));
    }
  },
});

async function createNodeApiClient(
  role: ApiUserRole | 'anonymous',
  logger: LoggerInstance,
  entries: ApiLogEntry[]
): Promise<PlaywrightApiClient> {
  const storageState = role === 'anonymous' ? undefined : await ensureStorageState(role);

  const defaultHeaders = await buildDefaultHeaders(role);
  const context = await buildRequestContext(role, storageState, defaultHeaders);
  const apiLogger = createRedactedApiLogger(logger);

  return new PlaywrightApiClient({
    baseUrl,
    name: `node-api-${role}`,
    logger: apiLogger,
    redaction: {
      patterns: ['responseBody'],
    },
    captureRawBodies: process.env.PLAYWRIGHT_DEBUG_API === '1',
    onResponse: (entry) => {
      entries.push(entry);

      // Monitor API response times and log slow requests
      const duration = entry.durationMs;
      const slowThreshold = Number.parseInt(process.env.API_SLOW_THRESHOLD_MS || '5000', 10);

      if (duration > slowThreshold) {
        logger.warn('Slow API response detected', {
          endpoint: entry.url,
          method: entry.method,
          duration,
          status: entry.status,
          threshold: slowThreshold,
          role,
          operation: 'api-monitoring',
        });
      }

      // Log all API calls in debug mode
      if (process.env.PLAYWRIGHT_DEBUG_API === '1') {
        logger.debug('API call completed', {
          endpoint: entry.url,
          method: entry.method,
          status: entry.status,
          duration,
          role,
          operation: 'api-call',
        });
      }
    },
    onError: (error) => {
      recordApiClientFailure(entries, error);
      logger.error('API request failed', {
        endpoint: sanitizeUrl(error.logEntry.url),
        method: error.logEntry.method,
        status: error.status,
        target: describeApiTarget(error.logEntry.url),
        correlationId: error.correlationId,
        elapsedMs: error.elapsedMs,
        role,
        operation: 'api-failure-diagnosis',
      });
    },
    requestFactory: async () => context,
  });
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function shouldAutoInjectXsrf(): boolean {
  const flag = process.env.API_AUTO_XSRF ?? process.env.API_AUTH_AUTO_XSRF;
  return flag ? ['1', 'true', 'yes', 'on'].includes(flag.toLowerCase()) : false;
}

type HeaderDeps = {
  shouldAutoInjectXsrf?: typeof shouldAutoInjectXsrf;
  getStoredCookie?: typeof getStoredCookie;
};

async function buildDefaultHeaders(role: ApiUserRole | 'anonymous', deps: HeaderDeps = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Correlation-Id': randomUUID(),
  };
  const shouldInject = (deps.shouldAutoInjectXsrf ?? shouldAutoInjectXsrf)();
  if (role !== 'anonymous' && shouldInject) {
    const xsrf = await (deps.getStoredCookie ?? getStoredCookie)(role, 'XSRF-TOKEN');
    if (xsrf) {
      headers['X-XSRF-TOKEN'] = xsrf;
    }
  }
  return headers;
}

type RequestContextDeps = {
  requestFactory?: typeof request.newContext;
  ensureStorageState?: typeof ensureStorageState;
  unlink?: typeof fs.unlink;
};

async function buildRequestContext(
  role: ApiUserRole | 'anonymous',
  storageState: string | undefined,
  defaultHeaders: Record<string, string>,
  deps: RequestContextDeps = {}
) {
  const requestFactory = deps.requestFactory ?? ((options) => request.newContext(options));
  const ensureState = deps.ensureStorageState ?? ensureStorageState;
  const unlinkFile = deps.unlink ?? fs.unlink;

  const buildContext = async (statePath?: string) =>
    requestFactory({
      baseURL: baseUrl,
      storageState: statePath,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { ...defaultHeaders, ...traceHeadersFor(baseUrl) },
    });

  let context;
  try {
    context = await buildContext(role === 'anonymous' ? undefined : storageState);
  } catch (error) {
    const message = (error as Error)?.message ?? '';
    const statePath = role === 'anonymous' ? undefined : storageState;
    if (role !== 'anonymous' && statePath && /Unexpected end of JSON input/i.test(message)) {
      try {
        await unlinkFile(statePath);
      } catch {
        // ignore
      }
      const rebuiltPath = await ensureState(role);
      context = await buildContext(rebuiltPath);
    } else {
      throw error;
    }
  }

  return context;
}

async function writeApiCallArtifacts(testInfo: TestInfo, entries: ApiLogEntry[], needsDiagnostics: boolean): Promise<void> {
  if (!entries.length) {
    return;
  }

  // Passing-test inventory needs routes and outcomes, never request or response data.
  const inventory = entries.map((entry) => ({
    method: entry.method,
    url: inventoryRoute(entry.url),
    status: entry.status,
    durationMs: entry.durationMs,
  }));
  const serialized = JSON.stringify(needsDiagnostics ? entries : inventory, null, 2);
  // The report's API inventory is built from node-api-calls.json, so it must be
  // written for passing tests too, not only for the ones being diagnosed.
  await fs.writeFile(testInfo.outputPath('node-api-calls.json'), serialized, 'utf8');

  if (!needsDiagnostics) {
    return;
  }

  const pretty = entries.map((entry) => JSON.stringify(entry, null, 2)).join('\n\n---\n\n');
  await fs.writeFile(testInfo.outputPath('node-api-calls.pretty.txt'), pretty, 'utf8');
  await testInfo.attach('node-api-calls.json', {
    body: serialized,
    contentType: 'application/json',
  });
  await testInfo.attach('node-api-calls.pretty.txt', {
    body: pretty,
    contentType: 'text/plain',
  });
}

function inventoryRoute(rawUrl: string): string {
  try {
    return new URL(rawUrl, 'https://inventory.invalid').pathname
      .split('/')
      .map((segment) => {
        let decoded: string;
        try {
          decoded = decodeURIComponent(segment);
        } catch {
          return '{id}';
        }
        return /@|\d{4,}|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{16,}$|^(?=.*\d)[a-z0-9_-]{6,}$/i.test(
          decoded
        ) || decoded === '{id}'
          ? '{id}'
          : segment;
      })
      .join('/');
  } catch {
    return '/unknown';
  }
}

export const __test__ = {
  annotateApiIdentity,
  attachApiServiceFailures,
  buildDefaultHeaders,
  buildRequestContext,
  createRedactedApiLogger,
  classifyFailure,
  describeApiTarget,
  formatApiClientFailure,
  isNetworkTransportError,
  recordApiClientFailure,
  redactRequestContextDetails,
  shouldAutoInjectXsrf,
  stripTrailingSlash,
  writeApiCallArtifacts,
  inventoryRoute,
};
