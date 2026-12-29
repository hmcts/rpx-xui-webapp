import { test as baseTest, type Request, type Response, type TestInfo } from '@playwright/test';
import { createLogger } from '@hmcts/playwright-common';
import { mkdir, writeFile } from 'node:fs/promises';
import getPort from 'get-port';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { PageFixtures, pageFixtures } from './page-objects/pages/page.fixtures.js';
import { UtilsFixtures, utilsFixtures } from './utils/utils.fixtures.js';
import { getSetupMarker } from '../common/sessionCapture';
import { isNetworkTransportError } from '../common/failureClassification.js';
import {
  acquireIdentityLease,
  resolveIdentityLeaseTestTimeouts,
  resolveIdentityLeaseTiming,
  type IdentityLease,
} from '../common/identityLease';
import type { IdentityCompatibilityRequirements } from '../common/identityPoolRegistry';
import { annotatePhase, derivePhase, FrameworkError, inPhase, PHASE_ANNOTATION_TYPE } from './utils/frameworkError.js';
import { annotateIdentityLeaseWait, attachServiceFailures } from './utils/evidenceMarkers.js';
import { flushPendingServiceFailures, listenForBrowserServiceFailures } from '../common/analytics/serviceFailure';
import { analyticsFixtures } from '../common/analytics/attemptFixture';
import {
  type AttemptTelemetry,
  attemptFor,
  collectTestTelemetry,
  installTraceHeaderRoute,
  listenForBrowserSignals,
  notePhase,
} from '../common/analytics/attemptTelemetry';

const require = createRequire(import.meta.url);
const { buildFailureContext, redactText, redactUrl, redactValue } = require('../common/reporters/failure-context.cjs') as {
  buildFailureContext: (input: Record<string, unknown>) => Record<string, unknown>;
  redactText: (value: unknown) => string;
  redactUrl: (value: unknown) => string;
  redactValue: (value: unknown) => unknown;
};

const logger = createLogger({ serviceName: 'test-framework', format: 'pretty' });

type FailureType =
  | 'AUTHENTICATION_SESSION_UNAVAILABLE'
  | 'DOWNSTREAM_API_5XX'
  | 'DOWNSTREAM_API_4XX'
  | 'SLOW_API_RESPONSE'
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_ERROR'
  | 'IDENTITY_SCHEDULING_TIMEOUT'
  | 'TIMEOUT_NO_API_ACTIVITY'
  | 'GLOBAL_TIMEOUT_UI_STALL'
  | 'UI_ELEMENT_MISSING'
  | 'ASSERTION_FAILURE'
  | 'UNKNOWN';

interface ApiError {
  url: string;
  status: number;
  method: string;
  initiatedFrom: string;
  resourceType: string;
  /** Set for 5xx only: false when the response was fulfilled by a route mock rather than a real server. */
  servedByNetwork?: boolean;
}

interface FailedRequest {
  url: string;
  method: string;
  errorText: string;
  initiatedFrom: string;
  resourceType: string;
}

interface ApiFailureAggregate {
  count: number;
  method: string;
  url: string;
  outcome: string;
  initiatedFrom: string;
  resourceType: string;
}

interface SlowCallAggregate {
  count: number;
  method: string;
  url: string;
  totalDuration: number;
  maxDuration: number;
}

interface ExecutionSignals {
  lastMainFrameUrl: string;
  mainFrameNavigationCount: number;
  totalRequestsObserved: number;
  backendRequestsObserved: number;
  finalScreenshotError?: string;
}

interface ErrorContext {
  primaryMessage: string;
  diagnosticText: string;
  actionableLine: string;
}

export type BenignApiErrorRule = {
  method: string;
  status: number;
  urlPattern: RegExp;
};

interface BenignApiErrorRuleRegistry {
  registerBenignApiErrorRule: (rule: BenignApiErrorRule) => () => void;
  isKnownBenignApiError: (url: string, method: string, status: number) => boolean;
}

const defaultBenignApiErrorRules: BenignApiErrorRule[] = [
  { method: 'GET', status: 403, urlPattern: /\/api\/organisation$/ },
  { method: 'GET', status: 400, urlPattern: /\/data\/internal\/cases\/\d+$/ },
];

function createBenignApiErrorRuleRegistry(): BenignApiErrorRuleRegistry {
  const benignApiErrorRules = [...defaultBenignApiErrorRules];

  const registerBenignApiErrorRule = (rule: BenignApiErrorRule): (() => void) => {
    benignApiErrorRules.push(rule);
    return () => {
      const index = benignApiErrorRules.lastIndexOf(rule);
      if (index >= 0) {
        benignApiErrorRules.splice(index, 1);
      }
    };
  };

  const isKnownBenignApiError = (url: string, method: string, status: number): boolean => {
    const requestMethod = method.toUpperCase();
    return benignApiErrorRules.some((rule) => {
      return rule.status === status && rule.method === requestMethod && rule.urlPattern.test(url);
    });
  };

  return {
    registerBenignApiErrorRule,
    isKnownBenignApiError,
  };
}

const MAX_API_ERRORS_DETAILS_CHARS = 420;
const DEFAULT_API_SLOW_THRESHOLD_MS = 5_000;
const DEFAULT_LIVE_TEST_TIMER_INTERVAL_MS = 30_000;
const STRONG_SLOW_CALL_DURATION_MS = 15_000;
const STRONG_SLOW_CALL_COUNT = 2;
const ANSI_ESCAPE = String.fromCodePoint(27);
const ANSI_ESCAPE_PATTERN = new RegExp(String.raw`${ANSI_ESCAPE}\[[0-?]*[ -/]*[@-~]`, 'g');
const TRUTHY_ENV_VALUES = new Set(['1', 'true', 'yes', 'on']);
/**
 * Sanitize URL by removing query parameters to prevent logging sensitive data.
 * Query params may contain tokens, session IDs, or PII.
 * @param url - Full URL with potential query parameters
 * @returns URL without query parameters
 */
function sanitizeUrl(url: string): string {
  return redactUrl(url);
}

function stripAnsi(value: string): string {
  return value.replaceAll(ANSI_ESCAPE_PATTERN, '');
}

function getApiSlowThresholdMs(): number {
  const rawThreshold = process.env.API_SLOW_THRESHOLD_MS;
  if (!rawThreshold) {
    return DEFAULT_API_SLOW_THRESHOLD_MS;
  }

  const parsedThreshold = Number.parseInt(rawThreshold, 10);
  return Number.isFinite(parsedThreshold) && parsedThreshold > 0 ? parsedThreshold : DEFAULT_API_SLOW_THRESHOLD_MS;
}

function isLiveTestTimerEnabled(): boolean {
  const rawFlag = process.env.PW_LIVE_TEST_TIMER?.trim().toLowerCase();
  if (!rawFlag) {
    return false;
  }
  return TRUTHY_ENV_VALUES.has(rawFlag);
}

function getLiveTestTimerIntervalMs(): number {
  const rawInterval = process.env.PW_LIVE_TEST_TIMER_INTERVAL_MS;
  if (!rawInterval) {
    return DEFAULT_LIVE_TEST_TIMER_INTERVAL_MS;
  }
  const parsedInterval = Number.parseInt(rawInterval, 10);
  return Number.isFinite(parsedInterval) && parsedInterval >= 1_000 ? parsedInterval : DEFAULT_LIVE_TEST_TIMER_INTERVAL_MS;
}

function isFinalScreenshotEnabled(): boolean {
  const rawFlag = process.env.PW_FINAL_SCREENSHOT?.trim().toLowerCase();
  if (!rawFlag) {
    return false;
  }
  return TRUTHY_ENV_VALUES.has(rawFlag);
}

function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, elapsedMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

function summarizeApiFailures(serverErrors: ApiError[], clientErrors: ApiError[], failedRequests: FailedRequest[]): string[] {
  const aggregates = new Map<string, ApiFailureAggregate>();

  const add = (method: string, url: string, outcome: string, initiatedFrom: string, resourceType: string) => {
    const key = `${method}|${url}|${outcome}|${initiatedFrom}|${resourceType}`;
    const existing = aggregates.get(key);
    if (existing) {
      existing.count += 1;
      return;
    }
    aggregates.set(key, {
      count: 1,
      method,
      url,
      outcome,
      initiatedFrom,
      resourceType,
    });
  };

  serverErrors.forEach((error) => add(error.method, error.url, `HTTP ${error.status}`, error.initiatedFrom, error.resourceType));
  clientErrors.forEach((error) => add(error.method, error.url, `HTTP ${error.status}`, error.initiatedFrom, error.resourceType));
  failedRequests.forEach((request) =>
    add(
      request.method,
      request.url,
      `REQUEST_FAILED (${stripAnsi(request.errorText).substring(0, 120)})`,
      request.initiatedFrom,
      request.resourceType
    )
  );

  return Array.from(aggregates.values()).map((item) =>
    item.count > 1
      ? `${item.method} ${item.url} -> ${item.outcome} [from: ${item.initiatedFrom}] [type: ${item.resourceType}] (x${item.count})`
      : `${item.method} ${item.url} -> ${item.outcome} [from: ${item.initiatedFrom}] [type: ${item.resourceType}]`
  );
}

function buildBoundedApiDetails(entries: string[], maxChars: number): string {
  if (!entries.length) {
    return '';
  }

  let details = '';
  let included = 0;

  for (const candidate of entries) {
    const separator = details ? ' | ' : '';
    const next = `${details}${separator}${candidate}`;
    if (next.length > maxChars) {
      break;
    }
    details = next;
    included += 1;
  }

  if (!details) {
    const truncated = entries[0].slice(0, Math.max(1, maxChars - 32)).trimEnd();
    const overflow = entries.length - 1;
    return overflow > 0
      ? `${truncated}... | +${overflow} more (see failure-data.json)`
      : `${truncated}... (see failure-data.json)`;
  }

  const overflow = entries.length - included;
  return overflow > 0 ? `${details} | +${overflow} more (see failure-data.json)` : details;
}

function buildTimeoutSuspects(
  slowCalls: Array<{ url: string; duration: number; method: string }>,
  failedRequests: FailedRequest[]
): string[] {
  const timeoutFailures = failedRequests.filter((request) => /timeout|timed out|ETIMEDOUT/i.test(request.errorText));
  const suspectsFromFailed = timeoutFailures.map(
    (request) => `${request.method} ${request.url} -> REQUEST_FAILED (${stripAnsi(request.errorText).substring(0, 120)})`
  );
  const suspectsFromSlow = slowCalls.map((call) => `${call.method} ${call.url} -> SLOW (${Math.round(call.duration)}ms)`);

  return [...suspectsFromFailed, ...suspectsFromSlow];
}

function buildTopSuspect(
  failureType: FailureType,
  timeoutSuspects: string[],
  serverErrors: ApiError[],
  clientErrors: ApiError[],
  failedRequests: FailedRequest[],
  slowCalls: Array<{ url: string; duration: number; method: string }>
): string {
  if (failureType === 'GLOBAL_TIMEOUT_UI_STALL') {
    return 'No dominant backend/API suspect identified';
  }

  if ((failureType === 'NETWORK_TIMEOUT' || failureType === 'SLOW_API_RESPONSE') && timeoutSuspects.length > 0) {
    return timeoutSuspects[0];
  }

  if (failureType === 'NETWORK_ERROR') {
    const request = failedRequests.find((entry) => isNetworkTransportError(entry.errorText));
    if (request) {
      return `${request.method} ${request.url} -> NETWORK_ERROR (${stripAnsi(request.errorText).substring(0, 120)})`;
    }
  }

  const summarizedFailedCalls = summarizeApiFailures(serverErrors, clientErrors, failedRequests);
  if (summarizedFailedCalls.length > 0) {
    return summarizedFailedCalls[0];
  }

  if (slowCalls.length > 0) {
    const firstSlow = slowCalls[0];
    return `${firstSlow.method} ${firstSlow.url} -> SLOW (${Math.round(firstSlow.duration)}ms)`;
  }

  return 'No backend/API suspect identified';
}

function describeApiFailureSource(candidate: string): string | null {
  const normalized = candidate.toLowerCase();
  const route = candidate.match(/(?:GET|POST|PUT|PATCH|DELETE)\s+(https?:\/\/[^\s]+)/i)?.[1];
  const sanitizedRoute = route ? sanitizeUrl(route) : '';

  if (/\/aggregated\/caseworkers\//i.test(normalized)) {
    return `XUI aggregated caseworker route${sanitizedRoute ? `: ${sanitizedRoute}` : ''}`;
  }
  if (/\/workallocation\//i.test(normalized)) {
    return `Work Allocation API${sanitizedRoute ? `: ${sanitizedRoute}` : ''}`;
  }
  if (/\/external\/(?:config\/ui|configuration-ui)/i.test(normalized)) {
    return `XUI external configuration route${sanitizedRoute ? `: ${sanitizedRoute}` : ''}`;
  }
  if (/\/data\/(?:cases|caseworkers)|\/caseworkers\//i.test(normalized)) {
    return `CCD Data Store route${sanitizedRoute ? `: ${sanitizedRoute}` : ''}`;
  }
  return sanitizedRoute ? `XUI downstream API route: ${sanitizedRoute}` : null;
}

function deriveFailureSource(failureType: FailureType, error: string, topSuspect: string): string {
  const signal = `${error}\n${topSuspect}`;
  if (failureType === 'IDENTITY_SCHEDULING_TIMEOUT') {
    return 'Test identity lease scheduler';
  }
  if (/Direct CCD aggregated-jurisdictions preflight failed/i.test(signal)) {
    return 'XUI aggregated caseworker route';
  }
  if (/Direct CCD case create failed/i.test(signal)) {
    return 'CCD Data Store direct case-create route: POST /data/caseworkers/:uid/jurisdictions/:jurisdiction/case-types/:caseType/cases?ignore-warning=false';
  }
  if (/Direct CCD case validate failed/i.test(signal)) {
    return 'CCD Data Store direct case-validation route: POST /data/caseworkers/:uid/jurisdictions/:jurisdiction/case-types/:caseType/validate';
  }
  if (/Failed to fetch direct CCD event token/i.test(signal)) {
    return 'CCD Data Store direct event-token route: GET /data/caseworkers/:uid/jurisdictions/:jurisdiction/case-types/:caseType/event-triggers/:eventId/token';
  }
  if (/SessionCaptureError|session capture|IDAM login|auth\/login|login surface|App shell not detected within/i.test(signal)) {
    return 'XUI/IDAM authentication session capture';
  }
  if (failureType === 'DOWNSTREAM_API_5XX' || failureType === 'DOWNSTREAM_API_4XX') {
    return describeApiFailureSource(topSuspect) ?? 'XUI downstream API';
  }
  if (failureType === 'NETWORK_TIMEOUT' || failureType === 'SLOW_API_RESPONSE') {
    return describeApiFailureSource(topSuspect) ?? 'Backend/network dependency';
  }
  if (failureType === 'NETWORK_ERROR') {
    return describeApiFailureSource(topSuspect) ?? 'Backend/network transport';
  }
  return 'Test/application behaviour';
}

function aggregateSlowCalls(slowCalls: Array<{ url: string; duration: number; method: string }>): SlowCallAggregate[] {
  const aggregates = new Map<string, SlowCallAggregate>();
  for (const call of slowCalls) {
    const key = `${call.method}|${call.url}`;
    const current = aggregates.get(key);
    if (current) {
      current.count += 1;
      current.totalDuration += call.duration;
      current.maxDuration = Math.max(current.maxDuration, call.duration);
      continue;
    }
    aggregates.set(key, {
      count: 1,
      method: call.method,
      url: call.url,
      totalDuration: call.duration,
      maxDuration: call.duration,
    });
  }

  return Array.from(aggregates.values()).sort((a, b) => {
    if (b.maxDuration !== a.maxDuration) {
      return b.maxDuration - a.maxDuration;
    }
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    return b.totalDuration - a.totalDuration;
  });
}

function summarizeSlowEndpoint(aggregate: SlowCallAggregate): string {
  const averageDuration = Math.round(aggregate.totalDuration / aggregate.count);
  return `${aggregate.method} ${aggregate.url} (count=${aggregate.count}, avg=${averageDuration}ms, max=${Math.round(aggregate.maxDuration)}ms)`;
}

function hasStrongSlowBackendSignal(slowCalls: Array<{ url: string; duration: number; method: string }>): boolean {
  if (slowCalls.length >= STRONG_SLOW_CALL_COUNT) {
    return true;
  }
  return slowCalls.some((call) => call.duration >= STRONG_SLOW_CALL_DURATION_MS);
}

function extractFailureLocation(error: string, testInfo: TestInfo): string {
  const stackMatches = error.match(/\(([^()]+:\d+:\d+)\)/g) ?? [];
  for (const match of stackMatches) {
    const location = match.slice(1, -1);
    if (!location.includes('node_modules')) {
      return location;
    }
  }

  const directMatch = /at\s+([^\s()]+:\d+:\d+)/.exec(error);
  if (directMatch?.[1]) {
    return directMatch[1];
  }

  const file = testInfo.file ? sanitizeUrl(testInfo.file) : 'unknown';
  const line = typeof testInfo.line === 'number' ? testInfo.line : 0;
  const column = typeof testInfo.column === 'number' ? testInfo.column : 0;
  return `${file}:${line}:${column}`;
}

function summarizeExecutionSignals(signals: ExecutionSignals): string {
  return `lastUrl=${signals.lastMainFrameUrl}, navigations=${signals.mainFrameNavigationCount}, requests=${signals.totalRequestsObserved}, backendRequests=${signals.backendRequestsObserved}`;
}

function extractDirectCcdSetupFailureStatus(signal: string): number | null {
  const match =
    /(?:Direct CCD aggregated-jurisdictions preflight failed with HTTP|Failed to fetch direct CCD event token \(HTTP|Direct CCD case (?:create|validate) failed with HTTP) (\d{3})/i.exec(
      signal
    );
  if (!match?.[1]) {
    return null;
  }

  const status = Number(match[1]);
  return Number.isFinite(status) ? status : null;
}

function deriveBackendWaitFlag(
  failureType: FailureType,
  serverErrors: ApiError[],
  clientErrors: ApiError[],
  slowCalls: Array<{ url: string; duration: number; method: string }>,
  failedRequests: FailedRequest[]
): 'yes' | 'no' {
  if (failureType === 'GLOBAL_TIMEOUT_UI_STALL') {
    return 'no';
  }
  if (failureType === 'NETWORK_ERROR') {
    return 'yes';
  }
  const hasTimeoutFailedRequest = failedRequests.some((request) => /timeout|timed out|ETIMEDOUT/i.test(request.errorText));
  const hasBackendFailureSignal =
    serverErrors.length > 0 || clientErrors.length > 0 || slowCalls.length > 0 || hasTimeoutFailedRequest;
  if (hasBackendFailureSignal) {
    return 'yes';
  }
  if (failureType === 'NETWORK_TIMEOUT' || failureType === 'SLOW_API_RESPONSE') {
    return 'yes';
  }
  return 'no';
}

function isSlowOrNetworkTimeout(failureType: FailureType): boolean {
  return failureType === 'SLOW_API_RESPONSE' || failureType === 'NETWORK_TIMEOUT';
}

function deriveTimeoutPhaseMarker(
  failureType: 'TIMEOUT_NO_API_ACTIVITY' | 'GLOBAL_TIMEOUT_UI_STALL',
  inSetupHook: boolean,
  executionSignals: ExecutionSignals
): string {
  if (failureType === 'TIMEOUT_NO_API_ACTIVITY') {
    if (inSetupHook) {
      return 'setup-pre-backend';
    }
    if (executionSignals.totalRequestsObserved === 0) {
      return 'bootstrap-pre-network';
    }
    if (executionSignals.backendRequestsObserved === 0) {
      return 'ui-wait-pre-backend';
    }
    return 'ui-timeout-no-backend';
  }
  // GLOBAL_TIMEOUT_UI_STALL
  if (inSetupHook) {
    return 'setup-ui-timeout';
  }
  return executionSignals.backendRequestsObserved > 0 ? 'ui-timeout-post-backend' : 'ui-timeout-pre-backend';
}

function deriveTargetedTimeoutMarker(failureLocation: string, actionableErrorLine: string, error: string): string | undefined {
  const signal = `${failureLocation} ${actionableErrorLine} ${error}`;
  if (/dynamicProvisioningFlow\.ts|Dynamic user provisioning (failed|timed out)/i.test(signal)) {
    return 'setup-dynamic-provisioning-timeout';
  }
  if (/caseList\.po\.ts|Cases page shell did not become ready/i.test(signal)) {
    return 'ui-cases-shell-timeout';
  }
  if (/Task list filter controls did not become visible/i.test(signal)) {
    return 'ui-filter-controls-timeout';
  }
  if (
    /Task list filter checkbox .* did not (become visible|become interactive)|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within/i.test(
      signal
    )
  ) {
    return 'ui-filter-checkbox-timeout';
  }
  if (/Task list filter panel did not become ready/i.test(signal)) {
    return 'ui-filter-panel-timeout';
  }
  if (
    /Task list shell did not become ready|Task list showed service down while|Something went wrong page was displayed while waiting for task list shell/i.test(
      signal
    )
  ) {
    return 'ui-task-list-shell-timeout';
  }
  if (
    /taskList\.po\.ts|Task list filter controls did not become visible|Task list filter checkbox .* did not become interactive|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within|Task list filter panel did not become ready|Task list shell did not become ready|Task list showed service down while|Something went wrong page was displayed while waiting for task list shell/i.test(
      signal
    )
  ) {
    return 'ui-filter-panel-timeout';
  }
  return undefined;
}

function derivePhaseMarker(
  failureType: FailureType,
  error: string,
  executionSignals: ExecutionSignals,
  backendWait: 'yes' | 'no',
  failureLocation: string,
  actionableErrorLine: string
): string {
  const targetedMarker = deriveTargetedTimeoutMarker(failureLocation, actionableErrorLine, error);
  if (targetedMarker) {
    return targetedMarker;
  }
  const inSetupHook = /beforeEach|beforeAll|hook/i.test(error);

  if (failureType === 'TIMEOUT_NO_API_ACTIVITY' || failureType === 'GLOBAL_TIMEOUT_UI_STALL') {
    return deriveTimeoutPhaseMarker(failureType, inSetupHook, executionSignals);
  }
  if (isSlowOrNetworkTimeout(failureType)) {
    return backendWait === 'yes' ? 'backend-wait-timeout' : 'timeout-unknown-wait';
  }
  if (failureType === 'DOWNSTREAM_API_5XX') {
    return 'backend-5xx';
  }
  if (failureType === 'DOWNSTREAM_API_4XX') {
    return 'backend-4xx';
  }
  if (failureType === 'NETWORK_ERROR') {
    return 'backend-network-error';
  }
  if (failureType === 'AUTHENTICATION_SESSION_UNAVAILABLE') {
    return 'session-capture-authentication';
  }
  if (failureType === 'IDENTITY_SCHEDULING_TIMEOUT') {
    return 'identity-lease-scheduling';
  }
  if (failureType === 'UI_ELEMENT_MISSING') {
    return backendWait === 'yes' ? 'ui-wait-post-backend' : 'ui-wait-pre-backend';
  }
  if (failureType === 'ASSERTION_FAILURE') {
    return backendWait === 'yes' ? 'assertion-post-backend' : 'assertion-pre-backend';
  }

  return backendWait === 'yes' ? 'unknown-post-backend' : 'unknown-pre-backend';
}

function extractActionableErrorLine(diagnosticText: string): string {
  const lines = stripAnsi(diagnosticText)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const nonActionablePatterns: RegExp[] = [
    /^Test timeout of \d+ms exceeded/i,
    /^Timeout of \d+ms exceeded/i,
    /^at /,
    /^Call log:/i,
    /^attachment #/i,
    /^Error Context:/i,
    /^API summary:/i,
    /^Timeout suspects:/i,
    /^ENOENT:/i,
    /^apiRequestContext\._wrapApiCall: ENOENT/i,
  ];

  for (const rawLine of lines) {
    const line = rawLine.replace(/^Error:\s*/, '');
    if (nonActionablePatterns.some((pattern) => pattern.test(line))) {
      continue;
    }
    if (line.length < 6) {
      continue;
    }
    return line.slice(0, 220);
  }

  return '';
}

function collectErrorContext(testInfo: TestInfo): ErrorContext {
  const allErrorEntries = (testInfo.errors ?? []).map((item) =>
    [item.message ?? '', item.stack ?? ''].filter(Boolean).join('\n')
  );
  const fallbackEntry = [testInfo.error?.message ?? '', testInfo.error?.stack ?? ''].filter(Boolean).join('\n');
  const diagnosticText = (allErrorEntries.length > 0 ? allErrorEntries : [fallbackEntry]).filter(Boolean).join('\n\n---\n\n');
  const primaryMessage =
    testInfo.error?.message ??
    allErrorEntries.find((entry) => entry.trim().length > 0)?.split('\n')[0] ??
    'No error message captured by Playwright';

  return {
    primaryMessage,
    diagnosticText: diagnosticText || primaryMessage,
    actionableLine: extractActionableErrorLine(diagnosticText || primaryMessage),
  };
}

interface TimeoutRootCauseContext {
  failureType: 'TIMEOUT_NO_API_ACTIVITY' | 'GLOBAL_TIMEOUT_UI_STALL';
  error: string;
  dominantSlowEndpoint: SlowCallAggregate | null;
  executionSignals: ExecutionSignals;
  failureLocation: string;
  actionableErrorLine: string;
}

function deriveTimeoutRootCause({
  failureType,
  error,
  dominantSlowEndpoint,
  executionSignals,
  failureLocation,
  actionableErrorLine,
}: TimeoutRootCauseContext): string {
  const locationHint = failureLocation && failureLocation !== 'unknown:0:0' ? ` Location: ${failureLocation}.` : '';
  const actionableHint = actionableErrorLine ? ` Last actionable error: ${actionableErrorLine}.` : '';
  const isPageClosed = /Target page, context or browser has been closed/i.test(error);
  const closureHint = isPageClosed
    ? ' Page/context was then closed by Playwright timeout teardown; locator/page-closed errors are secondary.'
    : '';
  const timeoutSignal = `${failureLocation} ${actionableErrorLine} ${error}`;

  if (/dynamicProvisioningFlow\.ts|Dynamic user provisioning (failed|timed out)/i.test(timeoutSignal)) {
    return `Dynamic user provisioning exhausted its retry budget before the browser journey started (${summarizeExecutionSignals(
      executionSignals
    )}). This is a setup/provisioning timeout, not a document-upload UI failure.${locationHint}${actionableHint}`;
  }
  if (/caseList\.po\.ts|Cases page shell did not become ready/i.test(timeoutSignal)) {
    return `The /cases shell did not become interactive before the global-search journey started (${summarizeExecutionSignals(
      executionSignals
    )}). This points to a case-list bootstrap wait rather than the mocked search response path.${closureHint}${locationHint}${actionableHint}`;
  }
  if (
    /Task list showed service down while|Something went wrong page was displayed while waiting for task list shell/i.test(
      timeoutSignal
    )
  ) {
    return `Task-list navigation reached an error/service-down state before the expected shell became usable (${summarizeExecutionSignals(
      executionSignals
    )}). This points to task-list readiness or mocked-response handling rather than a backend timeout pattern.${closureHint}${locationHint}${actionableHint}`;
  }
  if (/Task list filter controls did not become visible/i.test(timeoutSignal)) {
    return `The task-list filter controls never became visible before the global timeout (${summarizeExecutionSignals(
      executionSignals
    )}). This points to a filter-shell readiness stall rather than a backend-response failure.${closureHint}${locationHint}${actionableHint}`;
  }
  if (
    /Task list filter checkbox .* did not (become visible|become interactive)|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within/i.test(
      timeoutSignal
    )
  ) {
    return `A task-list filter checkbox never became usable before the global timeout (${summarizeExecutionSignals(
      executionSignals
    )}). This points to a filter-control state/interaction stall rather than a backend-response failure.${closureHint}${locationHint}${actionableHint}`;
  }
  if (/Task list filter panel did not become ready/i.test(timeoutSignal)) {
    return `The task-list filter panel never became usable before the global timeout (${summarizeExecutionSignals(
      executionSignals
    )}). This points to filter-panel readiness rather than a backend-response failure.${closureHint}${locationHint}${actionableHint}`;
  }
  if (
    /taskList\.po\.ts|Task list filter controls did not become visible|Task list filter checkbox .* did not become interactive|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within|Task list filter panel did not become ready|Task list shell did not become ready/i.test(
      timeoutSignal
    )
  ) {
    return `The task-list filter controls never became interactive before the global timeout (${summarizeExecutionSignals(
      executionSignals
    )}). This points to a UI-shell/filter readiness stall rather than a backend-response failure.${closureHint}${locationHint}${actionableHint}`;
  }

  if (failureType === 'TIMEOUT_NO_API_ACTIVITY') {
    const inSetupHook = /beforeEach|beforeAll|hook/i.test(error);
    const phaseHint = inSetupHook
      ? 'Likely stuck in session bootstrap, navigation, or UI wait before backend calls.'
      : 'Likely spent timeout budget in UI-only steps/retries before backend calls were triggered.';
    const telemetryHint =
      executionSignals.totalRequestsObserved === 0
        ? ' No page telemetry requests were observed, so setup or other non-page async work may sit outside this monitor.'
        : '';
    return `Global test timeout with no page-observed backend API activity (${summarizeExecutionSignals(
      executionSignals
    )}). ${phaseHint}${telemetryHint}${closureHint}${locationHint}${actionableHint}`;
  }

  // GLOBAL_TIMEOUT_UI_STALL
  const slowHint = dominantSlowEndpoint
    ? ` Observed isolated slow backend call (${summarizeSlowEndpoint(dominantSlowEndpoint)}), but not enough evidence to treat backend latency as dominant root cause.`
    : '';
  return `Global test timeout during UI workflow (${summarizeExecutionSignals(executionSignals)}). Backend activity occurred, but no dominant backend failure/timeout pattern was captured.${slowHint}${closureHint}${locationHint}${actionableHint}`;
}

interface RootCauseContext {
  failureType: FailureType;
  testStatus: TestInfo['status'];
  error: string;
  timeoutSummary: string;
  dominantSlowEndpoint: SlowCallAggregate | null;
  topSuspect: string;
  executionSignals: ExecutionSignals;
  failureLocation: string;
  actionableErrorLine: string;
}

function deriveLikelyRootCause({
  failureType,
  testStatus,
  error,
  timeoutSummary,
  dominantSlowEndpoint,
  topSuspect,
  executionSignals,
  failureLocation,
  actionableErrorLine,
}: RootCauseContext): string {
  const isPageClosed = /Target page, context or browser has been closed/i.test(error);
  const readinessSignal = `${failureLocation} ${actionableErrorLine} ${error}`;
  const directCcdSetupFailureStatus = extractDirectCcdSetupFailureStatus(readinessSignal);

  if (failureType === 'AUTHENTICATION_SESSION_UNAVAILABLE') {
    return `The XUI/IDAM login surface did not become available while capturing a session (${summarizeExecutionSignals(
      executionSignals
    )}). No credentials were submitted; this is an authentication/session-capture infrastructure failure, not a journey assertion.`;
  }

  if (failureType === 'IDENTITY_SCHEDULING_TIMEOUT') {
    return `No compatible configured identity became free within the bounded scheduling window (${summarizeExecutionSignals(
      executionSignals
    )}). This is identity-pool contention or a leaked lease, not a missing credential or UI failure.`;
  }

  if (/dynamicProvisioningFlow\.ts|Dynamic user provisioning (failed|timed out)/i.test(readinessSignal)) {
    return `Dynamic user provisioning exhausted its retry budget before the browser journey started (${summarizeExecutionSignals(
      executionSignals
    )}). This is a setup/provisioning timeout, not a document-upload UI failure.`;
  }

  if (directCcdSetupFailureStatus !== null) {
    const severityHint =
      directCcdSetupFailureStatus >= 500
        ? 'downstream 5xx response'
        : directCcdSetupFailureStatus >= 400
          ? 'downstream 4xx response'
          : `HTTP ${directCcdSetupFailureStatus} response`;
    const stage = /Direct CCD case create failed/i.test(readinessSignal)
      ? 'case-create submission'
      : /Direct CCD case validate failed/i.test(readinessSignal)
        ? 'case-validation submission'
        : 'event-token bootstrap';
    return `Direct CCD ${stage} failed with ${severityHint} before the case journey could start (${summarizeExecutionSignals(
      executionSignals
    )}).`;
  }

  if (/caseList\.po\.ts|Cases page shell did not become ready/i.test(readinessSignal)) {
    return `The /cases shell did not become interactive before the search journey started (${summarizeExecutionSignals(
      executionSignals
    )}). This points to case-list bootstrap readiness rather than the mocked backend response path.`;
  }
  if (/Submit button did not become available/i.test(readinessSignal)) {
    return `The create-case review page rendered without a submit action matching the supported accessible labels (${summarizeExecutionSignals(
      executionSignals
    )}). Inspect the visible action labels and locator contract; unrelated slow calls are supporting telemetry, not the diagnosed cause.`;
  }
  if (
    /Task list showed service down while|Something went wrong page was displayed while waiting for task list shell/i.test(
      readinessSignal
    )
  ) {
    return `Task-list navigation reached an error/service-down state before the expected shell became usable (${summarizeExecutionSignals(
      executionSignals
    )}). This points to task-list readiness or mocked-response handling rather than a backend-response failure.`;
  }
  if (/Task list filter controls did not become visible/i.test(readinessSignal)) {
    return `The task-list filter controls never became visible before the test failed (${summarizeExecutionSignals(
      executionSignals
    )}). This points to filter-shell readiness rather than a backend-response failure.`;
  }
  if (
    /Task list filter checkbox .* did not (become visible|become interactive)|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within/i.test(
      readinessSignal
    )
  ) {
    return `A task-list filter checkbox never became usable before the test failed (${summarizeExecutionSignals(
      executionSignals
    )}). This points to filter-control state/interaction rather than a backend-response failure.`;
  }
  if (/Task list filter panel did not become ready/i.test(readinessSignal)) {
    return `The task-list filter panel never became usable before the test failed (${summarizeExecutionSignals(
      executionSignals
    )}). This points to filter-panel readiness rather than a backend-response failure.`;
  }

  if (
    /taskList\.po\.ts|Task list filter controls did not become visible|Task list filter checkbox .* did not become interactive|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within|Task list filter panel did not become ready|Task list shell did not become ready/i.test(
      readinessSignal
    )
  ) {
    return `The task-list shell or filter controls never became interactive before the test failed (${summarizeExecutionSignals(
      executionSignals
    )}). This points to UI-shell/filter readiness rather than a backend-response failure.`;
  }

  if (failureType === 'TIMEOUT_NO_API_ACTIVITY' || failureType === 'GLOBAL_TIMEOUT_UI_STALL') {
    return deriveTimeoutRootCause({
      failureType,
      error,
      dominantSlowEndpoint,
      executionSignals,
      failureLocation,
      actionableErrorLine,
    });
  }

  if (isSlowOrNetworkTimeout(failureType) && dominantSlowEndpoint) {
    const endpointSummary = summarizeSlowEndpoint(dominantSlowEndpoint);
    return testStatus === 'timedOut' || isPageClosed
      ? `Global test timeout reached while backend dependency remained slow: ${endpointSummary}`
      : `Backend dependency latency likely caused failure: ${endpointSummary}`;
  }

  if (isSlowOrNetworkTimeout(failureType) && timeoutSummary) {
    return `Timeout-related failure with backend/network suspects: ${timeoutSummary}`;
  }

  if (failureType === 'DOWNSTREAM_API_5XX') {
    return `Downstream 5xx response caused workflow failure (${topSuspect})`;
  }

  if (failureType === 'DOWNSTREAM_API_4XX') {
    return `Downstream 4xx response likely blocked workflow (${topSuspect})`;
  }
  if (failureType === 'NETWORK_ERROR') {
    return `Backend transport failure observed (${topSuspect})`;
  }

  if (isPageClosed && testStatus === 'timedOut') {
    return 'Page was closed because the test exceeded the global timeout budget';
  }

  if (topSuspect !== 'No backend/API suspect identified') {
    return `Likely failure driver: ${topSuspect}`;
  }

  return 'No dominant backend suspect identified; inspect stack/location and trace';
}

interface ClassifyFailureContext {
  error: string;
  serverErrors: ApiError[];
  clientErrors: ApiError[];
  slowCalls: Array<{ url: string; duration: number; method: string }>;
  failedRequests: FailedRequest[];
  networkTimeout: boolean;
  testStatus: TestInfo['status'];
  executionSignals: ExecutionSignals;
  actionableErrorLine?: string;
  failureLocation?: string;
}

/**
 * Classify test failure type based on error message and API call patterns.
 * Follows HMCTS observability standards for instant root cause diagnosis.
 */
function classifyFailure({
  error,
  serverErrors,
  clientErrors,
  slowCalls,
  failedRequests,
  networkTimeout,
  testStatus,
  executionSignals,
  actionableErrorLine = '',
  failureLocation = '',
}: ClassifyFailureContext): FailureType {
  const normalizedError = error.toLowerCase();
  const hasTimeoutKeyword = normalizedError.includes('timeout') || normalizedError.includes('timed out');
  const hasBackendFailureSignals = serverErrors.length + clientErrors.length + slowCalls.length + failedRequests.length > 0;
  const hasStrongSlowSignal = hasStrongSlowBackendSignal(slowCalls);
  const hasLocatorSignal = error.includes('locator') || error.includes('element') || error.includes('waiting for');
  const readinessSignal = `${failureLocation} ${actionableErrorLine} ${error}`;
  const directCcdSetupFailureStatus = extractDirectCcdSetupFailureStatus(readinessSignal);
  const hasUiReadinessSignal =
    /Submit button did not become available|Cases page shell did not become ready|Task list shell did not become ready|Task list filter panel did not become ready|Task list filter controls did not become visible|Task list filter checkbox .* did not become interactive|Task list filter checkbox .* state could not be read|Failed to clear .* filter group within|Task list showed service down while|Something went wrong page was displayed while waiting for task list shell/i.test(
      readinessSignal
    );
  const hasNetworkTimeoutFailure =
    networkTimeout || failedRequests.some((request) => /timeout|timed out|ETIMEDOUT/i.test(request.errorText));
  const hasSessionCaptureFailure =
    /SessionCaptureError|session capture|IDAM login|auth\/login|login surface|App shell not detected within/i.test(
      `${error} ${actionableErrorLine}`
    );

  if (/IdentityLeaseTimeoutError|Identity scheduling timed out/i.test(error)) {
    return 'IDENTITY_SCHEDULING_TIMEOUT';
  }

  if (hasSessionCaptureFailure) {
    return 'AUTHENTICATION_SESSION_UNAVAILABLE';
  }

  if (directCcdSetupFailureStatus !== null) {
    if (directCcdSetupFailureStatus >= 500) {
      return 'DOWNSTREAM_API_5XX';
    }
    if (directCcdSetupFailureStatus >= 400) {
      return 'DOWNSTREAM_API_4XX';
    }
  }
  if (failedRequests.some((request) => isNetworkTransportError(request.errorText))) {
    return 'NETWORK_ERROR';
  }
  if (serverErrors.length > 0) {
    return 'DOWNSTREAM_API_5XX';
  }
  if (clientErrors.length > 0) {
    return 'DOWNSTREAM_API_4XX';
  }
  if (hasNetworkTimeoutFailure) {
    return slowCalls.length > 0 ? 'SLOW_API_RESPONSE' : 'NETWORK_TIMEOUT';
  }
  if (/Submit button did not become available/i.test(readinessSignal)) {
    return 'UI_ELEMENT_MISSING';
  }
  if (testStatus !== 'timedOut' && (hasLocatorSignal || hasUiReadinessSignal) && !hasBackendFailureSignals) {
    return 'UI_ELEMENT_MISSING';
  }
  if (testStatus === 'timedOut' || hasTimeoutKeyword) {
    if ((hasLocatorSignal || hasUiReadinessSignal) && !hasBackendFailureSignals) {
      return 'GLOBAL_TIMEOUT_UI_STALL';
    }
    if (!hasBackendFailureSignals && executionSignals.backendRequestsObserved === 0) {
      return 'TIMEOUT_NO_API_ACTIVITY';
    }
    if (hasStrongSlowSignal) {
      return 'SLOW_API_RESPONSE';
    }
    return 'GLOBAL_TIMEOUT_UI_STALL';
  }
  if (hasLocatorSignal || hasUiReadinessSignal) {
    return 'UI_ELEMENT_MISSING';
  }
  if (error.includes('expect') || error.includes('Expected') || error.includes('Received')) {
    return 'ASSERTION_FAILURE';
  }
  return 'UNKNOWN';
}

/**
 * Helper to determine if a URL is a backend API endpoint.
 * Excludes static assets (JS, CSS) from monitoring.
 */
function isBackendApi(url: string): boolean {
  return (
    (url.includes('/api/') ||
      url.includes('/data/') ||
      url.includes('/auth/') ||
      url.includes('/workallocation/') ||
      url.includes('/aggregated/') ||
      url.includes('/caseworkers/')) &&
    !url.includes('.js') &&
    !url.includes('.css')
  );
}

/**
 * Creates a response handler for tracking API errors.
 * Monitors 4xx and 5xx responses, excluding known benign errors.
 */
function createResponseHandler(
  apiErrors: ApiError[],
  maxTracked: number,
  isKnownBenignApiError: (url: string, method: string, status: number) => boolean
) {
  return async (response: Response) => {
    try {
      const url = response.url();
      if (!isBackendApi(url)) {
        return;
      }

      const status = response.status();
      const request = response.request();
      const method = request.method();
      const refererHeader = request.headers()['referer'] ?? '';
      const frameUrl = request.frame()?.url() ?? '';
      const initiatedFrom = sanitizeUrl(refererHeader || frameUrl || 'unknown');
      const resourceType = request.resourceType();
      const sanitizedUrl = sanitizeUrl(url);

      // Track all 4xx and 5xx errors
      if (status >= 400 && !isKnownBenignApiError(sanitizedUrl, method, status)) {
        // A route-fulfilled response has no server address, which keeps mocked 5xx out of service-failure evidence.
        const servedByNetwork = status >= 500 ? (await response.serverAddr().catch(() => null)) !== null : undefined;
        apiErrors.push({ url: sanitizedUrl, status, method, initiatedFrom, resourceType, servedByNetwork });
        if (apiErrors.length > maxTracked) {
          apiErrors.shift();
        }
      }
    } catch (err) {
      // Ignore response parsing errors - test should not fail due to monitoring
      logger.warn('Failed to process response in monitoring', { error: err });
    }
  };
}

/**
 * Creates a request finished handler for tracking slow API calls.
 */
function createRequestFinishedHandler(
  slowCalls: Array<{ url: string; duration: number; method: string }>,
  slowThreshold: number,
  maxTracked: number
) {
  return (request: Request) => {
    const url = request.url();
    if (!isBackendApi(url)) {
      return;
    }

    const timing = request.timing();
    if (timing.responseEnd !== -1 && timing.responseEnd > slowThreshold) {
      slowCalls.push({
        url: sanitizeUrl(url),
        duration: timing.responseEnd,
        method: request.method(),
      });
      if (slowCalls.length > maxTracked) {
        slowCalls.shift();
      }
    }
  };
}

/**
 * Creates a request failed handler for tracking failed network requests.
 */
function createRequestFailedHandler(failedRequests: FailedRequest[], maxTracked: number, networkTimeoutRef: { value: boolean }) {
  return (request: Request) => {
    const url = request.url();
    if (isBackendApi(url)) {
      const failure = request.failure();
      const refererHeader = request.headers()['referer'] ?? '';
      const frameUrl = request.frame()?.url() ?? '';
      const initiatedFrom = sanitizeUrl(refererHeader || frameUrl || 'unknown');
      const resourceType = request.resourceType();
      failedRequests.push({
        url: sanitizeUrl(url),
        method: request.method(),
        errorText: redactText(failure?.errorText ?? 'Unknown request failure'),
        initiatedFrom,
        resourceType,
      });
      if (failedRequests.length > maxTracked) {
        failedRequests.shift();
      }
      if (failure?.errorText?.includes('Timeout') || failure?.errorText?.includes('timeout')) {
        networkTimeoutRef.value = true;
      }
    }
  };
}

interface FailureDiagnosisContext {
  testInfo: TestInfo;
  testStatus: TestInfo['status'];
  error: string;
  primaryError: string;
  actionableError: string;
  setupMarker: string;
  apiErrors: ApiError[];
  failedRequests: FailedRequest[];
  slowCalls: Array<{ url: string; duration: number; method: string }>;
  networkTimeout: boolean;
  slowThreshold: number;
  executionSignals: ExecutionSignals;
}

const failureDiagnosisStatuses = new Set<TestInfo['status']>(['failed', 'timedOut', 'interrupted']);

function shouldAttachFailureDiagnosis(status: TestInfo['status']): boolean {
  return failureDiagnosisStatuses.has(status);
}

/**
 * Attaches failure diagnosis annotations and artifacts to test info.
 * Follows HMCTS observability standards for instant root cause diagnosis.
 */
async function attachFailureDiagnosis(context: FailureDiagnosisContext): Promise<void> {
  const {
    testInfo,
    testStatus,
    error,
    primaryError,
    actionableError,
    setupMarker,
    apiErrors,
    failedRequests,
    slowCalls,
    networkTimeout,
    slowThreshold,
    executionSignals,
  } = context;
  const serverErrors = apiErrors.filter((e) => e.status >= 500);
  const clientErrors = apiErrors.filter((e) => e.status >= 400 && e.status < 500);
  const failureLocation = extractFailureLocation(error, testInfo);
  const failureType = classifyFailure({
    error,
    serverErrors,
    clientErrors,
    slowCalls,
    failedRequests,
    networkTimeout,
    testStatus,
    executionSignals,
    actionableErrorLine: actionableError,
    failureLocation,
  });
  const timeoutSuspects = buildTimeoutSuspects(slowCalls, failedRequests);
  const slowCallAggregates = aggregateSlowCalls(slowCalls);
  const dominantSlowEndpoint = slowCallAggregates[0] ?? null;
  const slowEndpointSummary = slowCallAggregates.slice(0, 3).map((entry) => summarizeSlowEndpoint(entry));
  const topSuspect = buildTopSuspect(failureType, timeoutSuspects, serverErrors, clientErrors, failedRequests, slowCalls);
  const timeoutSummary =
    failureType === 'NETWORK_TIMEOUT' || failureType === 'SLOW_API_RESPONSE'
      ? buildBoundedApiDetails(timeoutSuspects, MAX_API_ERRORS_DETAILS_CHARS) ||
        'No backend timeout call captured (likely UI timeout or non-API wait)'
      : '';
  const backendWait = deriveBackendWaitFlag(failureType, serverErrors, clientErrors, slowCalls, failedRequests);
  const phaseMarker = derivePhaseMarker(failureType, error, executionSignals, backendWait, failureLocation, actionableError);
  const currentPhase = testInfo.annotations.find((annotation) => annotation.type === PHASE_ANNOTATION_TYPE)?.description;
  annotatePhase(testInfo, derivePhase(failureType, error, currentPhase));
  const likelyRootCause = deriveLikelyRootCause({
    failureType,
    testStatus,
    error,
    timeoutSummary,
    dominantSlowEndpoint,
    topSuspect,
    executionSignals,
    failureLocation,
    actionableErrorLine: actionableError,
  });
  const executionSignalSummary = summarizeExecutionSignals(executionSignals);
  const failureSource = deriveFailureSource(failureType, error, topSuspect);
  const slowEndpointDetails = buildBoundedApiDetails(slowEndpointSummary, MAX_API_ERRORS_DETAILS_CHARS);
  const safeFailureSource = redactText(failureSource);
  const safePhaseMarker = redactText(phaseMarker);
  const safeSetupMarker = redactText(setupMarker);
  const safeBackendWait = redactText(backendWait);
  const safeLikelyRootCause = redactText(likelyRootCause);
  const safeFailureLocation = redactText(failureLocation);
  const safeExecutionSignalSummary = redactText(executionSignalSummary);
  const safeActionableError = redactText(actionableError);
  const safeTopSuspect = redactText(topSuspect);
  const safeSlowEndpointDetails = redactText(slowEndpointDetails);
  const safeTimeoutSummary = redactText(timeoutSummary);

  const diagnosis = [
    `Test failed: ${redactText(testInfo.title)}`,
    `Status: ${testStatus}`,
    `Failure type: ${failureType}`,
    `Failure source: ${safeFailureSource}`,
    `Phase marker: ${safePhaseMarker}`,
    `Setup marker: ${safeSetupMarker}`,
    `Backend wait: ${safeBackendWait}`,
    `Likely root cause: ${safeLikelyRootCause}`,
    `Failure location: ${safeFailureLocation}`,
    `Execution signals: ${safeExecutionSignalSummary}`,
    safeActionableError ? `Actionable error: ${safeActionableError}` : '',
    primaryError ? `Error: ${redactText(primaryError)}` : '',
    `API summary: total=${apiErrors.length + failedRequests.length + slowCalls.length}, 5xx=${serverErrors.length}, 4xx=${clientErrors.length}, requestfailed=${failedRequests.length}, slow>${slowThreshold}ms=${slowCalls.length}`,
    safeSlowEndpointDetails ? `Slow endpoint summary: ${safeSlowEndpointDetails}` : '',
    safeTimeoutSummary ? `Timeout suspects: ${safeTimeoutSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  logger.error(diagnosis);

  // Surface to Odhín report as annotations
  testInfo.annotations.push(
    { type: 'Failure type', description: failureType },
    { type: 'Failure source', description: safeFailureSource },
    { type: 'Phase marker', description: safePhaseMarker },
    { type: 'Setup marker', description: safeSetupMarker },
    { type: 'Backend wait', description: safeBackendWait },
    { type: 'Likely root cause', description: safeLikelyRootCause },
    { type: 'Failure location', description: safeFailureLocation },
    { type: 'Execution signals', description: safeExecutionSignalSummary },
    { type: 'Top suspect', description: safeTopSuspect }
  );
  if (actionableError) {
    testInfo.annotations.push({ type: 'Actionable error', description: safeActionableError });
  }

  if (testInfo.error && !testInfo.error.message?.startsWith('[Failure source:')) {
    testInfo.error.message = `[Failure source: ${failureSource}]\n${testInfo.error.message}`;
  }

  if (failureType === 'DOWNSTREAM_API_5XX' || failureType === 'DOWNSTREAM_API_4XX' || failedRequests.length > 0) {
    const summarizedFailedCalls = summarizeApiFailures(serverErrors, clientErrors, failedRequests);
    const boundedApiDetails = buildBoundedApiDetails(summarizedFailedCalls, MAX_API_ERRORS_DETAILS_CHARS);
    testInfo.annotations.push({
      type: 'API errors',
      description: `${summarizedFailedCalls.length} unique failed endpoint/outcome combination(s) captured`,
    });
    if (boundedApiDetails) {
      testInfo.annotations.push({ type: 'API errors (details)', description: boundedApiDetails });
    }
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
    if (slowEndpointDetails) {
      testInfo.annotations.push({
        type: 'Slow endpoint summary',
        description: slowEndpointDetails,
      });
    }
  }

  if (timeoutSummary) {
    testInfo.annotations.push({ type: 'Timeout suspects', description: timeoutSummary });
  }

  // Attach diagnosis to Playwright HTML report
  await testInfo.attach('Failure diagnosis', {
    body: diagnosis,
    contentType: 'text/plain',
  });

  // Persist a redacted file in this test's isolated output directory for Jenkins archiving.
  const failureData = JSON.stringify(
    {
      failureType,
      phaseMarker: safePhaseMarker,
      setupMarker: safeSetupMarker,
      backendWait: safeBackendWait,
      likelyRootCause: safeLikelyRootCause,
      failureLocation: safeFailureLocation,
      actionableError: safeActionableError,
      executionSignals: redactValue(executionSignals),
      topSuspect: safeTopSuspect,
      slowEndpointSummary: slowEndpointSummary.map(redactText),
      apiErrors: redactValue(apiErrors),
      failedRequests: redactValue(failedRequests),
      slowCalls: redactValue(slowCalls),
      networkTimeout,
      timestamp: new Date().toISOString(),
    },
    null,
    2
  );
  const failureDataPath = testInfo.outputPath('failure-data.json');
  await mkdir(dirname(failureDataPath), { recursive: true });
  await writeFile(failureDataPath, failureData, 'utf8');
  await testInfo.attach('failure-data.json', {
    path: failureDataPath,
    contentType: 'application/json',
  });

  await testInfo.attach('failure-context.json', {
    body: JSON.stringify(
      buildFailureContext({
        testInfo,
        status: testStatus,
        retry: testInfo.retry,
        project: testInfo.project.name,
        worker: testInfo.workerIndex,
        annotations: testInfo.annotations,
        failureLocation,
        actionableError,
        executionSignals,
        likelyRootCause,
      }),
      null,
      2
    ),
    contentType: 'application/json',
  });
}

async function attachFailureDiagnosisIfNeeded(
  testInfo: TestInfo,
  buildContext: () => Omit<FailureDiagnosisContext, 'testInfo' | 'testStatus'>
): Promise<void> {
  if (shouldAttachFailureDiagnosis(testInfo.status)) {
    const context = buildContext();
    await attachFailureDiagnosis({ testInfo, testStatus: testInfo.status, ...context });
    await attachServiceFailures(testInfo, context.apiErrors);
  }
}

// Gather all fixture types into a common type
export type CustomFixtures = PageFixtures & UtilsFixtures;
export interface TestFixtures extends CustomFixtures {
  /** Per-attempt trace; `traceId` is the W3C trace id sent as `traceparent` to the target environment. */
  analyticsAttempt: AttemptTelemetry | undefined;
  benignApiErrorRuleRegistry: BenignApiErrorRuleRegistry;
  registerBenignApiErrorRule: BenignApiErrorRuleRegistry['registerBenignApiErrorRule'];
  identityLease: {
    acquire: (requirements: IdentityCompatibilityRequirements) => Promise<IdentityLease>;
  };
}

interface WorkerFixtures {
  lighthousePort: number;
}

// Extend 'test' object using custom fixtures with enhanced failure diagnosis
export const test = baseTest.extend<TestFixtures, WorkerFixtures>({
  ...pageFixtures,
  ...utilsFixtures,
  ...analyticsFixtures,

  // Playwright fixture functions must use object destructuring here.
  // eslint-disable-next-line no-empty-pattern
  benignApiErrorRuleRegistry: async ({}, use) => {
    await use(createBenignApiErrorRuleRegistry());
  },

  registerBenignApiErrorRule: async ({ benignApiErrorRuleRegistry }, use) => {
    await use(benignApiErrorRuleRegistry.registerBenignApiErrorRule);
  },

  // eslint-disable-next-line no-empty-pattern
  identityLease: async ({}, use, testInfo) => {
    const releases: Array<() => Promise<void>> = [];
    const timing = resolveIdentityLeaseTiming();
    const originalTimeoutMs = testInfo.timeout;
    const fixtureStartedAt = Date.now();
    const acquire = async <T extends IdentityLease>(leaseFactory: () => Promise<T>): Promise<T> => {
      const elapsedBeforeAcquireMs = Date.now() - fixtureStartedAt;
      const timeouts = resolveIdentityLeaseTestTimeouts(originalTimeoutMs, elapsedBeforeAcquireMs, timing);
      testInfo.setTimeout(timeouts.duringAcquireMs);
      const acquireStartedAt = Date.now();
      const lease = await inPhase(testInfo, 'setup', leaseFactory);
      releases.push(lease.release);
      // The wait headroom above is temporary; the lasting extension covers only the time actually spent so far.
      const afterAcquireMs = resolveIdentityLeaseTestTimeouts(
        originalTimeoutMs,
        Date.now() - fixtureStartedAt,
        timing
      ).afterAcquireMs;
      testInfo.setTimeout(afterAcquireMs);
      attemptFor(testInfo)?.recordIdentityUse({
        pool: lease.identity?.pool,
        role: lease.identity?.role,
        identity: lease.identity?.userIdentifier,
        waitMs: Date.now() - acquireStartedAt,
      });
      annotateIdentityLeaseWait(testInfo, Date.now() - acquireStartedAt, afterAcquireMs, Boolean(process.env.PW_CAPACITY_REPORT));
      return lease;
    };
    let releaseFailures: PromiseRejectedResult[] = [];
    try {
      await use({
        acquire: (requirements) => acquire(() => acquireIdentityLease(requirements, process.env, fetch, originalTimeoutMs)),
      });
    } finally {
      const releaseResults = await Promise.allSettled(releases.reverse().map((release) => release()));
      releaseFailures = releaseResults.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    }
    if (releaseFailures.length > 0) {
      if (testInfo.errors.length === 0) {
        annotatePhase(testInfo, 'teardown');
      }
      const reasons = releaseFailures.map(({ reason }) => (reason instanceof Error ? reason.message : String(reason)));
      throw new FrameworkError(
        'LEASE_RELEASE_FAILED',
        'teardown',
        `Failed to release ${releaseFailures.length} identity lease(s) during test teardown: ${reasons.join('; ')}`
      );
    }
  },

  page: async ({ page, benignApiErrorRuleRegistry }, use, testInfo) => {
    const apiErrors: ApiError[] = [];
    const failedRequests: FailedRequest[] = [];
    const slowCalls: Array<{ url: string; duration: number; method: string }> = [];
    const networkTimeoutRef = { value: false };
    const liveTimerEnabled = isLiveTestTimerEnabled();
    const finalScreenshotEnabled = isFinalScreenshotEnabled();
    const liveTimerIntervalMs = getLiveTestTimerIntervalMs();
    const testStartEpochMs = Date.now();
    let mainFrameNavigationCount = 0;
    let totalRequestsObserved = 0;
    let backendRequestsObserved = 0;
    let lastMainFrameUrl = sanitizeUrl(page.url() || 'about:blank');
    let liveTimerHandle: NodeJS.Timeout | undefined;
    const maxTracked = 500;
    const slowThreshold = getApiSlowThresholdMs();

    if (liveTimerEnabled) {
      logger.info('Test timer started', {
        title: testInfo.title,
        project: testInfo.project.name,
        worker: process.env.TEST_WORKER_INDEX ?? 'unknown',
        intervalMs: liveTimerIntervalMs,
      });
      liveTimerHandle = setInterval(() => {
        const elapsedMs = Date.now() - testStartEpochMs;
        logger.info('Test in progress', {
          title: testInfo.title,
          elapsedMs,
          elapsed: formatElapsed(elapsedMs),
          worker: process.env.TEST_WORKER_INDEX ?? 'unknown',
          setupMarker: getSetupMarker(page),
          lastUrl: lastMainFrameUrl,
        });
      }, liveTimerIntervalMs);
      liveTimerHandle.unref?.();
    }

    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) {
        return;
      }
      mainFrameNavigationCount += 1;
      lastMainFrameUrl = sanitizeUrl(frame.url() || lastMainFrameUrl);
    });
    page.on('request', (request) => {
      totalRequestsObserved += 1;
      if (isBackendApi(request.url())) {
        backendRequestsObserved += 1;
      }
    });

    // Set up monitoring handlers
    page.on('response', createResponseHandler(apiErrors, maxTracked, benignApiErrorRuleRegistry.isKnownBenignApiError));
    page.on('requestfinished', createRequestFinishedHandler(slowCalls, slowThreshold, maxTracked));
    page.on('requestfailed', createRequestFailedHandler(failedRequests, maxTracked, networkTimeoutRef));
    const browserServiceFailures = listenForBrowserServiceFailures(page);
    await flushPendingServiceFailures(testInfo);
    const attempt = attemptFor(testInfo);
    await installTraceHeaderRoute(page.context(), attempt);
    listenForBrowserSignals(page, attempt);

    annotatePhase(testInfo, 'test');
    try {
      await use(page);
    } finally {
      notePhase(testInfo, 'teardown');
      if (liveTimerHandle) {
        clearInterval(liveTimerHandle);
      }
    }

    let finalScreenshotError = '';
    if (finalScreenshotEnabled && !page.isClosed() && testInfo.status !== 'skipped') {
      try {
        const finalScreenshot = await page.screenshot({ fullPage: true });
        await testInfo.attach('final-state.png', {
          body: finalScreenshot,
          contentType: 'image/png',
        });
      } catch (error) {
        finalScreenshotError = redactText(error instanceof Error ? error.message : error);
        logger.warn('Optional final screenshot capture failed', { error: finalScreenshotError });
      }
    }

    // On test failure, classify the root cause and attach diagnosis
    await attachFailureDiagnosisIfNeeded(testInfo, () => {
      const errorContext = collectErrorContext(testInfo);
      return {
        error: errorContext.diagnosticText,
        primaryError: errorContext.primaryMessage,
        actionableError: errorContext.actionableLine,
        setupMarker: getSetupMarker(page),
        apiErrors,
        failedRequests,
        slowCalls,
        networkTimeout: networkTimeoutRef.value,
        slowThreshold,
        executionSignals: {
          lastMainFrameUrl,
          mainFrameNavigationCount,
          totalRequestsObserved,
          backendRequestsObserved,
          finalScreenshotError,
        },
      };
    });

    if (shouldAttachFailureDiagnosis(testInfo.status)) {
      await browserServiceFailures.flush(testInfo);
      // Optional (PW_TEST_TELEMETRY): drain the client buffer and fetch the server slice while the page is still open.
      await collectTestTelemetry(attempt, { page });
    }

    if (liveTimerEnabled) {
      const elapsedMs = Date.now() - testStartEpochMs;
      logger.info('Test timer finished', {
        title: testInfo.title,
        status: testInfo.status,
        elapsedMs,
        elapsed: formatElapsed(elapsedMs),
        worker: process.env.TEST_WORKER_INDEX ?? 'unknown',
      });
    }
  },

  // Worker scoped fixtures need to be defined separately
  lighthousePort: [
    async ({ browserName }, use) => {
      const port = await getPort();
      logger.info('Allocated lighthouse port', { browserName, port });
      await use(port);
    },
    { scope: 'worker' },
  ],
});

// If you were extending assertions, you would also import the "expect" property from this file
export const expect = test.expect;

export const __test__ = {
  shouldAttachFailureDiagnosis: (status: TestInfo['status']) => shouldAttachFailureDiagnosis(status),
  attachFailureDiagnosisIfNeeded: (
    testInfo: TestInfo,
    buildContext: () => Omit<FailureDiagnosisContext, 'testInfo' | 'testStatus'>
  ) => attachFailureDiagnosisIfNeeded(testInfo, buildContext),
  classifyFailure: (context: ClassifyFailureContext) => classifyFailure(context),
  deriveFailureSource: (failureType: FailureType, error: string, topSuspect: string) =>
    deriveFailureSource(failureType, error, topSuspect),
  derivePhaseMarker: (
    failureType: FailureType,
    error: string,
    executionSignals: ExecutionSignals,
    backendWait: 'yes' | 'no',
    failureLocation: string,
    actionableErrorLine: string
  ) => derivePhaseMarker(failureType, error, executionSignals, backendWait, failureLocation, actionableErrorLine),
  deriveLikelyRootCause: (context: RootCauseContext) => deriveLikelyRootCause(context),
};
