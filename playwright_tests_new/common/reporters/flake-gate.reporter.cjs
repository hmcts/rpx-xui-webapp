class FlakeGateReporter {
  constructor() {
    this.totalAttempts = 0;
    this.finalOutcomesByTest = new Map();
    this.skippedApiTests = new Map();
    this.maxFlakyTests = Number.isFinite(Number(process.env.PW_MAX_FLAKY_TESTS)) ? Number(process.env.PW_MAX_FLAKY_TESTS) : 20;
    this.maxFlakyRate = Number.isFinite(Number(process.env.PW_MAX_FLAKY_RATE)) ? Number(process.env.PW_MAX_FLAKY_RATE) : 0.2;
    this.mode = process.env.PW_FLAKE_GATE === 'enforce' ? 'enforce' : 'report-only';
  }

  projectName(test) {
    try {
      const project = test?.parent?.project?.();
      return project?.name || 'default-project';
    } catch {
      return 'default-project';
    }
  }

  testKey(test) {
    if (typeof test?.id === 'string' && test.id.length > 0) {
      return `id:${test.id}`;
    }

    const project = this.projectName(test);
    const file = test.location?.file || 'unknown-file';
    const line = test.location?.line || 0;
    const column = test.location?.column || 0;
    const titlePath = typeof test.titlePath === 'function' ? test.titlePath().join(' > ') : test.title;
    return `${project}:${file}:${line}:${column}:${titlePath}`;
  }

  onTestEnd(test, result) {
    const key = this.testKey(test);
    if (result.status === 'skipped') {
      if (this.projectName(test) === 'node-api') {
        this.skippedApiTests.set(key, test.title);
      }
      return;
    }

    // A later attempt can run a serial test that Playwright skipped after a sibling failed.
    this.skippedApiTests.delete(key);
    this.totalAttempts += 1;
    const current = this.finalOutcomesByTest.get(key);
    if (!current || result.retry >= current.retry) {
      const outcome = typeof test.outcome === 'function' ? test.outcome() : '';
      this.finalOutcomesByTest.set(key, {
        retry: result.retry,
        status: result.status,
        outcome,
      });
    }
  }

  onEnd(result) {
    const finalOutcomes = Array.from(this.finalOutcomesByTest.values());
    const uniqueFinalTests = finalOutcomes.length;
    const flakyCount = finalOutcomes.filter(
      (item) => item.outcome === 'flaky' || (item.status === 'passed' && item.retry > 0)
    ).length;
    const retriedPassCount = finalOutcomes.filter((item) => item.status === 'passed' && item.retry > 0).length;
    const failedCount = finalOutcomes.filter(
      (item) => item.status === 'failed' || item.status === 'timedOut' || item.status === 'interrupted'
    ).length;
    const denominator = uniqueFinalTests > 0 ? uniqueFinalTests : 1;
    const flakyRate = flakyCount / denominator;

    const exceedsThresholds = flakyCount > this.maxFlakyTests || flakyRate > this.maxFlakyRate;
    const enforced = this.mode === 'enforce' && exceedsThresholds;
    const skippedApiTestsFailedRun = result?.status === 'passed' && this.skippedApiTests.size > 0;

    const summary = [
      `[flake-gate] finished=${uniqueFinalTests}`,
      `[flake-gate] attempts=${this.totalAttempts}`,
      `[flake-gate] flaky=${flakyCount}`,
      `[flake-gate] passed-on-retry=${retriedPassCount}`,
      `[flake-gate] failed=${failedCount}`,
      `[flake-gate] flaky-rate=${(flakyRate * 100).toFixed(2)}%`,
      `[flake-gate] thresholds: maxFlakyTests=${this.maxFlakyTests}, maxFlakyRate=${(this.maxFlakyRate * 100).toFixed(2)}%`,
      `[flake-gate] mode=${this.mode}`,
      ...(enforced ? ['[flake-gate] FAILED: flaky tests exceed thresholds'] : []),
      ...Array.from(this.skippedApiTests.values(), (title) => `[api-skip-gate] Skipped: ${title}`),
      ...(skippedApiTestsFailedRun ? ['[api-skip-gate] FAILED: selected API tests must run'] : []),
    ].join('\n');

    process.stdout.write(`${summary}\n`);

    if (enforced || skippedApiTestsFailedRun) {
      process.exitCode = 1;
      return { status: 'failed' };
    }
  }
}

module.exports = FlakeGateReporter;
