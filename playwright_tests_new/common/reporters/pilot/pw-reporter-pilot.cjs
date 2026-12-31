/* global module, require, process, console */
const fs = require('node:fs');
const path = require('node:path');

const outputFolder = 'functional-output/tests/playwright-integration/pw-reporter-pilot';

function runEvidence(eventFile, build, commit) {
  const file = path.basename(eventFile);
  const fields = {
    '/build': build,
    '/suite': 'integration',
    ...(/^[0-9a-f]{7,40}$/i.test(commit ?? '') ? { '/commit': commit } : {}),
  };
  const policy = (event, permittedFields) => ({
    file,
    format: 'ndjson',
    completion: 'mc-events',
    coverage: 'sampled',
    where: { field: '/event', equals: event },
    fields: permittedFields,
  });
  const browser = policy('browser.signal', {
    '/kind': { type: 'category', values: ['console_error', 'request_failed', 'pageerror', 'dialog', 'client_event'] },
    '/count': { type: 'integer', min: 0, unit: 'signals' },
  });
  const http = policy('http.call', {
    '/status': { type: 'integer', min: 100, max: 599 },
    '/duration_ms': { type: 'integer', min: 0, unit: 'ms' },
  });
  const source = (id, title, where, projection, views) => ({
    id,
    title,
    policy: id,
    file,
    format: 'ndjson',
    where,
    expected: { fields },
    fields: projection,
    views,
  });
  return {
    version: 1,
    root: path.resolve(path.dirname(eventFile)),
    includeReviewedText: false,
    policies: { browser, http },
    sources: [
      source(
        'browser',
        'Recorded browser signals',
        browser.where,
        {
          kind: { path: '/kind', type: 'category', label: 'Signal' },
          count: { path: '/count', type: 'integer', unit: 'signals', label: 'Occurrences' },
        },
        [
          { id: 'browser-count', title: 'Browser signal occurrences', kind: 'metric', sum: 'count', detail: ['kind', 'count'] },
          {
            id: 'browser-groups',
            title: 'Browser signals by type',
            kind: 'table',
            groupBy: 'kind',
            sum: 'count',
            detail: ['kind', 'count'],
          },
        ]
      ),
      source(
        'http',
        'Recorded HTTP observations',
        http.where,
        {
          status: { path: '/status', type: 'integer', label: 'HTTP status' },
          duration: { path: '/duration_ms', type: 'integer', unit: 'ms', label: 'Duration (ms)' },
        },
        [{ id: 'http-count', title: 'HTTP records captured', kind: 'metric', count: true, detail: ['status', 'duration'] }]
      ),
    ],
  };
}

class PwReporterPilot {
  constructor({ eventFile, build, commit }) {
    this.reporter = undefined;
    this.build = build;
    this.commit = commit;
    this.attempts = 0;
    this.hooksWithErrors = new Set();
    try {
      const { default: Reporter } = require('@hmcts/pw-reporter/adaptive');
      this.reporter = new Reporter({
        outputFolder,
        title: 'Manage Cases AAT integration',
        project: 'Integration',
        testEnvironment: 'AAT · Jenkins pilot',
        release: commit?.slice(0, 12),
        indexFilename: 'index.html',
        startServer: false,
        consoleLog: false,
        consoleError: true,
        testOutput: false,
        embedAttachments: false,
        failOnNoTests: false,
        lightweight: true,
        evidence: runEvidence(eventFile, build, commit),
      });
    } catch {
      this.warn('initialisation');
    }
  }

  warn(hook) {
    if (this.hooksWithErrors.has(hook)) return;
    this.hooksWithErrors.add(hook);
    console.error(`[pw-reporter-pilot] ${hook} failed`);
  }

  async invoke(hook, ...args) {
    try {
      return await this.reporter?.[hook]?.(...args);
    } catch {
      this.warn(hook);
      return undefined;
    }
  }

  printsToStdio() {
    return false;
  }

  onBegin(config, suite) {
    return this.invoke('onBegin', config, suite);
  }

  onTestEnd(test, result) {
    this.attempts++;
    return this.invoke('onTestEnd', test, result);
  }

  async onEnd(result) {
    const outcome = await this.invoke('onEnd', result);
    // This optional observer does not return the candidate's status override.
    try {
      const reportFile = fs.statSync(path.join(outputFolder, 'index.html'), { throwIfNoEntry: false });
      const reportReady = Boolean(reportFile?.isFile() && reportFile.size > 0);
      if (outcome?.status || !reportReady || this.hooksWithErrors.size) this.warn('report validation');
      fs.mkdirSync(outputFolder, { recursive: true });
      fs.writeFileSync(
        path.join(outputFolder, 'pilot-receipt.json'),
        JSON.stringify({
          build: this.build,
          commit: this.commit,
          attempts: this.attempts,
          receivedStatus: result.status,
          reportReady: reportReady && this.hooksWithErrors.size === 0,
          failedHooks: [...this.hooksWithErrors],
        }) + '\n'
      );
    } catch {
      this.warn('receipt');
    }
  }
}

module.exports = PwReporterPilot;
module.exports.outputFolder = outputFolder;
