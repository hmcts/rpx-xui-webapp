#!/usr/bin/env node
/* global Buffer, module, process, require */

const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { basename, dirname } = require('node:path');

const defaultEngines = ['axe', 'wave-like', 'screen-reader'];
const completed = new Set(['passed', 'known-findings', 'issues-found', 'needs-review']);
const verdicts = new Set(['passed', 'failed', 'blocked', 'needs-manual']);
const criteria = Array.from({ length: 16 }, (_, index) => `ATCE-${index + 1}`);

function readAttachment(attachment) {
  return JSON.parse(attachment.body ? attachment.body.toString('utf8') : readFileSync(attachment.path, 'utf8'));
}

function evaluateScenario(test, result) {
  const annotation = (kind) => test.annotations.find(({ type }) => type === kind)?.description;
  const profile = annotation('accessibility-scan-profile') ?? 'unified';
  const minimum = Number(annotation('accessibility-expected-scans') ?? '1');
  const required = profile === 'unified' ? defaultEngines : profile === 'wave-like' ? ['wave-like'] : ['axe'];
  const blocked = [];
  const screens = [];
  const journeyChecks = [];
  if (!['unified', 'wave-like', 'idam'].includes(profile)) blocked.push('Unknown scan profile');
  if (!result || !['passed', 'failed'].includes(result.status)) blocked.push('Playwright did not finish this scenario');
  const attachments = result?.attachments ?? [];
  const loginStages = new Set();

  for (const attachment of attachments) {
    try {
      if (attachment.name === 'atce-screen-coverage.json') {
        const { screen, scanners, cases } = readAttachment(attachment);
        if (
          typeof screen !== 'string' ||
          !screen.trim() ||
          !Array.isArray(scanners) ||
          !Array.isArray(cases) ||
          cases.length !== criteria.length ||
          !criteria.every((key) => cases.some(({ criterion, status }) => criterion === key && verdicts.has(status)))
        ) {
          blocked.push('Incomplete screen receipt');
          continue;
        }
        for (const engine of required) {
          if (!scanners.some((scan) => scan.engine === engine && completed.has(scan.status)))
            blocked.push(`${screen}: ${engine} did not complete`);
        }
        for (const scan of scanners) {
          if (!completed.has(scan.status)) blocked.push(`${screen}: ${scan.engine} reported ${scan.status}`);
        }
        screens.push({ screen, scanners, cases });
      } else if (/^ATCE-\d+ .+\.json$/.test(attachment.name)) {
        const { screen, criterion, check, outcome } = readAttachment(attachment);
        const status = outcome === 'finding' ? 'failed' : outcome;
        if (criteria.includes(criterion) && verdicts.has(status) && typeof screen === 'string' && typeof check === 'string') {
          journeyChecks.push({ screen, criterion, check, status });
        }
      } else if (profile === 'idam' && /^login-.+\.json$/.test(attachment.name)) {
        const { stage, status } = readAttachment(attachment);
        if (completed.has(status)) loginStages.add(stage);
        else blocked.push(`IDAM stage ${stage} did not complete`);
      }
    } catch {
      blocked.push('Unreadable scan receipt');
    }
  }

  const distinctScreens = new Set(screens.map(({ screen }) => screen));
  if (!Number.isSafeInteger(minimum) || minimum < 1 || distinctScreens.size < minimum) {
    blocked.push(`Expected at least ${minimum} distinct scanned screen(s), found ${distinctScreens.size}`);
  }
  if (profile === 'idam' && (!loginStages.has('idam-entry') || !loginStages.has('authenticated-handoff'))) {
    blocked.push('Missing IDAM entry or authenticated handoff receipt');
  }
  if (!screens.length) {
    screens.push({
      screen: annotation('page-state') ?? test.title,
      scanners: [],
      cases: criteria.map((criterion) => ({ criterion, status: 'blocked' })),
    });
  }
  return {
    title: test.title,
    file: basename(test.location.file),
    status: result?.status ?? 'did-not-run',
    profile,
    screens,
    journeyChecks,
    blocked,
  };
}

function hasCompleteScans(report) {
  return (
    ['passed', 'failed'].includes(report.status) &&
    report.errors === 0 &&
    Array.isArray(report.scenarios) &&
    report.scenarios.length > 0 &&
    report.scenarios.every(({ blocked }) => Array.isArray(blocked) && blocked.length === 0)
  );
}

class AccessibilityScanGate {
  constructor(options) {
    this.file = options.outputFile;
    this.errors = 0;
  }

  onBegin(_config, suite) {
    this.tests = suite.allTests();
  }

  onError() {
    this.errors++;
  }

  onEnd({ status }) {
    const report = {
      status,
      errors: this.errors,
      scenarios: (this.tests ?? []).map((test) => evaluateScenario(test, test.results.at(-1))),
    };
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(report, null, 2));
  }
}

if (require.main === module) {
  try {
    const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    if (!hasCompleteScans(report)) {
      for (const { file, title, blocked } of report.scenarios ?? []) {
        if (blocked.length) console.error(`[accessibility-scan-gate] ${file} / ${title}: ${blocked.join('; ')}`);
      }
      throw new Error('Required scans are missing or incomplete. See the archived accessibility scan report.');
    }
    console.log(`[accessibility-scan-gate] Required scans completed for ${report.scenarios.length} scenarios.`);
  } catch (error) {
    console.error(`[accessibility-scan-gate] ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = AccessibilityScanGate;
module.exports.evaluateScenario = evaluateScenario;
module.exports.hasCompleteScans = hasCompleteScans;
