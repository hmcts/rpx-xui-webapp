import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import { expect, test } from '@playwright/test';

const require = createRequire(import.meta.url);
const { BoundedNdjsonWriter, buildLedgerLine, computeTestKey, errorCodeOf, phaseOf, resolveLedgerPath } =
  require('../../common/analytics/testLedger.cjs') as Record<string, unknown>;
type AnyFn = (...args: unknown[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const buildLine = buildLedgerLine as unknown as AnyFn;
const phaseFn = phaseOf as unknown as AnyFn;
const codeFn = errorCodeOf as unknown as AnyFn;
const TestLedgerReporter = require('../../common/reporters/test-ledger.reporter.cjs') as new (options?: object) => {
  onBegin(config: object): void;
  onTestEnd(test: object, result: object): void;
  onEnd(): void;
};

const fakeTest = (overrides: Record<string, unknown> = {}) => ({
  title: 'works',
  titlePath: () => ['', 'chromium', 'spec.ts', 'suite', 'works'],
  location: { file: '/repo/playwright_tests_new/api/spec.ts' },
  parent: { project: () => ({ name: 'node-api' }) },
  annotations: [],
  outcome: () => 'expected',
  ...overrides,
});
const fakeResult = (overrides: Record<string, unknown> = {}) => ({
  status: 'passed',
  retry: 0,
  workerIndex: 2,
  duration: 12.6,
  ...overrides,
});

test.describe('test ledger', () => {
  test('test_key is stable and depends on repository, project, file and title', () => {
    const base = { repository: 'r', project: 'p', file: 'a/b.ts', titlePath: ['s', 't'] };
    const key = (computeTestKey as unknown as AnyFn)(base);
    expect(key).toMatch(/^[0-9a-f]{16}$/);
    expect((computeTestKey as unknown as AnyFn)({ ...base })).toBe(key);
    for (const change of [{ repository: 'x' }, { project: 'x' }, { file: 'x.ts' }, { titlePath: ['s', 'u'] }]) {
      expect((computeTestKey as unknown as AnyFn)({ ...base, ...change })).not.toBe(key);
    }
  });

  test('line carries the required fields for a pass, including phase', () => {
    const line = buildLine(fakeTest(), fakeResult(), { rootDir: '/repo' });
    expect(line).toMatchObject({
      v: 1,
      retry: 0,
      worker: 2,
      project: 'node-api',
      status: 'passed',
      duration_ms: 13,
      phase: 'test',
    });
    expect(line.test_key).toMatch(/^[0-9a-f]{16}$/);
    expect(line.file).toBe(path.join('playwright_tests_new', 'api', 'spec.ts'));
  });

  test('records the last phase, a stable error code, and drops conflicting phases', () => {
    const failed = buildLine(
      fakeTest({ annotations: [{ type: 'phase', description: 'setup' }] }),
      fakeResult({ status: 'failed', retry: 1, error: { message: 'Error: [CCD_IDENTITY_PREFLIGHT_DENIED] denied' } }),
      { rootDir: '/repo' }
    );
    expect(failed).toMatchObject({ phase: 'setup', error_code: 'CCD_IDENTITY_PREFLIGHT_DENIED', retry: 1 });
    expect(
      phaseFn([
        { type: 'phase', description: 'auth' },
        { type: 'phase', description: 'setup' },
      ])
    ).toBeUndefined();
    expect(codeFn({ error: { message: 'API_STATUS_UNEXPECTED actual=502 x' } })).toBe('API_STATUS_UNEXPECTED');
    expect(codeFn({ error: { message: 'plain failure' } })).toBeUndefined();
  });

  test('resolves the ledger beside playwright.json', () => {
    const resolve = resolveLedgerPath as unknown as AnyFn;
    expect(resolve({ PLAYWRIGHT_JSON_OUTPUT: 'out/ci-evidence/playwright.json' }, {})).toBe(
      path.join('out/ci-evidence', 'test-ledger.ndjson')
    );
    expect(resolve({}, { outputFolder: 'f' })).toBe(path.join('f', 'ci-evidence', 'test-ledger.ndjson'));
  });

  test('writer bounds the file and marks truncation', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-'));
    const file = path.join(dir, 'l.ndjson');
    const writer = new (
      BoundedNdjsonWriter as unknown as new (f: string, m: number) => { write(r: object): boolean; close(): void }
    )(file, 120);
    for (let index = 0; index < 20; index += 1) writer.write({ v: 1, index, pad: 'éxxxxxxxxx' });
    writer.close();
    const lines = fs
      .readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines.at(-1)).toMatchObject({ truncated: true });
    expect(fs.statSync(file).size).toBeLessThanOrEqual(120);
  });

  test('writer measures UTF-8 bytes and keeps its truncation marker inside the cap', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-utf8-'));
    const file = path.join(dir, 'l.ndjson');
    const cap = 128;
    const writer = new (
      BoundedNdjsonWriter as unknown as new (f: string, m: number) => { write(r: object): boolean; close(): void }
    )(file, cap);
    for (let index = 0; index < 20; index += 1) {
      writer.write({ v: 1, index, pad: 'éééééééééé' });
    }
    writer.close();
    const content = fs.readFileSync(file, 'utf8');
    expect(Buffer.byteLength(content, 'utf8')).toBeLessThanOrEqual(cap);
    expect(
      content
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line))
        .at(-1)
    ).toMatchObject({ truncated: true });
  });

  test('reporter writes one line per attempt and never throws on bad input', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-'));
    const reporter = new TestLedgerReporter({ outputFolder: dir });
    const saved = process.env.PLAYWRIGHT_JSON_OUTPUT;
    delete process.env.PLAYWRIGHT_JSON_OUTPUT;
    try {
      reporter.onBegin({ rootDir: '/repo' });
      reporter.onTestEnd(fakeTest(), fakeResult());
      reporter.onTestEnd(fakeTest(), fakeResult({ status: 'failed', retry: 1 }));
      expect(() => reporter.onTestEnd(null as never, null as never)).not.toThrow();
      reporter.onEnd();
    } finally {
      if (saved !== undefined) process.env.PLAYWRIGHT_JSON_OUTPUT = saved;
    }
    const lines = fs
      .readFileSync(path.join(dir, 'ci-evidence', 'test-ledger.ndjson'), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1])).toMatchObject({ status: 'failed', retry: 1 });
  });
});
