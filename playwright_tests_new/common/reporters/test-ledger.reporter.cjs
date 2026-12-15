/* global module, process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
// Writes ci-evidence/test-ledger.ndjson: one line per test attempt (passes included). Never fails a run.
// Options: { outputFolder?, outputFile?, repository?, maxBytes? }. Disable with PW_TEST_LEDGER=false.
const { BoundedNdjsonWriter, DEFAULT_MAX_BYTES, buildLedgerLine, resolveLedgerPath } = require('../analytics/testLedger.cjs');

class TestLedgerReporter {
  constructor(options = {}) {
    this.options = options;
    this.writer = undefined;
    this.rootDir = process.cwd();
    this.enabled = !['false', '0', 'off'].includes(String(process.env.PW_TEST_LEDGER ?? '').toLowerCase());
  }

  printsToStdio() {
    return false;
  }

  onBegin(config) {
    try {
      if (!this.enabled) return;
      this.rootDir = config?.rootDir ?? this.rootDir;
      const maxBytes = Number.parseInt(process.env.PW_TEST_LEDGER_MAX_BYTES ?? '', 10);
      this.writer = new BoundedNdjsonWriter(
        resolveLedgerPath(process.env, this.options),
        this.options.maxBytes ?? (Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : DEFAULT_MAX_BYTES)
      );
    } catch {
      this.writer = undefined;
    }
  }

  onTestEnd(test, result) {
    try {
      this.writer?.write(buildLedgerLine(test, result, { repository: this.options.repository, rootDir: this.rootDir }));
    } catch {
      // never fail a run
    }
  }

  onEnd() {
    try {
      this.writer?.close();
    } catch {
      // never fail a run
    }
  }
}

module.exports = TestLedgerReporter;
