import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { expect, test } from '@playwright/test';

import { AttemptTelemetry, collectTestTelemetry, recordEnvProbe } from '../../common/analytics/attemptTelemetry';

const require = createRequire(import.meta.url);
type AnyFn = (...args: unknown[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const events = require('../../common/analytics/events.cjs') as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const trace = require('../../common/analytics/trace.cjs') as Record<string, AnyFn>;
const EventsReporter = require('../../common/reporters/events.reporter.cjs') as new (options?: object) => {
  onBegin(config: object, suite?: object): void;
  onTestEnd(test: object, result: object): void;
  onEnd(result?: object): void;
};

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'events-'));
const readLines = (file: string) =>
  fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
const attempt = (retry = 0) => new AttemptTelemetry({ testId: 'tid', testKey: 'key', retry, build: 'job#1' });
const fakeTest = (overrides: Record<string, unknown> = {}) => ({
  id: 'tid',
  title: 'works',
  retries: 1,
  titlePath: () => ['', 'node-api', 'spec.ts', 'suite', 'works'],
  location: { file: '/repo/playwright_tests_new/api/spec.ts' },
  parent: { project: () => ({ name: 'node-api' }) },
  annotations: [],
  outcome: () => 'expected',
  ...overrides,
});
const fakeResult = (overrides: Record<string, unknown> = {}) => ({
  status: 'passed',
  retry: 0,
  workerIndex: 1,
  duration: 20,
  ...overrides,
});

test.describe('analytics event stream', () => {
  test('redaction masks tokens, e-mail addresses, identifiers and long values', () => {
    const redacted = events.redactMessage(
      'Failed for jane.doe@example.com with Authorization: Bearer abcdefghijklmnop case 1234567890123456 ' +
        'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk ' +
        'id 123e4567-e89b-12d3-a456-426614174000 url https://x.example/api/cases/1234567890123456?token=abc'
    );
    for (const secret of ['jane.doe', 'abcdefghijklmnop', '1234567890123456', 'eyJhbGci', '123e4567', 'token=abc']) {
      expect(redacted).not.toContain(secret);
    }
    expect(events.redactMessage('x'.repeat(500)).length).toBeLessThanOrEqual(200);
    expect(events.redactMessage('line one\n\n  line two')).toBe('line one line two');
  });

  test('route templates drop host, query, fragment and identifiers', () => {
    expect(events.routeTemplate('https://h.example/api/cases/1234567890123456/events?token=abc#x')).toBe('/api/cases/:id/events');
    expect(events.routeTemplate('/api/user/jane%40example.com/roles')).toBe('/api/user/:id/roles');
    expect(events.routeTemplate('https://h.example/data/123e4567-e89b-12d3-a456-426614174000')).toBe('/data/:id');
  });

  test('detail events keep an allow-list of fields only (no bodies, headers or tokens)', () => {
    const http = events.sanitizeDetailEvent({
      event: 'http.call',
      service: 'am-role-assignment-service',
      method: 'post',
      url: 'https://h.example/am/role-assignments/1234567890123?x=1',
      status: 504,
      duration_ms: 29980.4,
      origin: 'browser',
      body: '{"secret":1}',
      headers: { authorization: 'Bearer x' },
    });
    expect(http).toEqual({
      event: 'http.call',
      service: 'am-role-assignment-service',
      method: 'POST',
      path: '/am/role-assignments/:id',
      status: 504,
      duration_ms: 29980,
      origin: 'browser',
    });
    expect(events.sanitizeDetailEvent({ event: 'http.call', method: 'TRACE', url: '/x' })).toBeUndefined();
    expect(events.sanitizeDetailEvent({ event: 'unknown.event' })).toBeUndefined();
    expect(events.sanitizeDetailEvent(null)).toBeUndefined();
    const signal = events.sanitizeDetailEvent({
      event: 'browser.signal',
      kind: 'pageerror',
      count: 7,
      messages: ['a@b.example', 'two', 'three', 'four'],
      route: 'https://h.example/cases/1234567890123456?x=1',
    });
    expect(signal.messages).toHaveLength(3);
    expect(JSON.stringify(signal)).not.toContain('a@b.example');
    expect(signal).toMatchObject({ count: 7, route: '/cases/:id' });
    expect(events.sanitizeDetailEvent({ event: 'browser.signal', kind: 'nonsense' })).toBeUndefined();
  });

  test('browser signals aggregate per kind: count and the first three redacted messages', () => {
    const current = attempt();
    for (let index = 0; index < 6; index += 1)
      current.recordBrowserSignal('console_error', `boom ${index} user@example.com`, '/cases/1234567');
    current.recordBrowserSignal('pageerror', 'TypeError: x');
    const shard = current.toShard() as { events: Array<Record<string, any>> }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const consoleSignal = shard.events.find((event) => event.kind === 'console_error');
    expect(consoleSignal).toMatchObject({ event: 'browser.signal', count: 6, route: '/cases/:id' });
    expect(consoleSignal?.messages).toHaveLength(3);
    expect(JSON.stringify(shard)).not.toContain('user@example.com');
    expect(shard.events.find((event) => event.kind === 'pageerror')).toMatchObject({ count: 1 });
  });

  test('per-attempt detail is capped by event type', () => {
    const current = attempt();
    for (let index = 0; index < 60; index += 1) {
      current.recordHttpCall({ url: `/api/route${index}`, method: 'GET', status: 500 });
      current.recordIdentityUse({ pool: 'p', role: 'r', identity: `user${index}` });
    }
    const shard = current.toShard() as { events: Array<{ event: string }> };
    expect(shard.events.filter((event) => event.event === 'http.call')).toHaveLength(events.ATTEMPT_CAPS['http.call']);
    expect(shard.events.filter((event) => event.event === 'identity.use')).toHaveLength(events.ATTEMPT_CAPS['identity.use']);
  });

  test('identity is a per-run salted hash, never the identifier', () => {
    const a = trace.hashIdentity('SOLICITOR_1', { PW_EVENTS_RUN_SALT: 'salt-a' });
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(trace.hashIdentity('SOLICITOR_1', { PW_EVENTS_RUN_SALT: 'salt-a' })).toBe(a);
    expect(trace.hashIdentity('SOLICITOR_1', { PW_EVENTS_RUN_SALT: 'salt-b' })).not.toBe(a);
    const current = attempt();
    current.recordIdentityUse({ pool: 'solicitor', role: 'caseworker', identity: 'jane.doe@example.com', waitMs: 1200.6 });
    const shard = JSON.stringify(current.toShard());
    expect(shard).not.toContain('jane.doe');
    expect(JSON.parse(shard).events[0]).toMatchObject({
      event: 'identity.use',
      pool: 'solicitor',
      role: 'caseworker',
      wait_ms: 1201,
    });
  });

  test('phase timings accumulate per phase', () => {
    const current = attempt();
    const start = Date.now();
    current.notePhase('auth', start + 100);
    current.notePhase('setup', start + 400);
    current.notePhase('test', start + 1000);
    current.notePhase('runner', start + 1100);
    current.notePhase(undefined, start + 1200);
    current.notePhase('teardown', start + 1500);
    current.closeClock(start + 1700);
    const { timings } = current.toShard() as { timings: Record<string, number> };
    expect(timings.auth).toBe(300);
    expect(timings.test).toBeGreaterThanOrEqual(500);
    expect(timings.teardown).toBe(200);
    expect(timings.setup).toBeGreaterThanOrEqual(0);
  });

  test('writer stamps common fields, caps size with a truncation marker and still writes run.end', () => {
    const file = path.join(tmp(), 'events.ndjson');
    const writer = new events.EventsWriter(file, { build: 'b#1', suite: 'api', maxBytes: events.RESERVED_TAIL_BYTES + 400 });
    expect(writer.write('run.start', { commit: 'abc1234' }, { essential: true })).toBe(true);
    for (let index = 0; index < 30; index += 1) writer.write('test.attempt', { index, pad: 'x'.repeat(40) });
    expect(writer.write('run.end', { status: 'passed' }, { essential: true })).toBe(true);
    writer.close();
    const lines = readLines(file);
    expect(lines[0]).toMatchObject({ v: 1, event: 'run.start', build: 'b#1', suite: 'api', seq: 1 });
    expect(lines[0].ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(lines.map((line) => line.seq)).toEqual([...lines.map((line) => line.seq)].sort((a, b) => a - b));
    expect(lines.some((line) => line.event === 'run.end')).toBe(true);
    expect(lines.at(-1)).toMatchObject({ event: 'truncated' });
    expect(lines.at(-1).dropped).toBeGreaterThan(0);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(events.RESERVED_TAIL_BYTES + 400 + events.RESERVED_TAIL_BYTES);
  });

  test('writer fails open when the output path is unusable', () => {
    const blocker = path.join(tmp(), 'file');
    fs.writeFileSync(blocker, 'x');
    const writer = new events.EventsWriter(path.join(blocker, 'nested', 'events.ndjson'), {});
    expect(() => writer.write('run.start', {})).not.toThrow();
    expect(writer.write('run.start', {})).toBe(false);
    expect(() => writer.close()).not.toThrow();
  });

  test('a failed attempt yields test.attempt, trace-linked detail and a retry decision', () => {
    const current = attempt();
    current.recordHttpCall({
      url: 'https://h.example/am/roles?x=1',
      method: 'GET',
      status: 504,
      durationMs: 3000,
      service: 'am-role-assignment-service',
    });
    const shard = current.toShard();
    const built = events.buildAttemptEvents(
      fakeTest({ annotations: [{ type: 'phase', description: 'setup' }] }),
      fakeResult({ status: 'failed', error: { message: 'Error: [CCD_SETUP:preflight:502] bad gateway' } }),
      shard,
      { rootDir: '/repo', build: 'job#1' }
    ) as Array<[string, Record<string, any>]>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const [first, ...rest] = built;
    expect(first[0]).toBe('test.attempt');
    expect(first[1]).toMatchObject({
      trace_id: current.traceId,
      attempt_id: current.attemptId,
      status: 'failed',
      retry: 0,
      worker: 1,
      project: 'node-api',
      error_code: 'CCD_SETUP',
      phase_at_failure: 'setup',
    });
    expect(first[1].timings).toEqual({ auth: 0, setup: expect.any(Number), test: 0, teardown: 0 });
    const call = rest.find(([name]) => name === 'http.call');
    expect(call?.[1]).toMatchObject({
      trace_id: current.traceId,
      service: 'am-role-assignment-service',
      status: 504,
      path: '/am/roles',
    });
    expect(rest.find(([name]) => name === 'retry.decision')?.[1]).toMatchObject({
      will_retry: true,
      reason: 'CCD_SETUP',
      attempt: 0,
    });
  });

  test('a pass has no retry decision, and an attempt without a shard still gets a stable trace id', () => {
    const built = events.buildAttemptEvents(fakeTest(), fakeResult(), undefined, { rootDir: '/repo', build: 'job#1' }) as Array<
      [string, Record<string, any>] // eslint-disable-line @typescript-eslint/no-explicit-any
    >;
    expect(built).toHaveLength(1);
    expect(built[0][1].trace_id).toBe(trace.computeTraceId({ build: 'job#1', testKey: built[0][1].test_key, retry: 0 }));
    expect(built[0][1]).not.toHaveProperty('timings');
    const last = events.buildAttemptEvents(fakeTest(), fakeResult({ status: 'failed', retry: 1 }), undefined, {
      rootDir: '/repo',
    }) as Array<
      [string, Record<string, any>] // eslint-disable-line @typescript-eslint/no-explicit-any
    >;
    expect(last.find(([name]) => name === 'retry.decision')?.[1].will_retry).toBe(false);
  });

  test('reporter merges worker shards into one file, publishes shard dir and salt, and never throws', () => {
    const dir = tmp();
    const savedEnv = { ...process.env };
    delete process.env.PLAYWRIGHT_JSON_OUTPUT;
    delete process.env.PW_TEST_EVENTS;
    process.env.BUILD_NUMBER = '42';
    process.env.JOB_NAME = 'job';
    const current = new AttemptTelemetry({ testId: 'tid', testKey: 'k', retry: 0, build: 'job#42' });
    try {
      const reporter = new EventsReporter({ outputFolder: dir, suite: 'api' });
      reporter.onBegin({ rootDir: '/repo', workers: 2, projects: [{ name: 'node-api' }] }, { allTests: () => [1, 2] });
      const shardDir = process.env.PW_EVENTS_SHARD_DIR as string;
      expect(shardDir).toBeTruthy();
      expect(process.env.PW_EVENTS_RUN_SALT).toMatch(/^[0-9a-f]{32}$/);
      current.recordHttpCall({ url: '/api/x', method: 'GET', status: 500, service: 'xui-webapp' });
      events.writeShard(shardDir, current.toShard());
      recordEnvProbe({ name: 'preview', status: 302, latencyMs: 120, attempts: 2, readyAfterS: 11 });
      reporter.onTestEnd(fakeTest(), fakeResult({ status: 'failed' }));
      reporter.onTestEnd(fakeTest(), fakeResult({ retry: 1 }));
      expect(() => reporter.onTestEnd(null as never, null as never)).not.toThrow();
      reporter.onEnd({ status: 'failed' });
      expect(fs.existsSync(shardDir)).toBe(false);
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
      Object.assign(process.env, savedEnv);
    }
    const lines = readLines(path.join(dir, 'ci-evidence', 'events.ndjson'));
    const names = lines.map((line) => line.event);
    expect(names[0]).toBe('run.start');
    expect(names.at(-1)).toBe('run.end');
    expect(names.filter((name) => name === 'test.attempt')).toHaveLength(2);
    expect(names).toEqual(expect.arrayContaining(['env.probe', 'http.call', 'retry.decision']));
    expect(lines.every((line) => line.v === 1 && line.build === 'job#42' && line.suite === 'api')).toBe(true);
    expect(lines.map((line) => line.seq)).toEqual(lines.map((_, index) => index + 1));
    const recordedCall = lines.find((line) => line.event === 'http.call' && line.path === '/api/x');
    expect(recordedCall?.trace_id).toBe(current.traceId);
    expect(lines.find((line) => line.event === 'env.probe')).toMatchObject({
      name: 'preview',
      status: 302,
      attempts: 2,
      ready_after_s: 11,
    });
    expect(lines.at(-1)).toMatchObject({ attempts: 2, failed_attempts: 1, status: 'failed' });
  });

  test('reporter writes nothing when disabled', () => {
    const dir = tmp();
    const saved = process.env.PW_TEST_EVENTS;
    process.env.PW_TEST_EVENTS = 'false';
    try {
      const reporter = new EventsReporter({ outputFolder: dir });
      reporter.onBegin({ rootDir: '/repo' });
      reporter.onTestEnd(fakeTest(), fakeResult());
      reporter.onEnd({ status: 'passed' });
    } finally {
      if (saved === undefined) delete process.env.PW_TEST_EVENTS;
      else process.env.PW_TEST_EVENTS = saved;
    }
    expect(fs.existsSync(path.join(dir, 'ci-evidence', 'events.ndjson'))).toBe(false);
  });
});

test.describe('failed-attempt test telemetry (PW_TEST_TELEMETRY)', () => {
  const env = (extra: Record<string, string> = {}) =>
    ({ TEST_URL: 'https://xui-webapp-pr-1.preview.platform.hmcts.net', ...extra }) as NodeJS.ProcessEnv;
  const okResponse = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body });
  const shardOf = (current: AttemptTelemetry) => (current.toShard() as { events: Array<Record<string, any>> }).events; // eslint-disable-line @typescript-eslint/no-explicit-any

  test('is off by default: nothing is fetched or drained', async () => {
    let calls = 0;
    const page = {
      isClosed: () => false,
      evaluate: async () => {
        calls += 1;
        return [];
      },
    };
    const current = attempt();
    await collectTestTelemetry(current, {
      env: env(),
      page: page as never,
      fetchImpl: (async () => {
        calls += 1;
        return { ok: true, status: 200, json: async () => [] };
      }) as never,
    });
    expect(calls).toBe(0);
    expect(shardOf(current)).toEqual([]);
  });

  test('fetches the server slice for the trace and drains the client buffer when enabled', async () => {
    let requested = '';
    let headers: Record<string, string> | undefined;
    const fetchImpl = async (url: string, init?: { headers?: Record<string, string> }) => {
      requested = url;
      headers = init?.headers;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          events: [
            {
              event: 'http.outbound',
              service: 'ccd',
              status: 504,
              duration_ms: 29980,
              route: '/api/x/1234567890',
              body: 'dropped',
            },
          ],
        }),
      };
    };
    const page = {
      isClosed: () => false,
      evaluate: async () => [
        { name: 'error.banner', code: 'E_BANNER', route: '/cases/1234567890123456' },
        { name: 'error.banner', code: 'E_BANNER' },
      ],
    };
    const current = attempt();
    await collectTestTelemetry(current, {
      env: env({ PW_TEST_TELEMETRY: 'true', PW_TEST_TELEMETRY_TOKEN: 'svc' }),
      page: page as never,
      fetchImpl: fetchImpl as never,
    });
    expect(requested).toBe(`https://xui-webapp-pr-1.preview.platform.hmcts.net/api/_test/log-slice?trace_id=${current.traceId}`);
    expect(headers?.['x-test-telemetry-secret']).toBe('svc');
    expect(headers?.authorization).toBeUndefined();
    const detail = shardOf(current);
    const slice = detail.find((event) => event.event === 'server.slice');
    expect(slice).toMatchObject({ count: 1 });
    expect(slice?.entries[0]).toEqual({
      event: 'http.outbound',
      service: 'ccd',
      status: 504,
      duration_ms: 29980,
      route: '/api/x/:id',
    });
    expect(detail.find((event) => event.kind === 'client_event')).toMatchObject({
      name: 'error.banner',
      count: 2,
      messages: ['E_BANNER', 'E_BANNER'],
      route: '/cases/:id',
    });
  });

  test('fails open when the endpoint or buffer is absent, errors, or answers with something else', async () => {
    const on = env({ PW_TEST_TELEMETRY: 'true' });
    const cases: Array<() => Promise<unknown>> = [
      async () => ({ ok: false, status: 404, json: async () => ({}) }),
      async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error('not json');
        },
      }),
      async () => ({ ok: true, status: 200, json: async () => 'text' }),
      async () => {
        throw new Error('ECONNREFUSED');
      },
    ];
    for (const fetchImpl of cases) {
      const current = attempt();
      const page = { isClosed: () => false, evaluate: async () => null };
      await expect(
        collectTestTelemetry(current, { env: on, page: page as never, fetchImpl: fetchImpl as never })
      ).resolves.toBeUndefined();
      expect(shardOf(current)).toEqual([]);
    }
    const throwingPage = {
      isClosed: () => false,
      evaluate: async () => {
        throw new Error('Target closed');
      },
    };
    const closedPage = {
      isClosed: () => true,
      evaluate: async () => {
        throw new Error('should not run');
      },
    };
    for (const page of [throwingPage, closedPage]) {
      const current = attempt();
      await expect(
        collectTestTelemetry(current, { env: on, page: page as never, fetchImpl: okResponse([]) as never })
      ).resolves.toBeUndefined();
      expect(shardOf(current)).toEqual([]);
    }
  });

  test('never calls a host other than the target, and does nothing without TEST_URL', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => [{ event: 'x' }] };
    };
    const current = attempt();
    await collectTestTelemetry(current, {
      env: { PW_TEST_TELEMETRY: 'true' } as NodeJS.ProcessEnv,
      fetchImpl: fetchImpl as never,
    });
    expect(calls).toBe(0);
    expect(shardOf(current)).toEqual([]);
  });

  test('collects once per attempt', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return { ok: true, status: 200, json: async () => [{ event: 'http.outbound' }] };
    };
    const current = attempt();
    const on = env({ PW_TEST_TELEMETRY: 'true' });
    await collectTestTelemetry(current, { env: on, fetchImpl: fetchImpl as never });
    await collectTestTelemetry(current, { env: on, fetchImpl: fetchImpl as never });
    expect(calls).toBe(1);
  });
});
