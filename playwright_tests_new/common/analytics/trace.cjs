/* global module, process, require, URL */
/* eslint-disable @typescript-eslint/no-require-imports */
// Correlation spine (analytics proposal P1): one W3C trace id per test attempt, sent as a `traceparent` header to the
// target environment only. Pure helpers shared by the worker fixtures and the events reporter. Never throws.
const crypto = require('node:crypto');

const CURRENT_ATTEMPT_KEY = '__xuiAnalyticsCurrentAttempt';
const RUN_SALT_ENV = 'PW_EVENTS_RUN_SALT';
const TRACE_ID = /^[0-9a-f]{32}$/;
const SPAN_ID = /^[0-9a-f]{16}$/;
const PROCESS_SALT = crypto.randomBytes(16).toString('hex');

/** Build identity used for hashing and for the `build` event field: `<job>#<number>`, or `local`. */
function resolveBuildId(env = process.env) {
  const number = String(env.BUILD_NUMBER ?? '').trim();
  if (!number) return 'local';
  const job = String(env.JOB_NAME ?? '').trim();
  return job ? `${job}#${number}` : number;
}

/** 32 lower-case hex characters, stable for the same build, test and retry; never all zeros. */
function computeTraceId({ build = 'local', testKey = '', retry = 0 } = {}) {
  const hex = crypto
    .createHash('sha256')
    .update([build, testKey, Number(retry) || 0].join('\u0000'))
    .digest('hex')
    .slice(0, 32);
  return /^0+$/.test(hex) ? `${hex.slice(0, 31)}1` : hex;
}

/** 16 lower-case hex characters, random per call; never all zeros. */
function newSpanId() {
  const hex = crypto.randomBytes(8).toString('hex');
  return /^0+$/.test(hex) ? '0000000000000001' : hex;
}

function buildTraceparent(traceId, spanId) {
  if (!TRACE_ID.test(traceId) || !SPAN_ID.test(spanId)) return undefined;
  return `00-${traceId}-${spanId}-01`;
}

function hostOf(value) {
  try {
    const text = String(value ?? '').trim();
    if (!text) return undefined;
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).host.toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * Hosts that may receive the header: the target environment (`TEST_URL`) and any explicit `PW_TRACEPARENT_HOSTS`
 * entries. Nothing else is ever added, so third-party hosts never see the trace id.
 */
function resolveTraceHosts(env = process.env) {
  const hosts = new Set();
  for (const value of [env.TEST_URL, ...String(env.PW_TRACEPARENT_HOSTS ?? '').split(',')]) {
    const host = hostOf(value);
    if (host) hosts.add(host);
  }
  return hosts;
}

function isTraceEnabled(env = process.env) {
  return !['false', '0', 'off'].includes(
    String(env.PW_TRACEPARENT ?? '')
      .trim()
      .toLowerCase()
  );
}

/** True only for an absolute URL on an allowed host. Relative URLs are not matched. */
function isTraceTarget(url, hosts) {
  try {
    const parsed = new URL(String(url));
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    return hosts.has(parsed.host.toLowerCase());
  } catch {
    return false;
  }
}

function setCurrentAttempt(attempt) {
  try {
    globalThis[CURRENT_ATTEMPT_KEY] = attempt;
  } catch {
    // fail-open
  }
}

function getCurrentAttempt() {
  return globalThis[CURRENT_ATTEMPT_KEY];
}

function clearCurrentAttempt(attempt) {
  if (!attempt || globalThis[CURRENT_ATTEMPT_KEY] === attempt) globalThis[CURRENT_ATTEMPT_KEY] = undefined;
}

/**
 * `{ traceparent }` for the current attempt when `url` (a base URL or request URL) is on an allowed host, otherwise `{}`.
 */
function traceHeadersFor(url, env = process.env, attempt = getCurrentAttempt()) {
  try {
    if (!attempt?.traceparent || !isTraceEnabled(env)) return {};
    return isTraceTarget(url, resolveTraceHosts(env)) ? { traceparent: attempt.traceparent } : {};
  } catch {
    return {};
  }
}

/** Per-run salt shared with workers through the environment (the reporter sets it); falls back to a per-process salt. */
function runSalt(env = process.env) {
  return env[RUN_SALT_ENV] || PROCESS_SALT;
}

/** Salted hash that is stable inside one run only; the identity itself is never recorded. */
function hashIdentity(identity, env = process.env) {
  if (!identity) return undefined;
  return crypto
    .createHash('sha256')
    .update(`${runSalt(env)}\u0000${String(identity)}`)
    .digest('hex')
    .slice(0, 16);
}

module.exports = {
  RUN_SALT_ENV,
  buildTraceparent,
  clearCurrentAttempt,
  computeTraceId,
  getCurrentAttempt,
  hashIdentity,
  hostOf,
  isTraceEnabled,
  isTraceTarget,
  newSpanId,
  resolveBuildId,
  resolveTraceHosts,
  runSalt,
  setCurrentAttempt,
  traceHeadersFor,
};
