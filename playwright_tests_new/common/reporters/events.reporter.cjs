/* global module, process, require */
/* eslint-disable @typescript-eslint/no-require-imports */
// Writes ci-evidence/events.ndjson (analytics proposal P1/P2): run.start/run.end, test.attempt for every attempt,
// http.call, browser.signal, env.probe, identity.use, server.slice and retry.decision events, size capped.
// The ledger reporter and its file are unchanged. Never fails a run.
// Options: { outputFolder?, outputFile?, repository?, suite?, maxBytes? }. Disable with PW_TEST_EVENTS=false.
const crypto = require('node:crypto');
const {
  DEFAULT_MAX_BYTES,
  EventsWriter,
  SHARD_DIR_ENV,
  buildAttemptEvents,
  createShardDirectory,
  drainRunEvents,
  isEventsEnabled,
  removeShardDirectory,
  resolveEventsPath,
  sanitizeDetailEvent,
  takeShard,
} = require('../analytics/events.cjs');
const { RUN_SALT_ENV, hostOf, resolveBuildId } = require('../analytics/trace.cjs');

const HARNESS_VERSION = 'xui-pw-events/1';

function inferSuite(options, env) {
  const explicit = options.suite || env.PW_EVENTS_SUITE;
  if (explicit)
    return (
      String(explicit)
        .replace(/[^\w.-]/g, '')
        .slice(0, 40) || 'unknown'
    );
  const folder = String(options.outputFolder ?? env.PLAYWRIGHT_JSON_OUTPUT ?? '');
  const match = folder.match(/playwright-([a-z0-9]+)/i);
  return match ? match[1].toLowerCase() : 'unknown';
}

class EventsReporter {
  constructor(options = {}) {
    this.options = options;
    this.writer = undefined;
    this.shardDirectory = undefined;
    this.rootDir = process.cwd();
    this.build = resolveBuildId(process.env);
    this.startedAt = Date.now();
    this.attempts = 0;
    this.failedAttempts = 0;
    this.enabled = isEventsEnabled(process.env);
  }

  printsToStdio() {
    return false;
  }

  safely(action) {
    try {
      action();
    } catch {
      // never fail a run
    }
  }

  onBegin(config, suite) {
    this.safely(() => {
      if (!this.enabled) return;
      this.rootDir = config?.rootDir ?? this.rootDir;
      this.startedAt = Date.now();
      const maxBytes = Number.parseInt(process.env.PW_TEST_EVENTS_MAX_BYTES ?? '', 10);
      this.writer = new EventsWriter(resolveEventsPath(process.env, this.options), {
        build: this.build,
        suite: inferSuite(this.options, process.env),
        maxBytes: this.options.maxBytes ?? (Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : DEFAULT_MAX_BYTES),
      });
      // Workers are forked after onBegin and inherit these, which is how a worker finds the shard directory and the
      // per-run salt for identity hashes.
      this.shardDirectory = createShardDirectory();
      if (this.shardDirectory) process.env[SHARD_DIR_ENV] = this.shardDirectory;
      process.env[RUN_SALT_ENV] = crypto.randomBytes(16).toString('hex');
      const env = process.env;
      this.writer.write(
        'run.start',
        {
          commit: /^[0-9a-f]{7,40}$/i.test(env.GIT_COMMIT ?? '') ? env.GIT_COMMIT : undefined,
          branch: env.BRANCH_NAME ? String(env.BRANCH_NAME).slice(0, 80) : undefined,
          lane: ['pr', 'master', 'nightly'].includes(env.BUILD_SUMMARY_LANE ?? '') ? env.BUILD_SUMMARY_LANE : undefined,
          workers: config?.workers,
          shard: config?.shard ? { current: config.shard.current, total: config.shard.total } : undefined,
          projects: (config?.projects ?? []).map((project) => project.name).slice(0, 20),
          base_url_host: hostOf(env.TEST_URL),
          tests: suite?.allTests ? suite.allTests().length : undefined,
          harness_version: HARNESS_VERSION,
        },
        { essential: true }
      );
      this.flushRunEvents();
    });
  }

  flushRunEvents() {
    for (const raw of drainRunEvents()) {
      const clean = sanitizeDetailEvent(raw);
      if (!clean) continue;
      const { event, ...fields } = clean;
      this.writer?.write(event, fields);
    }
  }

  onTestEnd(test, result) {
    this.safely(() => {
      if (!this.writer) return;
      this.flushRunEvents();
      const shard = takeShard(this.shardDirectory, test.id, result.retry);
      this.attempts += 1;
      if (['failed', 'timedOut', 'interrupted'].includes(result.status)) this.failedAttempts += 1;
      for (const [event, fields] of buildAttemptEvents(test, result, shard, {
        repository: this.options.repository,
        rootDir: this.rootDir,
        build: this.build,
      })) {
        this.writer.write(event, fields);
      }
    });
  }

  onEnd(result) {
    this.safely(() => {
      if (!this.writer) return;
      this.flushRunEvents();
      this.writer.write(
        'run.end',
        {
          status: result?.status,
          duration_ms: Math.max(0, Date.now() - this.startedAt),
          attempts: this.attempts,
          failed_attempts: this.failedAttempts,
        },
        { essential: true }
      );
      this.writer.close();
      removeShardDirectory(this.shardDirectory);
    });
  }
}

module.exports = EventsReporter;
