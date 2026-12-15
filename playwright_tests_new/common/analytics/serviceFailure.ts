import type { Page, TestInfo } from '@playwright/test';
import { noteHttpCall } from './attemptTelemetry';

/**
 * Producer-contract section 3: a `service-failure` attachment names the logical service behind an HTTP failure.
 * Everything here is fail-open: it never throws and never changes a test outcome. Only a logical service name, the
 * HTTP method, a redacted URL path (no host, query, fragment or identifiers), the status and the duration are kept.
 */
export const SERVICE_FAILURE_ATTACHMENT_NAME = 'service-failure';
export const MAX_SERVICE_FAILURES_PER_TEST = 5;
export const BROWSER_SLOW_RESPONSE_MS = 3_000;
const MAX_PATH_LENGTH = 240;
const MAX_PENDING = 10;
const PENDING_KEY = '__xuiAnalyticsPendingServiceFailures';

export type ServiceFailureRecord = {
  service: string;
  method: string;
  url_path: string;
  /** HTTP status; 0 when no response arrived (timeout or connection error). */
  status: number;
  duration_ms: number;
  correlation_id?: string;
};

export type ServiceFailureInput = {
  url: string;
  method: string;
  status: number;
  durationMs?: number;
  /** Logical service name; derived from the path when omitted. */
  service?: string;
  correlationId?: string;
  /** Where the call was seen; defaults to `api_fixture`. */
  origin?: 'browser' | 'api_fixture' | 'global_setup';
};

// Route prefix to logical service. Anything not matched is attributed to the XUI node layer, never left unnamed.
const SERVICE_ROUTES: ReadonlyArray<[RegExp, string]> = [
  [/^\/workallocation(?:\/|$)/i, 'work-allocation'],
  [/^\/(?:aggregated|data|caseworkers)(?:\/|$)/i, 'ccd-data-store'],
  [/^\/am(?:\/|$)/i, 'am-role-assignment-service'],
  [/^\/api\/role-access(?:\/|$)/i, 'am-role-assignment-service'],
  [/^\/api\/hearings?(?:\/|$)/i, 'hmc-cft-hearing-service'],
  [/^\/(?:api|external|auth)(?:\/|$)/i, 'xui-webapp'],
];

export function serviceForPath(path: string): string {
  return SERVICE_ROUTES.find(([pattern]) => pattern.test(path))?.[1] ?? 'xui-webapp';
}

const ID_SEGMENT =
  /^(?:\d{8,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|(?=.*\d)[a-z0-9_-]{6,}|[a-z0-9_-]{24,})$/i;

/** Path only: no host, query or fragment, and numeric, UUID, opaque mixed alphanumeric and long token segments become `:id`. */
export function redactUrlPath(url: string): string | undefined {
  try {
    const pathname = new URL(url, 'http://placeholder.invalid').pathname;
    const path = pathname
      .split('/')
      .map((segment) => {
        let decoded: string;
        try {
          decoded = decodeURIComponent(segment);
        } catch {
          return ':id';
        }
        return ID_SEGMENT.test(decoded) ? ':id' : segment;
      })
      .join('/');
    return path.startsWith('/') && path.length <= MAX_PATH_LENGTH ? path : undefined;
  } catch {
    return undefined;
  }
}

export function buildServiceFailureRecord(input: ServiceFailureInput): ServiceFailureRecord | undefined {
  try {
    const urlPath = redactUrlPath(input.url);
    const method = input.method?.toUpperCase();
    if (!urlPath || !/^(?:DELETE|GET|HEAD|OPTIONS|PATCH|POST|PUT)$/.test(method)) return undefined;
    const service = (input.service ?? serviceForPath(urlPath)).toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9.-]{0,120}[a-z0-9])?$/.test(service)) return undefined;
    const correlation = input.correlationId && /^[\w-]{1,64}$/.test(input.correlationId) ? input.correlationId : undefined;
    return {
      service,
      method,
      url_path: urlPath,
      status: Number.isFinite(input.status) ? Math.max(0, Math.trunc(input.status)) : 0,
      duration_ms: Number.isFinite(input.durationMs) ? Math.max(0, Math.round(input.durationMs as number)) : 0,
      ...(correlation ? { correlation_id: correlation } : {}),
    };
  } catch {
    return undefined;
  }
}

const attachedCounts = new WeakMap<object, number>();

function alreadyAttached(testInfo: object, record: ServiceFailureRecord): boolean {
  const attachments = (testInfo as { attachments?: Array<{ name?: string; body?: Buffer }> }).attachments ?? [];
  return attachments.some((attachment) => {
    if (attachment.name !== SERVICE_FAILURE_ATTACHMENT_NAME || !attachment.body) return false;
    try {
      const existing = JSON.parse(attachment.body.toString('utf8')) as Partial<ServiceFailureRecord>;
      return existing.method === record.method && existing.url_path === record.url_path && existing.status === record.status;
    } catch {
      return false;
    }
  });
}

/** Attaches one record. Capped per test; returns whether it was attached. */
export async function attachServiceFailure(
  testInfo: Pick<TestInfo, 'attach'> | undefined,
  input: ServiceFailureInput,
  cap = MAX_SERVICE_FAILURES_PER_TEST
): Promise<boolean> {
  try {
    if (!testInfo) return false;
    const count = attachedCounts.get(testInfo) ?? 0;
    const record = buildServiceFailureRecord(input);
    if (!record || alreadyAttached(testInfo, record)) return false;
    // The event stream keeps its own (larger) cap, so a call past the attachment cap is still recorded there.
    noteHttpCall({ ...input, service: record.service, origin: input.origin }, testInfo);
    if (count >= cap) return false;
    attachedCounts.set(testInfo, count + 1);
    await testInfo.attach(SERVICE_FAILURE_ATTACHMENT_NAME, { body: JSON.stringify(record), contentType: 'application/json' });
    return true;
  } catch {
    return false;
  }
}

type PendingStore = { records: ServiceFailureRecord[] };

function pendingStore(): PendingStore {
  const holder = globalThis as unknown as Record<string, PendingStore | undefined>;
  return (holder[PENDING_KEY] ??= { records: [] });
}

/**
 * For code that runs outside a test (global set-up, worker-scoped session capture): there is no test to attach to, so
 * the record is queued, and logged on one line. `flushPendingServiceFailures` attaches queued records to the next test.
 */
export function recordServiceFailure(input: ServiceFailureInput, testInfo?: Pick<TestInfo, 'attach'>): void {
  try {
    if (testInfo) {
      void attachServiceFailure(testInfo, input);
      return;
    }
    const record = buildServiceFailureRecord(input);
    if (!record) return;
    noteHttpCall({ ...input, service: record.service, origin: 'global_setup' });
    const store = pendingStore();
    if (store.records.length < MAX_PENDING) store.records.push(record);
    process.stderr.write(`[service-failure] ${JSON.stringify(record)}\n`);
  } catch {
    // fail-open
  }
}

export async function flushPendingServiceFailures(testInfo: Pick<TestInfo, 'attach'> | undefined): Promise<void> {
  try {
    const store = pendingStore();
    const records = store.records.splice(0, store.records.length);
    for (const record of records) {
      await attachServiceFailure(testInfo, {
        ...record,
        url: record.url_path,
        durationMs: record.duration_ms,
        service: record.service,
      });
    }
  } catch {
    // fail-open
  }
}

type RequestLike = { method(): string };
type ResponseLike = { status(): number; url(): string; request(): RequestLike };

/**
 * Browser calls: records responses with status >= 400, or slower than `slowMs` (request start to response headers),
 * as `service-failure` attachments. The listeners are synchronous and cannot throw into the page; the attachments are
 * made when the fixture calls `flush` after the test body. Duplicates (same method, path, status) are dropped.
 */
export function listenForBrowserServiceFailures(
  page: Pick<Page, 'on'>,
  options: { slowMs?: number; cap?: number; now?: () => number } = {}
): { flush: (testInfo: Pick<TestInfo, 'attach'>) => Promise<void> } {
  const slowMs = options.slowMs ?? BROWSER_SLOW_RESPONSE_MS;
  const cap = options.cap ?? MAX_SERVICE_FAILURES_PER_TEST;
  const now = options.now ?? Date.now;
  const collected: ServiceFailureInput[] = [];
  const seen = new Set<string>();
  const startedAt = new WeakMap<object, number>();
  const requestHandler = (request: RequestLike) => {
    try {
      startedAt.set(request, now());
    } catch {
      // fail-open
    }
  };
  const responseHandler = (response: ResponseLike) => {
    try {
      if (collected.length >= cap * 4) return;
      const status = response.status();
      const request = response.request();
      const started = startedAt.get(request);
      const duration = started === undefined ? undefined : now() - started;
      if (status < 400 && !(duration !== undefined && duration > slowMs)) return;
      const input: ServiceFailureInput = {
        url: response.url(),
        method: request.method(),
        status,
        durationMs: duration,
        origin: 'browser',
      };
      const record = buildServiceFailureRecord(input);
      if (!record) return;
      const key = `${record.method} ${record.url_path} ${record.status}`;
      if (seen.has(key)) return;
      seen.add(key);
      collected.push(input);
    } catch {
      // fail-open
    }
  };
  try {
    page.on('request', requestHandler as never);
    page.on('response', responseHandler as never);
  } catch {
    // fail-open
  }
  return {
    flush: async (testInfo) => {
      for (const input of collected.splice(0, collected.length)) {
        if (!(await attachServiceFailure(testInfo, input, cap))) break;
      }
    },
  };
}
