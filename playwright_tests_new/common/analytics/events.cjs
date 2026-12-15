/* global module, process, require, URL */
/* eslint-disable @typescript-eslint/no-require-imports */
// Run event stream (analytics proposal P1/P2): helpers for ci-evidence/events.ndjson. Workers write one small JSON
// "shard" per attempt (detail events only); the reporter merges shards into the single bounded NDJSON file so `seq`
// stays monotonic and there is exactly one writer. Everything here is fail-open and allow-list based: no request or
// response bodies, tokens, case ids, user names or e-mail addresses are ever recorded.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { redactText } = require('../reporters/failure-context.cjs');
const { buildLedgerLine, errorCodeOf, phaseOf } = require('./testLedger.cjs');
const { computeTraceId } = require('./trace.cjs');
const crypto = require('node:crypto');

const EVENTS_VERSION = 1;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const RESERVED_TAIL_BYTES = 4 * 1024;
const SHARD_DIR_ENV = 'PW_EVENTS_SHARD_DIR';
const MAX_MESSAGE_LENGTH = 200;
const MAX_MESSAGES = 3;
/** Per-attempt detail caps, applied by the collector and again by the reporter. */
const ATTEMPT_CAPS = Object.freeze({ 'http.call': 20, 'browser.signal': 8, 'identity.use': 4, 'server.slice': 1 });
const SERVER_SLICE_MAX_ENTRIES = 50;
const SIGNAL_KINDS = new Set(['pageerror', 'console_error', 'request_failed', 'dialog', 'client_event']);
const RUN_EVENTS_KEY = '__xuiAnalyticsRunEvents';
const MAX_RUN_EVENTS = 50;
const ORIGINS = new Set(['browser', 'api_fixture', 'global_setup']);
const PHASES = ['auth', 'setup', 'test', 'teardown'];
const ANSI = new RegExp(String.fromCodePoint(27) + '\\[[0-?]*[ -/]*[@-~]', 'g');
const JWT = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}\b/g;
const BEARER = /\b(?:Bearer|Basic)\s+[\w.~+/=-]{8,}/gi;
const LONG_HEX = /\b[0-9a-f]{24,}\b/gi;
const ID_SEGMENT = /^(?:\d{4,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

/** One line, at most 200 characters, with tokens, e-mail addresses, uuids, case references and long numbers masked. */
function redactMessage(value) {
  try {
    let text = String(value ?? '')
      .replace(ANSI, '')
      .replace(BEARER, '[redacted]')
      .replace(JWT, '[redacted]')
      .replace(LONG_HEX, ':id');
    text = redactText(text).replace(/\s+/g, ' ').trim();
    return text.length > MAX_MESSAGE_LENGTH ? `${text.slice(0, MAX_MESSAGE_LENGTH - 3)}...` : text;
  } catch {
    return '[unredactable]';
  }
}

/** Route template: path only, identifier-like segments become `:id`. No host, query, fragment or credentials. */
function routeTemplate(url) {
  try {
    const pathname = new URL(String(url), 'http://placeholder.invalid').pathname;
    const templated = pathname
      .split('/')
      .map((segment) => (ID_SEGMENT.test(segment) || segment.includes('@') || segment.includes('%40') ? ':id' : segment))
      .join('/');
    return templated.startsWith('/') && templated.length <= 240 ? templated : undefined;
  } catch {
    return undefined;
  }
}

function boundedNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
}

function emptyTimings() {
  return { auth: 0, setup: 0, test: 0, teardown: 0 };
}

/** Allow-list normalisation of one detail event; returns undefined when it is not a valid, safe event. */
function sanitizeDetailEvent(input) {
  try {
    if (!input || typeof input !== 'object') return undefined;
    switch (input.event) {
      case 'http.call': {
        const route = routeTemplate(input.path ?? input.url);
        const method = String(input.method ?? '').toUpperCase();
        if (!route || !/^(?:DELETE|GET|HEAD|OPTIONS|PATCH|POST|PUT)$/.test(method)) return undefined;
        const service = String(input.service ?? '').toLowerCase();
        return {
          event: 'http.call',
          service: /^[a-z0-9][a-z0-9.-]{0,120}$/.test(service) ? service : 'xui-webapp',
          method,
          path: route,
          status: boundedNumber(input.status),
          duration_ms: boundedNumber(input.duration_ms),
          origin: ORIGINS.has(input.origin) ? input.origin : 'api_fixture',
        };
      }
      case 'browser.signal': {
        if (!SIGNAL_KINDS.has(input.kind)) return undefined;
        const messages = (Array.isArray(input.messages) ? input.messages : [])
          .slice(0, MAX_MESSAGES)
          .map(redactMessage)
          .filter(Boolean);
        const route = input.route ? routeTemplate(input.route) : undefined;
        const name = typeof input.name === 'string' && /^[\w.:-]{1,64}$/.test(input.name) ? input.name : undefined;
        return {
          event: 'browser.signal',
          kind: input.kind,
          count: Math.max(1, boundedNumber(input.count)),
          messages,
          ...(name ? { name } : {}),
          ...(route ? { route } : {}),
        };
      }
      case 'identity.use': {
        const pool = String(input.pool ?? '')
          .replace(/[^\w.-]/g, '')
          .slice(0, 64);
        const role = String(input.role ?? '')
          .replace(/[^\w.-]/g, '')
          .slice(0, 64);
        if (!pool && !role) return undefined;
        return {
          event: 'identity.use',
          pool,
          role,
          ...(input.identity_hash ? { identity_hash: String(input.identity_hash).slice(0, 32) } : {}),
          wait_ms: boundedNumber(input.wait_ms),
        };
      }
      case 'env.probe': {
        const name = String(input.name ?? '').toLowerCase();
        if (!/^[a-z0-9][a-z0-9_-]{0,40}$/.test(name)) return undefined;
        return {
          event: 'env.probe',
          name,
          status: boundedNumber(input.status),
          latency_ms: boundedNumber(input.latency_ms),
          attempts: Math.max(1, boundedNumber(input.attempts)),
          ...(input.ready_after_s === undefined ? {} : { ready_after_s: boundedNumber(input.ready_after_s) }),
        };
      }
      case 'server.slice': {
        const entries = (Array.isArray(input.entries) ? input.entries : [])
          .slice(0, SERVER_SLICE_MAX_ENTRIES)
          .map(sanitizeSliceEntry)
          .filter(Boolean);
        return { event: 'server.slice', count: entries.length, entries };
      }
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/** Server slice entries are already redacted by the application; this keeps only an allow-list of scalar fields. */
function sanitizeSliceEntry(entry) {
  if (!entry || typeof entry !== 'object') return undefined;
  const out = {};
  for (const key of ['event', 'level', 'service', 'method', 'error_code', 'role', 'jurisdiction']) {
    if (typeof entry[key] === 'string') out[key] = redactMessage(entry[key]).slice(0, 80);
  }
  for (const key of ['status', 'duration_ms', 'retries']) {
    if (typeof entry[key] === 'number') out[key] = boundedNumber(entry[key]);
  }
  if (typeof entry.ts === 'string') out.ts = entry.ts.slice(0, 40);
  const route = entry.route ? routeTemplate(entry.route) : undefined;
  if (route) out.route = route;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Applies per-event-type caps; returns the kept events. */
function capDetailEvents(events, caps = ATTEMPT_CAPS) {
  const counts = {};
  const kept = [];
  for (const event of events) {
    const limit = caps[event.event];
    if (limit === undefined) continue;
    counts[event.event] = (counts[event.event] ?? 0) + 1;
    if (counts[event.event] <= limit) kept.push(event);
  }
  return kept;
}

/**
 * Events that happen outside any test (global set-up probes, session capture): queued on `globalThis` in the process
 * that produced them and drained by the reporter, which runs in the runner process alongside global set-up.
 */
function queueRunEvent(event) {
  try {
    const holder = globalThis;
    const queue = (holder[RUN_EVENTS_KEY] ??= []);
    if (queue.length < MAX_RUN_EVENTS) queue.push(event);
  } catch {
    // fail-open
  }
}

function drainRunEvents() {
  try {
    const queue = globalThis[RUN_EVENTS_KEY];
    return Array.isArray(queue) ? queue.splice(0, queue.length) : [];
  } catch {
    return [];
  }
}

const TRACE_HEX = /^[0-9a-f]{32}$/;
const FAILED_STATUSES = new Set(['failed', 'timedOut', 'interrupted']);

/**
 * `test.attempt` plus its detail and `retry.decision` events for one finished attempt, as `[event, fields]` pairs
 * (the writer adds the common fields). `shard` is the worker's record for the attempt; without it (a worker that died,
 * or a suite without the shared fixtures) the attempt is still recorded with a computed trace id and no timings.
 */
function buildAttemptEvents(test, result, shard, { repository, rootDir, build = 'local' } = {}) {
  const ledger = buildLedgerLine(test, result, { repository, rootDir });
  const failed = FAILED_STATUSES.has(result.status);
  const traceId = TRACE_HEX.test(shard?.trace_id ?? '')
    ? shard.trace_id
    : computeTraceId({ build, testKey: ledger.test_key, retry: result.retry });
  const attemptId =
    typeof shard?.attempt_id === 'string' && /^[0-9a-f]{16}$/.test(shard.attempt_id)
      ? shard.attempt_id
      : crypto.createHash('sha256').update([build, test.id, result.retry].join('\u0000')).digest('hex').slice(0, 16);
  const detail = capDetailEvents((Array.isArray(shard?.events) ? shard.events : []).map(sanitizeDetailEvent).filter(Boolean));
  const timings =
    shard?.timings && typeof shard.timings === 'object'
      ? Object.fromEntries(PHASES.map((phase) => [phase, boundedNumber(shard.timings[phase])]))
      : undefined;
  const identity = detail.find((event) => event.event === 'identity.use' && event.identity_hash);
  const phaseAtFailure = failed ? phaseOf(test.annotations) : undefined;
  const code = failed ? errorCodeOf(result) : undefined;
  const out = [
    [
      'test.attempt',
      {
        test_key: ledger.test_key,
        attempt_id: attemptId,
        trace_id: traceId,
        retry: result.retry,
        worker: result.workerIndex,
        project: ledger.project,
        status: result.status,
        duration_ms: ledger.duration_ms,
        ...(timings ? { timings } : {}),
        ...(code ? { error_code: code } : {}),
        ...(phaseAtFailure ? { phase_at_failure: phaseAtFailure } : {}),
        ...(identity ? { identity_hash: identity.identity_hash } : {}),
      },
    ],
  ];
  for (const event of detail) {
    const { event: name, ...fields } = event;
    out.push([name, { trace_id: traceId, attempt_id: attemptId, ...fields }]);
  }
  if (failed) {
    out.push([
      'retry.decision',
      {
        trace_id: traceId,
        attempt_id: attemptId,
        attempt: result.retry,
        will_retry: result.retry < (Number(test.retries) || 0),
        reason: code || phaseAtFailure || result.status,
        delay_ms: 0,
      },
    ]);
  }
  return out;
}

function shardPath(directory, testId, retry) {
  const safe =
    String(testId ?? '')
      .replace(/[^\w.-]/g, '_')
      .slice(0, 80) || 'unknown';
  return path.join(directory, `${safe}-r${Number(retry) || 0}.json`);
}

function resolveShardDirectory(env = process.env) {
  return env[SHARD_DIR_ENV]?.trim() || undefined;
}

function createShardDirectory() {
  try {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'xui-events-'));
  } catch {
    return undefined;
  }
}

function writeShard(directory, shard) {
  try {
    if (!directory) return false;
    fs.writeFileSync(shardPath(directory, shard.test_id, shard.retry), JSON.stringify(shard));
    return true;
  } catch {
    return false;
  }
}

/** Reads and removes the shard of one attempt. Returns undefined when absent or unreadable. */
function takeShard(directory, testId, retry) {
  try {
    if (!directory) return undefined;
    const file = shardPath(directory, testId, retry);
    if (!fs.existsSync(file)) return undefined;
    const shard = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.rmSync(file, { force: true });
    return shard && typeof shard === 'object' ? shard : undefined;
  } catch {
    return undefined;
  }
}

function removeShardDirectory(directory) {
  try {
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  } catch {
    // fail-open
  }
}

/**
 * Bounded NDJSON writer that stamps the common fields (`v`, `ts`, `event`, `build`, `suite`, `seq`). Normal events stop
 * at `maxBytes - reserved`; `run.end` and the single `truncated` marker may use the reserved tail. Never throws.
 */
class EventsWriter {
  constructor(file, { build = 'local', suite = 'unknown', maxBytes = DEFAULT_MAX_BYTES, now = () => new Date() } = {}) {
    this.file = file;
    this.build = build;
    this.suite = suite;
    this.maxBytes = maxBytes;
    this.now = now;
    this.bytes = 0;
    this.seq = 0;
    this.dropped = 0;
    this.failed = false;
    this.markerWritten = false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
    } catch {
      this.failed = true;
    }
  }

  stamp(event, fields) {
    this.seq += 1;
    return {
      v: EVENTS_VERSION,
      ts: this.now().toISOString(),
      event,
      build: this.build,
      suite: this.suite,
      seq: this.seq,
      ...fields,
    };
  }

  append(record, limit) {
    const line = `${JSON.stringify(record)}\n`;
    if (this.bytes + line.length > limit) return false;
    fs.appendFileSync(this.file, line);
    this.bytes += line.length;
    return true;
  }

  write(event, fields = {}, { essential = false } = {}) {
    if (this.failed) return false;
    try {
      const limit = essential ? this.maxBytes : Math.max(0, this.maxBytes - RESERVED_TAIL_BYTES);
      const ok = this.append(this.stamp(event, fields), limit);
      if (!ok) this.dropped += 1;
      return ok;
    } catch {
      this.failed = true;
      return false;
    }
  }

  /** Writes the truncation marker (once) when anything was dropped. */
  close() {
    if (this.failed || this.dropped === 0 || this.markerWritten) return;
    this.markerWritten = true;
    try {
      this.append(
        this.stamp('truncated', { dropped: this.dropped, max_bytes: this.maxBytes }),
        this.maxBytes + RESERVED_TAIL_BYTES
      );
    } catch {
      // fail-open
    }
  }
}

function resolveEventsPath(env, options = {}) {
  if (options.outputFile) return options.outputFile;
  if (env.PW_TEST_EVENTS_OUTPUT?.trim()) return env.PW_TEST_EVENTS_OUTPUT.trim();
  const jsonOutput = env.PLAYWRIGHT_JSON_OUTPUT?.trim();
  if (jsonOutput) return path.join(path.dirname(jsonOutput), 'events.ndjson');
  return path.join(options.outputFolder ?? '.', 'ci-evidence', 'events.ndjson');
}

function isEventsEnabled(env = process.env) {
  return !['false', '0', 'off'].includes(
    String(env.PW_TEST_EVENTS ?? '')
      .trim()
      .toLowerCase()
  );
}

module.exports = {
  ATTEMPT_CAPS,
  DEFAULT_MAX_BYTES,
  EVENTS_VERSION,
  EventsWriter,
  PHASES,
  RESERVED_TAIL_BYTES,
  SHARD_DIR_ENV,
  boundedNumber,
  buildAttemptEvents,
  capDetailEvents,
  createShardDirectory,
  drainRunEvents,
  emptyTimings,
  isEventsEnabled,
  queueRunEvent,
  redactMessage,
  removeShardDirectory,
  resolveEventsPath,
  resolveShardDirectory,
  routeTemplate,
  sanitizeDetailEvent,
  shardPath,
  takeShard,
  writeShard,
};
