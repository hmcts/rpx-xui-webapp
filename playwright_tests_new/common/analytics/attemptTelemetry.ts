import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { BrowserContext, Page, TestInfo } from '@playwright/test';

/**
 * Worker-side half of the run event stream (analytics proposal P1/P2). One `AttemptTelemetry` exists per test attempt:
 * it owns the W3C trace id, collects detail events (http calls, browser signals, identity use, server slice) and writes
 * one small shard that `reporters/events.reporter.cjs` merges into `ci-evidence/events.ndjson`.
 * Everything is fail-open: nothing here throws into a test or changes a test outcome.
 */
const require = createRequire(import.meta.url);

type DetailEvent = Record<string, unknown> & { event: string };
type Timings = { auth: number; setup: number; test: number; teardown: number };

const trace = require('./trace.cjs') as {
  buildTraceparent: (traceId: string, spanId: string) => string | undefined;
  clearCurrentAttempt: (attempt: unknown) => void;
  computeTraceId: (input: { build: string; testKey: string; retry: number }) => string;
  getCurrentAttempt: () => AttemptTelemetry | undefined;
  hashIdentity: (identity: string, env?: NodeJS.ProcessEnv) => string | undefined;
  isTraceEnabled: (env?: NodeJS.ProcessEnv) => boolean;
  newSpanId: () => string;
  resolveBuildId: (env?: NodeJS.ProcessEnv) => string;
  resolveTraceHosts: (env?: NodeJS.ProcessEnv) => Set<string>;
  setCurrentAttempt: (attempt: unknown) => void;
  traceHeadersFor: (url: string, env?: NodeJS.ProcessEnv, attempt?: AttemptTelemetry) => Record<string, string>;
};
const events = require('./events.cjs') as {
  ATTEMPT_CAPS: Record<string, number>;
  capDetailEvents: (input: DetailEvent[]) => DetailEvent[];
  emptyTimings: () => Timings;
  queueRunEvent: (event: DetailEvent) => void;
  redactMessage: (value: unknown) => string;
  resolveShardDirectory: (env?: NodeJS.ProcessEnv) => string | undefined;
  sanitizeDetailEvent: (input: unknown) => DetailEvent | undefined;
  writeShard: (directory: string | undefined, shard: Record<string, unknown>) => boolean;
};
const ledger = require('./testLedger.cjs') as {
  computeTestKey: (input: { repository?: string; project?: string; file?: string; titlePath?: string[] }) => string;
};

export const TELEMETRY_ENV_VAR = 'PW_TEST_TELEMETRY';
export const LOG_SLICE_PATH = '/api/_test/log-slice';
const REPOSITORY = 'rpx-xui-webapp';
const CLIENT_BUFFER_MAX = 200;
const TELEMETRY_TIMEOUT_MS = 5_000;
const FAILED = new Set(['failed', 'timedOut', 'interrupted']);

export function isTestTelemetryEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ['true', '1', 'on'].includes(
    String(env[TELEMETRY_ENV_VAR] ?? '')
      .trim()
      .toLowerCase()
  );
}

type SignalKind = 'pageerror' | 'console_error' | 'request_failed' | 'dialog' | 'client_event';
type SignalBucket = { kind: SignalKind; name?: string; count: number; messages: string[]; route?: string };

export type HttpCallInput = {
  url: string;
  method: string;
  status: number;
  durationMs?: number;
  service?: string;
  origin?: 'browser' | 'api_fixture' | 'global_setup';
};

export class AttemptTelemetry {
  readonly traceId: string;
  readonly spanId: string;
  readonly traceparent: string | undefined;
  readonly attemptId: string;
  readonly testKey: string;
  readonly testId: string;
  readonly retry: number;
  /** Set once failure telemetry has been collected, so the page fixture and the attempt fixture do not both fetch it. */
  telemetryCollected = false;
  private readonly detail: DetailEvent[] = [];
  private readonly signals = new Map<string, SignalBucket>();
  private readonly timings: Timings = events.emptyTimings();
  private phase: keyof Timings = 'setup';
  private phaseSince = Date.now();

  constructor(input: { testId: string; testKey: string; retry: number; repeatEachIndex?: number; build?: string }) {
    const build = input.build ?? trace.resolveBuildId();
    this.testId = input.testId;
    this.testKey = input.testKey;
    this.retry = input.retry;
    this.traceId = trace.computeTraceId({ build, testKey: input.testKey, retry: input.retry });
    this.spanId = trace.newSpanId();
    this.traceparent = trace.buildTraceparent(this.traceId, this.spanId);
    this.attemptId = createHash('sha256')
      .update([build, input.testId, input.retry, input.repeatEachIndex ?? 0].join('\u0000'))
      .digest('hex')
      .slice(0, 16);
  }

  /** Moves the phase clock. `runner` and unknown phases keep the current one; `undefined` means the test body. */
  notePhase(next: string | undefined, now = Date.now()): void {
    const target = next === undefined ? 'test' : next;
    if (!(target in this.timings) || target === this.phase) return;
    this.timings[this.phase] += Math.max(0, now - this.phaseSince);
    this.phase = target as keyof Timings;
    this.phaseSince = now;
  }

  recordHttpCall(input: HttpCallInput): void {
    this.push({
      event: 'http.call',
      service: input.service,
      method: input.method,
      url: input.url,
      status: input.status,
      duration_ms: input.durationMs,
      origin: input.origin ?? 'api_fixture',
    });
  }

  recordBrowserSignal(kind: SignalKind, message: unknown, route?: string, name?: string): void {
    try {
      const key = `${kind}:${name ?? ''}`;
      const bucket = this.signals.get(key) ?? { kind, name, count: 0, messages: [] as string[], route };
      bucket.count += 1;
      if (bucket.messages.length < 3) {
        const redacted = events.redactMessage(message);
        if (redacted) bucket.messages.push(redacted);
      }
      this.signals.set(key, bucket);
    } catch {
      // fail-open
    }
  }

  recordIdentityUse(input: { pool?: string; role?: string; identity?: string; waitMs?: number }): void {
    this.push({
      event: 'identity.use',
      pool: input.pool,
      role: input.role,
      identity_hash: input.identity ? trace.hashIdentity(input.identity) : undefined,
      wait_ms: input.waitMs,
    });
  }

  recordServerSlice(entries: unknown[]): void {
    this.push({ event: 'server.slice', entries });
  }

  private push(raw: DetailEvent): void {
    try {
      const clean = events.sanitizeDetailEvent(raw);
      if (!clean) return;
      const sameType = this.detail.filter((item) => item.event === clean.event).length;
      if (sameType >= (events.ATTEMPT_CAPS[clean.event] ?? 0)) return;
      this.detail.push(clean);
    } catch {
      // fail-open
    }
  }

  /** Returns the shard the reporter merges (call `closeClock` first so the open phase is counted). */
  toShard(extra: { phaseAtFailure?: string } = {}): Record<string, unknown> {
    const signalEvents = [...this.signals.values()].map((bucket) => ({ event: 'browser.signal', ...bucket }));
    const sanitizedSignals = signalEvents.map((signal) => events.sanitizeDetailEvent(signal)).filter(Boolean) as DetailEvent[];
    return {
      v: 1,
      test_id: this.testId,
      retry: this.retry,
      test_key: this.testKey,
      trace_id: this.traceId,
      span_id: this.spanId,
      attempt_id: this.attemptId,
      timings: { ...this.timings },
      ...(extra.phaseAtFailure ? { phase_at_failure: extra.phaseAtFailure } : {}),
      events: events.capDetailEvents([...this.detail, ...sanitizedSignals]),
    };
  }

  /** Adds the time since the last phase change to the current phase, without changing phase (used at attempt end). */
  closeClock(now = Date.now()): void {
    this.timings[this.phase] += Math.max(0, now - this.phaseSince);
    this.phaseSince = now;
  }
}

/** Test key identical to the ledger's: repository, project, repo-relative file and the full title path. */
export function testKeyFor(testInfo: Pick<TestInfo, 'project' | 'file' | 'titlePath' | 'config'>): string {
  const rootDir = testInfo.config?.rootDir ?? process.cwd();
  const file = path.relative(rootDir, testInfo.file) || testInfo.file;
  return ledger.computeTestKey({
    repository: REPOSITORY,
    project: testInfo.project?.name ?? '',
    file,
    titlePath: [testInfo.project?.name ?? '', file, ...testInfo.titlePath.slice(1)].filter(Boolean),
  });
}

const attempts = new WeakMap<object, AttemptTelemetry>();

/** Starts the attempt for this test result and makes it the worker's current attempt. Never throws. */
export function startAttempt(testInfo: TestInfo): AttemptTelemetry | undefined {
  try {
    const attempt = new AttemptTelemetry({
      testId: testInfo.testId,
      testKey: testKeyFor(testInfo),
      retry: testInfo.retry,
      repeatEachIndex: testInfo.repeatEachIndex,
    });
    attempts.set(testInfo, attempt);
    trace.setCurrentAttempt(attempt);
    return attempt;
  } catch {
    return undefined;
  }
}

export function attemptFor(testInfo: object | undefined): AttemptTelemetry | undefined {
  return (testInfo && attempts.get(testInfo)) || trace.getCurrentAttempt();
}

/** Called by the phase helpers whenever the single `phase` annotation changes. */
export function notePhase(testInfo: object | undefined, phase: string | undefined): void {
  try {
    (testInfo && attempts.get(testInfo))?.notePhase(phase);
  } catch {
    // fail-open
  }
}

/** Records one HTTP call for the current attempt, or queues it when it happens outside a test (global set-up). */
export function noteHttpCall(input: HttpCallInput, testInfo?: object): void {
  try {
    const attempt = attemptFor(testInfo);
    if (attempt) {
      attempt.recordHttpCall(input);
      return;
    }
    const clean = events.sanitizeDetailEvent({
      event: 'http.call',
      ...input,
      duration_ms: input.durationMs,
      origin: 'global_setup',
    });
    if (clean) events.queueRunEvent(clean);
  } catch {
    // fail-open
  }
}

/** Queues an `env.probe` event (preview readiness, IDAM/AM/CCD checks). Written by the reporter. */
export function recordEnvProbe(probe: {
  name: string;
  status: number;
  latencyMs: number;
  attempts?: number;
  readyAfterS?: number;
}): void {
  try {
    const clean = events.sanitizeDetailEvent({
      event: 'env.probe',
      name: probe.name,
      status: probe.status,
      latency_ms: probe.latencyMs,
      attempts: probe.attempts ?? 1,
      ready_after_s: probe.readyAfterS,
    });
    if (clean) events.queueRunEvent(clean);
  } catch {
    // fail-open
  }
}

/** `{ traceparent }` for the current attempt when `url` is the target environment, else `{}`. Safe to spread. */
export function traceHeadersFor(url: string | undefined): Record<string, string> {
  return url ? trace.traceHeadersFor(url) : {};
}

/** `{ extraHTTPHeaders: { traceparent } }` for a request context on the target host, else `{}` (adds no key). */
export function traceHeaderOptions(url: string | undefined): { extraHTTPHeaders?: Record<string, string> } {
  const headers = traceHeadersFor(url);
  return Object.keys(headers).length > 0 ? { extraHTTPHeaders: headers } : {};
}

/**
 * Sends `traceparent` from a browser context to the target environment host only. Third-party hosts are never matched,
 * so nothing is added to their requests. Uses `route.fallback` so every other route handler still runs.
 */
export async function installTraceHeaderRoute(
  context: Pick<BrowserContext, 'route'>,
  attempt: AttemptTelemetry | undefined,
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  try {
    if (!attempt?.traceparent || !trace.isTraceEnabled(env)) return false;
    const hosts = trace.resolveTraceHosts(env);
    if (hosts.size === 0) return false;
    const traceparent = attempt.traceparent;
    await context.route(
      (url) => hosts.has(url.host.toLowerCase()),
      (route) => route.fallback({ headers: { ...route.request().headers(), traceparent } })
    );
    return true;
  } catch {
    return false;
  }
}

/** Collects page errors, console errors and failed requests as aggregated `browser.signal` events. */
export function listenForBrowserSignals(page: Pick<Page, 'on'>, attempt: AttemptTelemetry | undefined): void {
  if (!attempt) return;
  try {
    page.on('pageerror', (error) => {
      try {
        attempt.recordBrowserSignal('pageerror', (error as Error)?.message ?? error, safePageUrl(page));
      } catch {
        // fail-open
      }
    });
    page.on('console', (message) => {
      try {
        if (message.type() === 'error') attempt.recordBrowserSignal('console_error', message.text(), safePageUrl(page));
      } catch {
        // fail-open
      }
    });
    page.on('requestfailed', (request) => {
      try {
        attempt.recordBrowserSignal(
          'request_failed',
          `${request.method()} ${request.failure()?.errorText ?? 'failed'}`,
          request.url()
        );
      } catch {
        // fail-open
      }
    });
  } catch {
    // fail-open
  }
}

function safePageUrl(page: unknown): string | undefined {
  try {
    return (page as Page).url();
  } catch {
    return undefined;
  }
}

type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal }
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/**
 * Failed attempts only, and only when `PW_TEST_TELEMETRY` is on: drains `window.__xuiTelemetry` and fetches the server
 * log slice for the trace. Feature-detected and fail-open: a missing endpoint, buffer, status other than 200, non-JSON
 * body or timeout leaves the attempt exactly as it was.
 */
export async function collectTestTelemetry(
  attempt: AttemptTelemetry | undefined,
  options: { page?: Pick<Page, 'evaluate' | 'isClosed'>; fetchImpl?: FetchLike; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}
): Promise<void> {
  const env = options.env ?? process.env;
  try {
    if (!attempt || attempt.telemetryCollected || !isTestTelemetryEnabled(env)) return;
    attempt.telemetryCollected = true;
    const timeoutMs = options.timeoutMs ?? TELEMETRY_TIMEOUT_MS;
    await Promise.all([
      drainClientBuffer(attempt, options.page, timeoutMs),
      fetchServerSlice(attempt, options.fetchImpl, env, timeoutMs),
    ]);
  } catch {
    // fail-open
  }
}

function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    operation,
    new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), timeoutMs);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

async function drainClientBuffer(
  attempt: AttemptTelemetry,
  page: Pick<Page, 'evaluate' | 'isClosed'> | undefined,
  timeoutMs: number
): Promise<void> {
  try {
    if (!page || page.isClosed()) return;
    const buffer = await withTimeout(
      page.evaluate((max) => {
        const buffered = (window as unknown as { __xuiTelemetry?: unknown }).__xuiTelemetry;
        return Array.isArray(buffered) ? buffered.slice(-max) : null;
      }, CLIENT_BUFFER_MAX),
      timeoutMs
    );
    if (!Array.isArray(buffer)) return;
    for (const entry of buffer as Array<Record<string, unknown>>) {
      if (!entry || typeof entry !== 'object') continue;
      const name = String(entry.name ?? entry.type ?? entry.event ?? 'event');
      const message = entry.message ?? entry.code ?? entry.errorCode ?? name;
      attempt.recordBrowserSignal('client_event', message, typeof entry.route === 'string' ? entry.route : undefined, name);
    }
  } catch {
    // fail-open
  }
}

async function fetchServerSlice(
  attempt: AttemptTelemetry,
  fetchImpl: FetchLike | undefined,
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): Promise<void> {
  try {
    const target = env.TEST_URL?.trim();
    const doFetch = fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined);
    if (!target || !doFetch) return;
    const hosts = trace.resolveTraceHosts(env);
    const url = new URL(`${LOG_SLICE_PATH}?trace_id=${encodeURIComponent(attempt.traceId)}`, target);
    if (!hosts.has(url.host.toLowerCase())) return;
    const token = env.PW_TEST_TELEMETRY_TOKEN?.trim();
    const response = await withTimeout(
      doFetch(url.toString(), {
        headers: { accept: 'application/json', ...(token ? { 'x-test-telemetry-secret': token } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      }),
      timeoutMs
    );
    if (!response || !response.ok || response.status !== 200) return;
    const body = (await withTimeout(response.json(), timeoutMs)) as unknown;
    const entries = Array.isArray(body) ? body : (body as { events?: unknown })?.events;
    if (Array.isArray(entries) && entries.length > 0) attempt.recordServerSlice(entries);
  } catch {
    // fail-open
  }
}

/**
 * Ends the attempt: for a failed attempt collects the optional test telemetry, then writes the shard (when the reporter
 * has published a shard directory) and releases the worker's current attempt. Never throws.
 */
export async function finishAttempt(
  testInfo: TestInfo,
  attempt: AttemptTelemetry | undefined,
  options: { page?: Pick<Page, 'evaluate' | 'isClosed'>; phaseAtFailure?: string } = {}
): Promise<void> {
  try {
    if (!attempt) return;
    attempt.closeClock();
    const failed = FAILED.has(String(testInfo.status));
    if (failed) await collectTestTelemetry(attempt, { page: options.page });
    const shard = attempt.toShard({ phaseAtFailure: failed ? options.phaseAtFailure : undefined });
    events.writeShard(events.resolveShardDirectory(), shard);
  } catch {
    // fail-open
  } finally {
    trace.clearCurrentAttempt(attempt);
  }
}
