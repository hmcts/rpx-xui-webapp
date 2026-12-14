/* global module, process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
// Test ledger (analytics proposal P0): one compact NDJSON line per test attempt, passes and skips included, so the
// harness has a per-test denominator. Pure helpers live here; reporters/test-ledger.reporter.cjs wires them to Playwright.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Buffer } = require('node:buffer');

const LEDGER_VERSION = 1;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const TRUNCATION_MARKER = (dropped) => `${JSON.stringify({ v: LEDGER_VERSION, truncated: true, dropped })}\n`;
const byteLength = (value) => Buffer.byteLength(value, 'utf8');
const TRUNCATION_MARKER_RESERVE_BYTES = byteLength(TRUNCATION_MARKER(Number.MAX_SAFE_INTEGER));
const DEFAULT_REPOSITORY = 'rpx-xui-webapp';
const PHASES = new Set(['auth', 'setup', 'test', 'teardown', 'runner']);
const ERROR_CODE = /^(?:\w*Error:\s*){0,2}\[([A-Z][A-Z0-9]*_[A-Z0-9_]*)(?::[^\]]*)?\]/;
const BARE_ERROR_CODE = /^(?:\w*Error:\s*){0,2}([A-Z][A-Z0-9]*_[A-Z0-9_]+)(?=\s|$)/;
const ANSI = new RegExp(String.fromCodePoint(27) + '\\[[0-?]*[ -/]*[@-~]', 'g');

/** Stable across runs, machines and retries: repository, project, repo-relative file and full title path. */
function computeTestKey({ repository = DEFAULT_REPOSITORY, project = '', file = '', titlePath = [] }) {
  const material = [repository, project, String(file).split(path.sep).join('/'), ...titlePath].join('\u0000');
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 16);
}

/** The single `phase` annotation; `test` (the contract default) when absent, undefined when conflicting or unknown. */
function phaseOf(annotations) {
  const phases = new Set(
    (annotations || [])
      .filter((annotation) => annotation && annotation.type === 'phase')
      .map((annotation) => annotation.description)
  );
  if (phases.size === 0) return 'test';
  if (phases.size !== 1) return undefined;
  const [phase] = [...phases];
  return PHASES.has(phase) ? phase : undefined;
}

function errorCodeOf(result) {
  const message = String(result?.error?.message ?? '')
    .replace(ANSI, '')
    .trimStart();
  return message.match(ERROR_CODE)?.[1] ?? message.match(BARE_ERROR_CODE)?.[1];
}

function buildLedgerLine(test, result, { repository = DEFAULT_REPOSITORY, rootDir = process.cwd() } = {}) {
  const projectName = test.parent?.project?.()?.name ?? '';
  const file = path.relative(rootDir, test.location?.file ?? '') || String(test.location?.file ?? '');
  const titlePath = typeof test.titlePath === 'function' ? test.titlePath().filter(Boolean) : [test.title];
  const phase = phaseOf(test.annotations);
  const code = result.status === 'passed' || result.status === 'skipped' ? undefined : errorCodeOf(result);
  return {
    v: LEDGER_VERSION,
    test_key: computeTestKey({ repository, project: projectName, file, titlePath }),
    retry: result.retry,
    worker: result.workerIndex,
    project: projectName,
    status: result.status,
    duration_ms: Math.max(0, Math.round(result.duration ?? 0)),
    file,
    ...(typeof test.outcome === 'function' ? { outcome: test.outcome() } : {}),
    ...(code ? { error_code: code } : {}),
    ...(phase ? { phase } : {}),
  };
}

function resolveLedgerPath(env, options = {}) {
  if (options.outputFile) return options.outputFile;
  if (env.PW_TEST_LEDGER_OUTPUT?.trim()) return env.PW_TEST_LEDGER_OUTPUT.trim();
  const jsonOutput = env.PLAYWRIGHT_JSON_OUTPUT?.trim();
  if (jsonOutput) return path.join(path.dirname(jsonOutput), 'test-ledger.ndjson');
  return path.join(options.outputFolder ?? '.', 'ci-evidence', 'test-ledger.ndjson');
}

/** Appends lines up to a byte cap, then writes one `truncated` marker and stops. Never throws. */
class BoundedNdjsonWriter {
  constructor(file, maxBytes = DEFAULT_MAX_BYTES) {
    this.file = file;
    this.maxBytes = maxBytes;
    this.bytes = 0;
    this.dropped = 0;
    this.failed = false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '');
    } catch {
      this.failed = true;
    }
  }

  write(record) {
    if (this.failed) return false;
    try {
      const line = `${JSON.stringify(record)}\n`;
      const lineBytes = byteLength(line);
      if (this.bytes + lineBytes + TRUNCATION_MARKER_RESERVE_BYTES > this.maxBytes) {
        this.dropped += 1;
        return false;
      }
      fs.appendFileSync(this.file, line);
      this.bytes += lineBytes;
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  close() {
    if (this.failed || this.dropped === 0) return;
    try {
      const marker = TRUNCATION_MARKER(this.dropped);
      if (this.bytes + byteLength(marker) <= this.maxBytes) {
        fs.appendFileSync(this.file, marker);
        this.bytes += byteLength(marker);
      }
    } catch {
      // fail-open
    }
  }
}

module.exports = {
  BoundedNdjsonWriter,
  DEFAULT_MAX_BYTES,
  TRUNCATION_MARKER,
  LEDGER_VERSION,
  buildLedgerLine,
  computeTestKey,
  errorCodeOf,
  phaseOf,
  resolveLedgerPath,
};
