/* global require, module */

/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs');
const path = require('path');
const { parse } = require('node-html-parser');
const {
  safeEvidenceFile,
  resolveAccessibilityStatuses,
  writeAccessibilityRemediationPack,
} = require('./accessibility-remediation.cjs');
const { applyPresentation, removePresentationArtifacts } = require('./presentation/enhance.cjs');
const { injectAccessibilityWorkspace, applyAccessibilitySourceLocations } = require('./presentation/accessibility.cjs');
const { redactText } = require('./failure-context.cjs');
const { readNodeApiInventory, publishNodeApiInventory, injectNodeApiInventory } = require('./node-api-inventory.cjs');

const evidenceLinkAttributes = ' target="_blank" rel="noopener noreferrer"';

function deriveFeatureName(filePath, annotations = []) {
  const declared = uniqueValues(annotations.filter((item) => item.type === 'feature').map((item) => item.description?.trim()));
  if (declared.length === 1) return declared[0];
  const normalized = String(filePath ?? '')
    .replace(/\\/g, '/')
    .trim();

  if (!normalized) {
    return 'unknown';
  }

  const rootedPatterns = [
    /\/playwright_tests_new\/integration\/test\/([^/]+)\//i,
    /\/playwright_tests_new\/E2E\/tests?\/([^/]+)\//i,
    /\/playwright_tests_new\/e2e\/tests?\/([^/]+)\//i,
    /\/playwright_tests_new\/api\/([^/]+)\//i,
    /\/tests?\/([^/]+)\//i,
  ];

  for (const pattern of rootedPatterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) {
      return match[1].toLowerCase() === 'accessibility' ? 'Unattributed accessibility' : match[1];
    }
  }

  const baseName = normalized.split('/').pop() ?? normalized;
  return baseName.replace(/\.[^.]+$/, '');
}

function createEmptyFeatureStat(name) {
  return {
    name,
    totalTests: 0,
    durationMs: 0,
    passed: 0,
    failed: 0,
    timedOut: 0,
    skipped: 0,
    interrupted: 0,
    flaky: 0,
  };
}

function normalizeFeatureStats(featureStats) {
  const source =
    featureStats instanceof Map
      ? Array.from(featureStats.values())
      : Array.isArray(featureStats)
        ? featureStats
        : Object.values(featureStats ?? {});

  return source
    .map((entry) => ({
      ...createEmptyFeatureStat(String(entry?.name ?? 'unknown')),
      ...entry,
      totalTests: Number(entry?.totalTests ?? 0),
      durationMs: Number(entry?.durationMs ?? 0),
      passed: Number(entry?.passed ?? 0),
      failed: Number(entry?.failed ?? 0),
      timedOut: Number(entry?.timedOut ?? 0),
      skipped: Number(entry?.skipped ?? 0),
      interrupted: Number(entry?.interrupted ?? 0),
      flaky: Number(entry?.flaky ?? 0),
    }))
    .sort((left, right) => {
      if (right.totalTests !== left.totalTests) {
        return right.totalTests - left.totalTests;
      }
      return left.name.localeCompare(right.name);
    });
}

function colorForFeature(name) {
  let hash = 0;
  for (const char of String(name)) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  const hue = hash % 360;
  return `hsl(${hue} 68% 52%)`;
}

function percentOf(total, value) {
  if (!total) {
    return '0.00';
  }
  return ((value / total) * 100).toFixed(2);
}

function effectivePassTotal(feature) {
  return Number(feature?.passed ?? 0) + Number(feature?.flaky ?? 0);
}

function passRateDenominator(feature) {
  return Math.max(0, Number(feature?.totalTests ?? 0) - Number(feature?.skipped ?? 0));
}

function formatDuration(durationMs) {
  const safeDuration = Math.max(0, Math.round(Number(durationMs) || 0));
  const hours = Math.floor(safeDuration / 3600000);
  const minutes = Math.floor((safeDuration % 3600000) / 60000);
  const seconds = Math.floor((safeDuration % 60000) / 1000);
  const milliseconds = safeDuration % 1000;
  return `${hours}h ${minutes}m ${seconds}s ${milliseconds}ms`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function injectEnhancerStyles(root) {
  const head = root.querySelector('head');
  if (!head) {
    return;
  }

  root.querySelectorAll('#odhin-enhancer-styles').forEach((node) => node.remove());
  head.appendChild(
    parse(`
<style id="odhin-enhancer-styles">
  .odhin-failure-triage {
    margin: 16px 0;
  }

  .odhin-failure-triage .odhin-failure-triage-note {
    color: #505a5f;
    margin: 0 0 12px;
  }

  .odhin-failure-triage table {
    width: 100%;
  }

  .odhin-failure-triage td,
  .odhin-failure-triage th {
    vertical-align: top;
    white-space: normal;
  }

  .odhin-failure-triage .odhin-failure-next-checks {
    margin: 0;
    padding-left: 18px;
  }

  .odhin-failure-triage .odhin-failure-observed {
    font-weight: 700;
  }

  .odhin-dashboard-stack {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 0;
    align-self: stretch;
    height: 100%;
  }

  .odhin-dashboard-stack > .dashboard-block {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .odhin-dashboard-stack > .dashboard-block .odhin-table {
    flex: 1 1 auto;
  }

  #odhin-feature-summary .odhin-feature-overview-layout {
    display: grid;
    grid-template-columns: clamp(220px, 26%, 340px) minmax(0, 1fr);
    gap: clamp(12px, 1.6vw, 20px);
    align-items: stretch;
    padding: clamp(12px, 1.2vw, 18px);
    min-height: 100%;
  }

  #odhin-feature-summary .odhin-feature-overview-layout.odhin-feature-overview-layout-compact {
    grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  }

  #odhin-feature-summary .odhin-feature-overview-layout.odhin-feature-overview-layout-balanced {
    grid-template-columns: minmax(240px, 300px) minmax(0, 1fr);
  }

  #odhin-feature-summary .odhin-feature-overview-sidebar {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  #odhin-feature-summary .odhin-feature-overview-title {
    text-align: center;
    margin-bottom: 4px;
  }

  #odhin-feature-summary .odhin-feature-overview-cards {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: clamp(10px, 1vw, 14px);
  }

  #odhin-feature-summary .odhin-feature-overview-layout.odhin-feature-overview-layout-compact .odhin-feature-overview-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  #odhin-feature-summary .odhin-feature-overview-card {
    border: 1px solid #d8e3ef;
    border-radius: 12px;
    background: #f8fbfe;
    color: #16324f;
    padding: 14px 10px;
    text-align: center;
  }

  #odhin-feature-summary .odhin-feature-overview-card-value {
    font-size: 34px;
    line-height: 1;
    font-weight: 700;
  }

  #odhin-feature-summary .odhin-feature-overview-card-label {
    margin-top: 8px;
    font-size: 13px;
    font-weight: 600;
  }

  .odhin-a11y-test-evidence {
    background: #fff4f4;
    border-left: 10px solid #d4351c;
    border-top: 4px solid #ffdd00;
    color: #0b0c0c;
    font-family: Arial, sans-serif;
    margin: 0 0 16px;
    padding: 14px;
  }

  .odhin-a11y-test-evidence h2 {
    color: #0b0c0c;
    font-size: 22px;
    margin: 0 0 8px;
  }

  .odhin-a11y-test-evidence h3 {
    color: #0b0c0c;
    font-size: 18px;
    margin: 12px 0 6px;
  }

  .odhin-a11y-test-evidence p {
    margin: 0 0 8px;
  }

  .odhin-a11y-test-evidence ul {
    margin: 0 0 10px 20px;
    padding: 0;
  }

  .odhin-a11y-test-evidence code {
    background: #f3f2f1;
    color: #0b0c0c;
    padding: 2px 4px;
  }

  .odhin-a11y-test-nav {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 0 0 12px;
  }

  .odhin-a11y-test-nav button {
    background: #f3f2f1;
    border: 1px solid #505a5f;
    color: #0b0c0c;
    cursor: pointer;
    font-weight: 700;
    padding: 6px 10px;
  }

  .odhin-a11y-test-nav button:first-child {
    background: #1d70b8;
    border-color: #1d70b8;
    color: #fff;
  }

  .odhin-a11y-test-nav button:hover:not(:disabled) {
    background: #ffdd00;
    border-color: #0b0c0c;
    color: #0b0c0c;
  }

  .odhin-a11y-test-nav button:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }

  .odhin-a11y-test-nav span {
    font-weight: 700;
  }

  .odhin-a11y-test-evidence a {
    color: #0b0c0c;
    display: inline-block;
    font-weight: bold;
    margin: 4px 8px 0 0;
    padding: 8px 12px;
  }

  .odhin-a11y-test-evidence a:first-of-type {
    background: #d4351c;
    color: #ffffff;
  }

  .odhin-a11y-test-evidence a:nth-of-type(2) {
    background: #ffdd00;
  }

  .odhin-a11y-test-evidence a:nth-of-type(3) {
    background: #f3f2f1;
  }

  .odhin-a11y-table-issues {
    max-width: 520px;
    white-space: normal;
  }

  .odhin-a11y-table-issues div,
  .odhin-a11y-table-hint {
    line-height: 1.35;
  }

  .odhin-a11y-table-hint {
    max-width: 420px;
    white-space: normal;
  }

  #test-list-table tbody tr.odhin-a11y-row-focus td {
    box-shadow: inset 0 0 0 3px #ffdd00;
  }

  .odhin-a11y-issue-summary {
    border: 1px solid #b1b4b6;
    margin: 0 0 16px;
  }

  .odhin-a11y-issue-summary h2 {
    background: #f3f2f1;
    border-bottom: 1px solid #b1b4b6;
    font-size: 18px;
    margin: 0;
    padding: 10px 12px;
  }

  .odhin-a11y-issue-summary table {
    margin: 0;
  }

  .odhin-a11y-issue-summary td,
  .odhin-a11y-issue-summary th {
    vertical-align: top;
  }

  .odhin-a11y-filter-bar {
    margin: 0 0 16px;
  }

  .odhin-a11y-filter-bar button {
    background: #f3f2f1;
    border: 1px solid #505a5f;
    color: #0b0c0c;
    cursor: pointer;
    font-weight: 700;
    margin: 0 6px 6px 0;
    padding: 5px 8px;
  }

  .odhin-a11y-filter-bar button:hover {
    background: #ffdd00;
  }

  #odhin-feature-summary .odhin-feature-overview-largest {
    width: 100%;
    border: 1px solid #d8e3ef;
    border-radius: 12px;
    background: #ffffff;
    padding: 12px 14px;
    color: #16324f;
  }

  #odhin-feature-summary .odhin-feature-overview-largest-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #53657d;
  }

  #odhin-feature-summary .odhin-feature-overview-largest-feature {
    margin-top: 8px;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  #odhin-feature-summary .odhin-feature-overview-largest-note {
    margin-top: 8px;
    font-size: 13px;
    color: #53657d;
  }

  #odhin-feature-summary .odhin-feature-overview-table {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  #odhin-feature-summary .odhin-feature-overview-table .tableFixHead {
    margin-left: 0 !important;
    height: auto;
    flex: 1 1 auto;
  }

  #odhin-feature-summary .odhin-feature-overview-table table {
    width: 100%;
  }

  #odhin-feature-summary .odhin-feature-overview-table th,
  #odhin-feature-summary .odhin-feature-overview-table td {
    vertical-align: middle;
    white-space: nowrap;
  }

  #odhin-feature-summary .odhin-feature-overview-table td:first-child,
  #odhin-feature-summary .odhin-feature-overview-table th:first-child {
    white-space: normal;
  }

  @media (max-width: 1399px) {
    #odhin-feature-summary .odhin-feature-overview-layout {
      grid-template-columns: 1fr;
    }

    #odhin-feature-summary .odhin-feature-overview-sidebar {
      justify-content: flex-start;
    }
  }
</style>`)
  );
}

function buildFeatureOverviewBlock(featureStats) {
  const totalTests = featureStats.reduce((sum, feature) => sum + feature.totalTests, 0);
  const topFeature = featureStats[0];
  const summaryLabel = featureStats.length > 1 ? 'Distribution' : 'Summary';
  const layoutDensityClass =
    featureStats.length <= 3
      ? 'odhin-feature-overview-layout-compact'
      : featureStats.length <= 6
        ? 'odhin-feature-overview-layout-balanced'
        : 'odhin-feature-overview-layout-dense';
  const tableViewportPx = Math.min(520, Math.max(156, 72 + featureStats.length * 40));
  const rows = featureStats
    .map((feature) => {
      const color = colorForFeature(feature.name);
      const effectivePassed = effectivePassTotal(feature);
      const passDenominator = passRateDenominator(feature);
      const passPercentage = passDenominator ? `${percentOf(passDenominator, effectivePassed)}%` : '—';
      return `
                <tr>
                  <td class="text-start fs-6 text-secondary-emphasis summary-row-left-column" style="border-left: 8px solid ${color};">
                    ${escapeHtml(feature.name)}
                  </td>
                  <td class="text-secondary-emphasis">${feature.totalTests}</td>
                  <td class="text-secondary-emphasis">${formatDuration(feature.durationMs)}</td>
                  <td class="result-status-passed">${effectivePassed} (<label class="fst-italic">${passPercentage}</label>)</td>
                  <td class="result-status-failed">${feature.failed} (<label class="fst-italic">${percentOf(feature.totalTests, feature.failed)}%</label>)</td>
                  <td class="result-status-timedOut">${feature.timedOut} (<label class="fst-italic">${percentOf(feature.totalTests, feature.timedOut)}%</label>)</td>
                  <td class="result-status-skipped">${feature.skipped} (<label class="fst-italic">${percentOf(feature.totalTests, feature.skipped)}%</label>)</td>
                  <td class="result-status-interrupted">${feature.interrupted} (<label class="fst-italic">${percentOf(feature.totalTests, feature.interrupted)}%</label>)</td>
                  <td class="result-status-flaky">${feature.flaky} (<label class="fst-italic">${percentOf(feature.totalTests, feature.flaky)}%</label>)</td>
                  <td class="text-secondary-emphasis">${percentOf(totalTests, feature.totalTests)}%</td>
                </tr>`;
    })
    .join('\n');

  return `
<div class="mt-3 mb-3 odhin-thin-border dashboard-block" id="odhin-feature-summary">
  <div class="info-box-header">
    Feature Overview
  </div>
  <div class="odhin-table">
    <div class="odhin-feature-overview-layout ${layoutDensityClass}">
      <div class="odhin-feature-overview-sidebar">
        <div class="odhin-text-2 odhin-feature-overview-title">${summaryLabel}</div>
        <div class="odhin-feature-overview-cards">
          <div class="odhin-feature-overview-card">
            <div class="odhin-feature-overview-card-value">${totalTests}</div>
            <div class="odhin-feature-overview-card-label">Tests</div>
          </div>
          <div class="odhin-feature-overview-card">
            <div class="odhin-feature-overview-card-value">${featureStats.length}</div>
            <div class="odhin-feature-overview-card-label">Features</div>
          </div>
        </div>
        <div class="odhin-feature-overview-largest">
          <div class="odhin-feature-overview-largest-title">Largest feature</div>
          <div class="odhin-feature-overview-largest-feature">
            <span style="display:inline-block;width:12px;height:12px;border-radius:999px;background:${colorForFeature(topFeature.name)};"></span>
            <span style="font-size:16px;font-weight:700;">${escapeHtml(topFeature.name)}</span>
          </div>
          <div class="odhin-feature-overview-largest-note">
            ${topFeature.totalTests} tests (${percentOf(totalTests, topFeature.totalTests)}% of this run)
          </div>
        </div>
      </div>
      <div class="odhin-feature-overview-table">
          <div class="table-responsive tableFixHead" style="max-height:${tableViewportPx}px;">
            <table class="table table-sm mb-0">
              <thead>
                <tr>
                  <th class="odhin-text-2 px-2">Feature</th>
                  <th class="odhin-text-2 px-2">Tests</th>
                  <th class="odhin-text-2 px-2">Execution Time</th>
                  <th class="odhin-text-2 px-2">Passed</th>
                  <th class="odhin-text-2 px-2">Failed</th>
                  <th class="odhin-text-2 px-2">Timed Out</th>
                  <th class="odhin-text-2 px-2">Skipped</th>
                  <th class="odhin-text-2 px-2">Interrupted</th>
                  <th class="odhin-text-2 px-2">Flaky</th>
                  <th class="odhin-text-2 px-2">Percentage</th>
                </tr>
              </thead>
              <tbody>
                ${rows || '<tr><td colspan="10" class="text-secondary-emphasis text-start">No grouped features found</td></tr>'}
              </tbody>
            </table>
          </div>
      </div>
    </div>
  </div>
</div>`;
}

function normalizeEvidenceEntries(entries) {
  return (Array.isArray(entries) ? entries : [])
    .filter(
      (entry) =>
        entry &&
        typeof entry.testTitle === 'string' &&
        typeof entry.htmlFileName === 'string' &&
        Number.isFinite(Number(entry.violationCount))
    )
    .map((entry) => ({
      engine: typeof entry.engine === 'string' ? entry.engine : inferEvidenceEngine(entry),
      ...(entry.context
        ? {
            context: Object.fromEntries(
              ['scenarioId', 'persona', 'language', 'authentication', 'dataMode']
                .filter((key) => typeof entry.context?.[key] === 'string')
                .map((key) => [key, entry.context[key]])
            ),
          }
        : {}),
      feature: typeof entry.feature === 'string' ? entry.feature : '',
      pageState: typeof entry.pageState === 'string' ? entry.pageState : '',
      testTitle: entry.testTitle,
      htmlFileName: entry.htmlFileName,
      jsonFileName: typeof entry.jsonFileName === 'string' ? entry.jsonFileName : '',
      screenshotFileName: typeof entry.screenshotFileName === 'string' ? entry.screenshotFileName : '',
      reportFileName: typeof entry.reportFileName === 'string' ? entry.reportFileName : '',
      violationCount: Number(entry.violationCount),
      ...(Number.isFinite(Number(entry.reviewCount)) ? { reviewCount: Math.max(0, Number(entry.reviewCount)) } : {}),
      ...(Array.isArray(entry.reviewRules) ? { reviewRules: entry.reviewRules.map(String) } : {}),
      status: typeof entry.status === 'string' ? entry.status : '',
      summary: typeof entry.summary === 'string' ? entry.summary : '',
      rules: Array.isArray(entry.rules) ? entry.rules.map(String) : [],
      targets: Array.isArray(entry.targets) ? entry.targets.map(String) : [],
      ...(Array.isArray(entry.findings)
        ? {
            findings: entry.findings
              .filter((finding) => finding && typeof finding.rule === 'string')
              .map((finding) => ({
                rule: finding.rule,
                targets: Array.isArray(finding.targets) ? finding.targets.map(String) : [],
                ...(typeof finding.summary === 'string' ? { summary: finding.summary } : {}),
                ...(typeof finding.anchor === 'string' ? { anchor: finding.anchor } : {}),
              })),
          }
        : {}),
    }))
    .sort(
      (left, right) =>
        left.feature.localeCompare(right.feature) ||
        left.pageState.localeCompare(right.pageState) ||
        engineSortOrder(left.engine) - engineSortOrder(right.engine) ||
        left.testTitle.localeCompare(right.testTitle)
    );
}

function inferEvidenceEngine(entry) {
  const value = `${entry?.attachmentPrefix ?? ''} ${entry?.htmlFileName ?? ''}`.toLowerCase();
  if (value.includes('wave')) {
    return 'wave-like';
  }
  if (value.includes('screen-reader')) {
    return 'screen-reader';
  }
  if (value.includes('lighthouse')) {
    return 'lighthouse';
  }
  if (value.includes('page-summary')) {
    return 'summary';
  }
  return 'axe';
}

function engineSortOrder(engine) {
  return ['summary', 'axe', 'wave-like', 'screen-reader', 'lighthouse'].indexOf(engine) >= 0
    ? ['summary', 'axe', 'wave-like', 'screen-reader', 'lighthouse'].indexOf(engine)
    : 99;
}

function engineLabel(engine) {
  return (
    {
      summary: 'Page summary',
      axe: 'axe',
      'wave-like': 'WAVE-like',
      'screen-reader': 'Screen-reader heuristics',
      lighthouse: 'Lighthouse',
    }[engine] ?? engine
  );
}

function jsonLinkLabel(engine) {
  return (
    {
      summary: 'summary JSON',
      axe: 'DOM and axe JSON',
      'wave-like': 'DOM and WAVE-like JSON',
      'screen-reader': 'screen-reader JSON',
      lighthouse: 'Lighthouse JSON',
    }[engine] ?? 'evidence JSON'
  );
}

function issueLabel(engine, count) {
  if (engine === 'summary') {
    return `${count} reported issue(s)`;
  }
  if (engine === 'lighthouse') {
    return count === 0 ? 'Accessibility threshold passed' : `${count} Lighthouse issue(s)`;
  }
  return `${count} ${engineLabel(engine)} issue(s)`;
}

function buildAccessibilityEvidenceBlock(entries) {
  const normalizedEntries = normalizeEvidenceEntries(entries);
  if (!normalizedEntries.length) {
    return '';
  }

  const cards = normalizedEntries
    .map((entry) => {
      const screenshotPath = entry.screenshotFileName ? `./accessibility-evidence/${entry.screenshotFileName}` : '';
      const evidenceLinks = [
        `<a href="${escapeAttribute(`./accessibility-evidence/${entry.htmlFileName}`)}"${evidenceLinkAttributes}>${entry.engine === 'summary' ? 'open page summary' : 'issue detail'}</a>`,
        entry.reportFileName
          ? `<a href="${escapeAttribute(`./accessibility-evidence/${entry.reportFileName}`)}"${evidenceLinkAttributes}>native Lighthouse HTML</a>`
          : '',
        screenshotPath ? `<a href="${escapeAttribute(screenshotPath)}"${evidenceLinkAttributes}>screenshot</a>` : '',
        entry.jsonFileName
          ? `<a href="${escapeAttribute(`./accessibility-evidence/${entry.jsonFileName}`)}"${evidenceLinkAttributes}>${jsonLinkLabel(entry.engine)}</a>`
          : '',
      ]
        .filter(Boolean)
        .join('\n');
      return `
        <article class="odhin-a11y-evidence-card" data-engine="${escapeAttribute(entry.engine)}">
          <div class="odhin-a11y-evidence-card-body">
            <span class="odhin-a11y-evidence-engine">${escapeHtml(engineLabel(entry.engine))}</span>
            <div class="odhin-a11y-evidence-title">${escapeHtml(entry.testTitle)}</div>
            <p class="odhin-a11y-evidence-meta">Status: ${escapeHtml(entry.status || 'not recorded')}</p>
            <p class="odhin-a11y-evidence-meta">${escapeHtml(
              Object.entries(entry.context ?? {})
                .map(([key, value]) => `${key}: ${value}`)
                .join(' / ')
            )}</p>
            <p class="odhin-a11y-evidence-meta">
              ${escapeHtml(issueLabel(entry.engine, entry.violationCount))}: ${escapeHtml(entry.rules.join(', ') || entry.summary || 'no rule recorded')}
            </p>
            ${
              entry.feature || entry.pageState
                ? `<p class="odhin-a11y-evidence-meta">${escapeHtml([entry.feature, entry.pageState].filter(Boolean).join(' / '))}</p>`
                : ''
            }
            <p class="odhin-a11y-evidence-meta">
              Targets: ${escapeHtml(entry.targets.join(', ') || 'no target recorded')}
            </p>
            <div class="odhin-a11y-evidence-links">
              ${evidenceLinks}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  return `
    <div class="col-12">
      <div class="mt-3 mb-3 odhin-thin-border dashboard-block" id="odhin-accessibility-evidence">
        <div class="info-box-header">Accessibility Evidence</div>
        <div class="odhin-table">
          <div class="odhin-a11y-evidence-grid">${cards}</div>
        </div>
      </div>
    </div>
  `;
}

function removeDashboardAccessibilityEvidence(root) {
  root.querySelectorAll('#odhin-accessibility-evidence').forEach((node) => node.remove());
}

function uniqueValues(values) {
  return Array.from(new Set((Array.isArray(values) ? values : []).filter(Boolean).map(String)));
}

function buildDeveloperHint(entries, options = {}) {
  const includeSourceHints = options.includeSourceHints !== false;
  const rules = uniqueValues(entries.flatMap((entry) => entry.rules));
  const targets = uniqueValues(entries.flatMap((entry) => entry.targets)).slice(0, 6);
  const hints = [];

  if (entries.every((entry) => entry.status === 'needs-review')) {
    return [
      'The scanner could not decide this result. Open its check messages and affected element, reproduce the same page state, and use the linked rule guidance to verify it. Do not change code solely to clear an uncertain result.',
    ];
  }

  if (entries.some((entry) => ['blocked', 'unreachable'].includes(entry.status)) || rules.includes('page-state-reachability')) {
    return [
      'Restore journey setup first: check the configured identity, route, test data and readiness failure in the evidence. No accessibility result is available for the intended page until it can be reached.',
    ];
  }
  if (entries.some((entry) => entry.status === 'error') || rules.some((rule) => rule.endsWith(':engine-execution'))) {
    hints.push(
      'Resolve the scanner execution error in the attached evidence before treating its missing results as a product defect or a pass.'
    );
  }

  if (rules.some((rule) => rule.includes('skip-link'))) {
    hints.push('Check the app shell skip link target exists on this route and points at the visible main content.');
  }
  if (rules.some((rule) => rule.includes('main-landmark'))) {
    hints.push('Check the route template renders exactly one usable <main> or role="main".');
  }
  if (rules.some((rule) => rule.includes('h1-count'))) {
    hints.push(
      'Follow the GOV.UK convention of one main page h1. Inspect shared banners and the content hierarchy; multiple h1 elements alone do not establish a WCAG failure.'
    );
  }
  if (rules.some((rule) => rule.includes('label') || rule.includes('accessible-name') || rule.includes('link-name'))) {
    hints.push('Check the named form control or link has a visible label, aria-label, aria-labelledby, or useful link text.');
  }
  if (rules.some((rule) => rule.includes('error-title-prefix') || rule.includes('error-summary-target'))) {
    hints.push('Check the validation template: title prefix, error summary links, and field-level error ids should line up.');
  }
  if (rules.some((rule) => rule.includes('fieldset-legend'))) {
    hints.push(
      'Give related controls a non-empty legend describing the group question. Prefer a visible legend; visually hidden text can be valid when visible context already supplies the question. Verify the computed group name and announcement; do not add a duplicate fieldset.'
    );
  }
  const additionalAdvice = [
    [
      /heading-order/,
      'Heading navigation: inspect whether section levels reflect the content hierarchy; a skipped level alone is not proof of a WCAG failure. Use CSS for visual size and recheck the rendered heading outline.',
    ],
    [
      /definition-list|dlitem|(^|:)dd($|:)/,
      'Definition lists: inspect the affected dl and its dt/dd groups. Give each term its description, including conditional empty states, so assistive technology can expose the relationship.',
    ],
    [
      /document-language|html-lang|valid-lang/,
      'Language: inspect the rendered html lang and translated content together. Welsh page states need cy (or an appropriate cy subtag); set lang on passages in a different language. Recheck after switching languages.',
    ],
    [
      /document-title|metadata|meta-description/,
      'Page metadata: inspect the route title/metadata update and app-shell defaults for repeated wording. Describe this specific page state once; do not remove meaningful context just to make the title shorter.',
    ],
    [
      /duplicate-id|aria-reference-target/,
      'Relationships: search the reported id in the template and repeated components. Make ids unique and update label for, aria-labelledby, aria-describedby and fragment links together.',
    ],
    [
      /color-contrast/,
      'Contrast: inspect foreground/background tokens and the reported interaction state. Change the shared colour token where appropriate, then rerun contrast checks in light, dark, hover and focus states used by the component.',
    ],
    [
      /image-alt/,
      'Images: edit the image component or content source. Describe informative content; use empty alt only for decorative images. Verify the accessible name in the original evidence.',
    ],
    [
      /table-headers/,
      'Tables: inspect the data-table template. Associate cells with row/column headers using th and scope (or headers/id for complex tables), so values retain their meaning when read cell by cell.',
    ],
    [
      /positive-tabindex|aria-hidden-focusable|behavior:.*focus|behavior:.*Tab|behavior:.*keyboard/,
      'Keyboard: inspect the affected component focus handler and tabindex. Follow DOM order, keep hidden content out of the tab sequence, and restore focus after closing dialogs. Repeat the failing keyboard sequence from the test.',
    ],
    [
      /error-describedby|govuk-error-message/,
      'Validation: connect each invalid control to its visible error with aria-describedby and a unique error id. Repeat the invalid state to verify association, then correct the input and confirm obsolete error text and references clear.',
    ],
    [
      /text-spacing-clipping/,
      'Text spacing: inspect fixed heights, max-height and overflow:hidden/clip on the target and its containers. Allow text and controls to grow or wrap with user spacing overrides; rerun the spacing probe and inspect the expanded layout.',
    ],
  ];
  for (const [pattern, advice] of additionalAdvice) {
    if (rules.some((rule) => pattern.test(rule))) hints.push(advice);
  }
  if (includeSourceHints && entries.some((entry) => entry.feature === 'query management')) {
    hints.push(
      'Source starting point: src/cases/containers/query-management-container/query-management-container.component.html. Follow the rendered ccd-query-* component into the shared toolkit if it owns the target.'
    );
  }
  if (includeSourceHints && entries.some((entry) => entry.feature === 'signed-in header')) {
    hints.push(
      'Source starting point: src/app/containers/app-header/app-header.component.html and src/app/components/hmcts-global-header/hmcts-global-header.component.html. Confirm the target belongs to the header before editing.'
    );
  }
  if (includeSourceHints && targets.length) {
    hints.push(`Start near: ${targets.join(', ')}.`);
  }

  if (options.sourceHintsOnly) {
    return hints.filter((hint) => /^(Source starting point|Start near):/.test(hint));
  }
  return hints.length ? hints : ['Open the highlighted issue report and start with the listed DOM target or page template.'];
}

function buildTestEvidenceNavigation(navigation) {
  const currentTitle = navigation?.currentTitle ?? '';
  const previousTitle = navigation?.previousTitle ?? '';
  const nextTitle = navigation?.nextTitle ?? '';
  const position = navigation?.position ?? '';

  return `
    <div class="odhin-a11y-test-nav" aria-label="Accessibility finding navigation">
      <button type="button" data-odhin-a11y-back-title="${escapeAttribute(currentTitle)}">Back to test list</button>
      <button type="button" data-odhin-a11y-open-title="${escapeAttribute(previousTitle)}"${previousTitle ? '' : ' disabled'}>Previous finding</button>
      <button type="button" data-odhin-a11y-open-title="${escapeAttribute(nextTitle)}"${nextTitle ? '' : ' disabled'}>Next finding</button>
      ${position ? `<span>${escapeHtml(position)}</span>` : ''}
    </div>
  `;
}

function buildAccessibilityModalNavigationScript() {
  return `
    <script id="odhin-a11y-modal-nav-script">
      (function() {
        if (window.__odhinA11yModalNavigation) {
          return;
        }
        window.__odhinA11yModalNavigation = true;

        function normalize(text) {
          return String(text || '').replace(/\\s+/g, ' ').trim();
        }

        function rowForTitle(title) {
          var wantedTitle = normalize(title);
          if (!wantedTitle) {
            return null;
          }
          return Array.prototype.find.call(document.querySelectorAll('#test-list-table tbody tr'), function(row) {
            var titleCell = row.querySelector('td');
            return normalize(titleCell && titleCell.textContent) === wantedTitle;
          }) || null;
        }

        function closeCurrentModal(button) {
          var modal = button.closest('.modal');
          if (!modal) {
            return;
          }
          if (window.bootstrap && window.bootstrap.Modal) {
            window.bootstrap.Modal.getOrCreateInstance(modal).hide();
            return;
          }
          var closeButton = modal.querySelector('[data-bs-dismiss="modal"], [data-dismiss="modal"], .close-btn');
          if (closeButton) {
            closeButton.click();
          }
        }

        function focusRow(row) {
          if (!row) {
            return;
          }
          row.scrollIntoView({ block: 'center' });
          row.classList.add('odhin-a11y-row-focus');
          window.setTimeout(function() {
            row.classList.remove('odhin-a11y-row-focus');
          }, 1400);
        }

        document.addEventListener('click', function(event) {
          var button = event.target.closest('[data-odhin-a11y-back-title], [data-odhin-a11y-open-title]');
          if (!button) {
            return;
          }
          event.preventDefault();

          var nextTitle = button.getAttribute('data-odhin-a11y-open-title');
          var backTitle = button.getAttribute('data-odhin-a11y-back-title');
          var row = rowForTitle(nextTitle || backTitle);
          closeCurrentModal(button);

          window.setTimeout(function() {
            focusRow(row);
            if (nextTitle && row) {
              row.click();
            }
          }, 180);
        });
      })();
    </script>
  `;
}

function buildTestEvidencePanel(entries, navigation = {}) {
  const normalizedEntries = normalizeEvidenceEntries(entries);
  const firstEntry = normalizedEntries[0];
  const issueEntries = normalizedEntries.some((entry) => entry.engine !== 'summary')
    ? normalizedEntries.filter((entry) => entry.engine !== 'summary')
    : normalizedEntries;
  const engineSummaries = issueEntries
    .map((entry) => {
      const ruleSummary =
        entry.rules.length > 0 ? uniqueValues(entry.rules).join(', ') : entry.summary || `${engineLabel(entry.engine)} evidence`;
      return `<li><strong>${escapeHtml(issueLabel(entry.engine, entry.violationCount))}:</strong> ${escapeHtml(ruleSummary)}</li>`;
    })
    .join('');
  const targetSummary =
    uniqueValues(issueEntries.flatMap((entry) => entry.targets))
      .slice(0, 8)
      .join(', ') || 'No DOM target recorded';
  const hintItems = buildDeveloperHint(issueEntries)
    .map((hint) => `<li>${escapeHtml(hint)}</li>`)
    .join('');
  const links = normalizedEntries
    .map((entry) => {
      const screenshotLink = entry.screenshotFileName
        ? `<a href="${escapeAttribute(`./accessibility-evidence/${entry.screenshotFileName}`)}"${evidenceLinkAttributes}>Open screenshot</a>`
        : '';
      const jsonLink = entry.jsonFileName
        ? `<a href="${escapeAttribute(`./accessibility-evidence/${entry.jsonFileName}`)}"${evidenceLinkAttributes}>Open ${escapeHtml(jsonLinkLabel(entry.engine))}</a>`
        : '';
      const nativeReportLink = entry.reportFileName
        ? `<a href="${escapeAttribute(`./accessibility-evidence/${entry.reportFileName}`)}"${evidenceLinkAttributes}>Open native Lighthouse HTML</a>`
        : '';

      return `
        <p><strong>${escapeHtml(engineLabel(entry.engine))} evidence:</strong> ${escapeHtml(entry.status || 'not recorded')}</p>
        <p>${escapeHtml(
          Object.entries(entry.context ?? {})
            .map(([key, value]) => `${key}: ${value}`)
            .join(' / ')
        )}</p>
        <p>${escapeHtml(entry.summary)}</p>
        <a href="${escapeAttribute(`./accessibility-evidence/${entry.htmlFileName}`)}"${evidenceLinkAttributes}>Open highlighted issue report</a>
        ${nativeReportLink}
        ${screenshotLink}
        ${jsonLink}
      `;
    })
    .join('');

  if (!firstEntry) {
    return '';
  }

  const marker = uniqueValues(normalizedEntries.map((entry) => entry.htmlFileName)).join('|');

  return `
    <div class="odhin-a11y-test-evidence" data-a11y-test-evidence-link="${escapeAttribute(marker)}">
      <h2>Accessibility findings for this test</h2>
      ${buildTestEvidenceNavigation(navigation)}
      <p><strong>Pipeline non-blocking:</strong> Playwright can mark this test red, but the accessibility wrapper exits successfully unless <code>A11Y_STRICT</code> is enabled.</p>
      <h3>Grouped findings (not defect counts)</h3>
      <ul>${engineSummaries}</ul>
      <p><strong>DOM target(s):</strong> <code>${escapeHtml(targetSummary)}</code></p>
      <h3>Developer hints</h3>
      <ul>${hintItems}</ul>
      ${links}
    </div>
  `;
}

function issueEntriesOnly(entries) {
  const normalizedEntries = normalizeEvidenceEntries(entries);
  if (!normalizedEntries.some((entry) => entry.engine !== 'summary')) return normalizedEntries;
  return normalizedEntries.flatMap((entry) => {
    if (entry.engine !== 'summary') return [entry];
    // These failures have no engine detail entry; keep them alongside scanner findings.
    const rules = entry.rules.filter(
      (rule) => rule.startsWith('behavior:') || rule.endsWith(':engine-execution') || rule === 'page-state-reachability'
    );
    return rules.length ? [{ ...entry, rules, violationCount: rules.length }] : [];
  });
}

function ruleCountsByEngine(entries) {
  const counts = new Map();
  issueEntriesOnly(entries).forEach((entry) => {
    uniqueValues(entry.rules).forEach((rule) => {
      const key = `${entry.engine}:${rule}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  });
  return counts;
}

function buildIssueGroupsText(entries, globalRuleCounts) {
  return issueEntriesOnly(entries)
    .map((entry) => {
      const rules = uniqueValues(entry.rules);
      const ruleText =
        rules.length > 0
          ? rules
              .map(
                (rule) =>
                  `${rule}${globalRuleCounts.get(`${entry.engine}:${rule}`) ? ` (${globalRuleCounts.get(`${entry.engine}:${rule}`)})` : ''}`
              )
              .join(', ')
          : entry.summary || 'no rule recorded';
      return `<div><strong>${escapeHtml(engineLabel(entry.engine))}:</strong> ${escapeHtml(ruleText)}</div>`;
    })
    .join('');
}

function ruleIssueKeys(entries) {
  return issueEntriesOnly(entries).flatMap((entry) =>
    uniqueValues(entry.rules).map((rule) => ({ engine: entry.engine, rule, key: `${entry.engine}:${rule}` }))
  );
}

function ruleLabel(rule) {
  return rule.split(':').pop();
}

function rulePriority(rule) {
  const label = ruleLabel(rule);
  const priority = [
    'skip-link',
    'main-landmark',
    'h1-count',
    'error-summary-target',
    'error-title-prefix',
    'fieldset-legend',
    'label',
    'link-name',
  ].indexOf(label);
  return priority === -1 ? 99 : priority;
}

function buildFixHintText(entries, globalRuleCounts = new Map()) {
  const issueEntries = issueEntriesOnly(entries);
  const rules = [];
  ruleIssueKeys(issueEntries)
    .sort(
      (left, right) =>
        (globalRuleCounts.get(right.key) ?? 0) - (globalRuleCounts.get(left.key) ?? 0) ||
        rulePriority(left.rule) - rulePriority(right.rule)
    )
    .forEach((item) => {
      if (!rules.some((rule) => ruleLabel(rule.rule) === ruleLabel(item.rule))) {
        rules.push(item);
      }
    });
  const primaryRule = rules[0]?.rule;
  const primaryHint =
    buildDeveloperHint(primaryRule ? issueEntries.map((entry) => ({ ...entry, rules: [primaryRule] })) : issueEntries)[0] ?? '';
  const secondaryRules = uniqueValues(rules.slice(1).map((item) => ruleLabel(item.rule))).slice(0, 4);

  return [primaryHint, secondaryRules.length ? `Also: ${secondaryRules.join(', ')}.` : ''].filter(Boolean).join(' ');
}

function buildIssueSummaryBlock(evidenceEntries) {
  const byRule = new Map();
  issueEntriesOnly(evidenceEntries).forEach((entry) => {
    uniqueValues(entry.rules).forEach((rule) => {
      const key = `${entry.engine}:${rule}`;
      const current = byRule.get(key) ?? { engine: entry.engine, rule, testTitles: new Set(), entries: [] };
      current.testTitles.add(entry.testTitle);
      current.entries.push({ ...entry, rules: [rule] });
      byRule.set(key, current);
    });
  });

  const rows = Array.from(byRule.values())
    .sort(
      (left, right) =>
        right.testTitles.size - left.testTitles.size ||
        engineSortOrder(left.engine) - engineSortOrder(right.engine) ||
        left.rule.localeCompare(right.rule)
    )
    .map((item) => {
      const screens = item.testTitles.size;
      const likelyFix = screens > 1 ? 'Likely shared component/app-shell fix' : 'Likely page-specific fix';
      return `
        <tr>
          <td><strong>${escapeHtml(engineLabel(item.engine))}</strong>: ${escapeHtml(item.rule)}</td>
          <td>${screens}</td>
          <td>${escapeHtml(likelyFix)}</td>
          <td>${escapeHtml(buildFixHintText(item.entries))}</td>
        </tr>
      `;
    })
    .join('');

  if (!rows) {
    return '';
  }

  return `
    <section class="odhin-a11y-issue-summary">
      <h2>Grouped signals (not unique defects or a conformance score)</h2>
      <table class="table table-sm">
        <thead>
          <tr>
            <th>Issue group</th>
            <th>Screens</th>
            <th>Fix scope</th>
            <th>Fix hint</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  `;
}

function injectAccessibilityIssueSummary(root, evidenceEntries) {
  const table = root.querySelector('#test-list-table');
  if (!table || root.querySelector('.odhin-a11y-issue-summary')) {
    return false;
  }

  const summaryHtml = buildIssueSummaryBlock(evidenceEntries);
  if (!summaryHtml) {
    return false;
  }

  table.parentNode.insertAdjacentHTML(
    'beforebegin',
    `<details class="odhin-a11y-summary-disclosure"><summary>Accessibility issue groups</summary>${summaryHtml}</details>`
  );
  return true;
}

function buildIssueFilterBlock(evidenceEntries) {
  const byRule = new Map();
  issueEntriesOnly(evidenceEntries).forEach((entry) => {
    uniqueValues(entry.rules).forEach((rule) => {
      const label = ruleLabel(rule);
      const item = byRule.get(label) ?? { label, screens: new Set() };
      item.screens.add(entry.testTitle);
      byRule.set(label, item);
    });
  });

  const buttons = Array.from(byRule.values())
    .sort((left, right) => right.screens.size - left.screens.size || left.label.localeCompare(right.label))
    .slice(0, 12)
    .map(
      (item) =>
        `<button type="button" data-a11y-issue-filter="${escapeAttribute(item.label)}">${escapeHtml(item.label)} (${item.screens.size})</button>`
    )
    .join('');

  if (!buttons) {
    return '';
  }

  return `
    <div class="odhin-a11y-filter-bar">
      <strong>Quick filters:</strong>
      <button type="button" data-a11y-issue-filter="">All</button>
      ${buttons}
    </div>
    <script id="odhin-a11y-filter-script">
      document.querySelectorAll('[data-a11y-issue-filter]').forEach(function(button) {
        button.addEventListener('click', function() {
          var value = button.getAttribute('data-a11y-issue-filter') || '';
          if (window.jQuery && jQuery.fn && jQuery.fn.DataTable && jQuery.fn.dataTable.isDataTable('#test-list-table')) {
            var table = jQuery('#test-list-table').DataTable();
            var issueColumnIndex = jQuery('#test-list-table thead th.odhin-a11y-issues-header').first().index();
            if (issueColumnIndex >= 0) {
              table.column(issueColumnIndex).search(value).draw();
            } else {
              table.search(value).draw();
            }
            return;
          }
          document.querySelectorAll('#test-list-table tbody tr').forEach(function(row) {
            var issueCell = row.querySelector('.odhin-a11y-table-issues');
            var ruleText = issueCell ? issueCell.getAttribute('data-a11y-issue-rules') || issueCell.textContent : '';
            row.style.display = !value || ruleText.indexOf(value) !== -1 ? '' : 'none';
          });
        });
      });
    </script>
  `;
}

function injectAccessibilityIssueFilters(root, evidenceEntries) {
  const table = root.querySelector('#test-list-table');
  if (!table || root.querySelector('.odhin-a11y-filter-bar')) {
    return false;
  }

  const filterHtml = buildIssueFilterBlock(evidenceEntries);
  if (!filterHtml) {
    return false;
  }

  table.parentNode.insertAdjacentHTML('beforebegin', filterHtml);
  return true;
}

function removeAccessibilityTableEnhancements(root) {
  root
    .querySelectorAll(
      '.odhin-a11y-summary-disclosure, .odhin-a11y-issue-summary, .odhin-a11y-filter-bar, #odhin-a11y-filter-script'
    )
    .forEach((node) => node.remove());
  root
    .querySelectorAll('th.odhin-a11y-issues-header, td.odhin-a11y-table-issues, td.odhin-a11y-table-hint')
    .forEach((node) => node.remove());
}

function injectAccessibilityIssueColumns(root, evidenceEntries) {
  const normalizedEntries = normalizeEvidenceEntries(evidenceEntries);
  if (!normalizedEntries.length) {
    return 0;
  }

  const table = root.querySelector('#test-list-table');
  if (!table || table.querySelector('th.odhin-a11y-issues-header')) {
    return 0;
  }

  const headerRow = table.querySelector('thead tr');
  const headerCells = headerRow?.querySelectorAll('th') ?? [];
  const statusHeader = headerCells[1];
  if (!statusHeader) {
    return 0;
  }
  statusHeader.insertAdjacentHTML(
    'afterend',
    '<th class="odhin-a11y-issues-header">Issue groups</th><th class="odhin-a11y-issues-header">Fix hint</th>'
  );

  const entriesByTitle = new Map();
  normalizedEntries.forEach((entry) => {
    const entries = entriesByTitle.get(entry.testTitle) ?? [];
    entries.push(entry);
    entriesByTitle.set(entry.testTitle, entries);
  });

  const globalRuleCounts = ruleCountsByEngine(normalizedEntries);
  let updatedRows = 0;
  table.querySelectorAll('tbody tr').forEach((row) => {
    const cells = row.querySelectorAll('td');
    const title = cells[0]?.text.trim();
    const statusCell = cells[1];
    if (!title || !statusCell) {
      return;
    }
    const entries = entriesByTitle.get(title) ?? [];
    const issueGroups = entries.length ? buildIssueGroupsText(entries, globalRuleCounts) : '';
    const issueRules = uniqueValues(ruleIssueKeys(entries).map((item) => ruleLabel(item.rule))).join(' ');
    const fixHint = entries.length ? buildFixHintText(entries, globalRuleCounts) : '';
    statusCell.insertAdjacentHTML(
      'afterend',
      `<td class="odhin-a11y-table-issues" data-a11y-issue-rules="${escapeAttribute(issueRules)}">${issueGroups}</td><td class="odhin-a11y-table-hint">${escapeHtml(fixHint)}</td>`
    );
    updatedRows += 1;
  });

  return updatedRows;
}

function injectAccessibilityEvidenceIntoTestModals(root, evidenceEntries) {
  const normalizedEntries = normalizeEvidenceEntries(evidenceEntries);
  if (!normalizedEntries.length) {
    return 0;
  }

  let injectedCount = 0;
  const modalContents = root.querySelectorAll('.modal-content');
  root.querySelectorAll('.odhin-a11y-test-evidence').forEach((node) => node.remove());
  root.querySelectorAll('#odhin-a11y-modal-nav-script').forEach((node) => node.remove());
  const entriesByTestTitle = new Map();
  normalizedEntries.forEach((entry) => {
    const entries = entriesByTestTitle.get(entry.testTitle) ?? [];
    entries.push(entry);
    entriesByTestTitle.set(entry.testTitle, entries);
  });
  const testTitles = Array.from(entriesByTestTitle.keys());

  entriesByTestTitle.forEach((entries, testTitle) => {
    const matchingModal = modalContents.find(
      (modalContent) => modalContent.querySelector('.header-col-center')?.text.trim() === testTitle
    );
    const modalBody = matchingModal?.querySelector('.modal-body.odhin-bg-2');
    if (!modalBody) {
      return;
    }

    const currentIndex = testTitles.indexOf(testTitle);
    modalBody.insertAdjacentHTML(
      'afterbegin',
      buildTestEvidencePanel(entries, {
        currentTitle: testTitle,
        previousTitle: currentIndex > 0 ? testTitles[currentIndex - 1] : '',
        nextTitle: currentIndex >= 0 && currentIndex < testTitles.length - 1 ? testTitles[currentIndex + 1] : '',
        position: currentIndex >= 0 ? `${currentIndex + 1} of ${testTitles.length} accessibility findings` : '',
      })
    );
    injectedCount += 1;
  });

  if (injectedCount > 0) {
    const body = root.querySelector('body');
    body?.insertAdjacentHTML('beforeend', buildAccessibilityModalNavigationScript());
  }

  return injectedCount;
}

function replaceDashboardBlock(root, title, replacementHtml) {
  const block = root
    .querySelectorAll('.dashboard-block')
    .find((candidate) => candidate.querySelector('.info-box-header')?.text.trim() === title);

  if (!block) {
    return false;
  }

  block.replaceWith(parse(replacementHtml));
  return true;
}

function removeDuplicateFeatureStatusBlock(root) {
  const featureStatusBlocks = root
    .querySelectorAll('.dashboard-block')
    .filter((candidate) => candidate.querySelector('.info-box-header')?.text.trim() === 'Status by feature');

  featureStatusBlocks.forEach((candidate) => candidate.remove());
}

function removeLegacyFileChartInitializer(scriptContent) {
  return String(scriptContent)
    .replace(
      /\s*(?:let|const|var)\s+ctxFile\s*=\s*document\.getElementById\('chart-file'\)\.getContext\('2d'\);\s*(?:let|const|var)\s+chartFile\s*=\s*new\s+Chart\(ctxFile,\s*\{[\s\S]*?\}\s*\);\s*/g,
      '\n'
    )
    .replace(/\n{3,}/g, '\n\n');
}

function stripLegacyFileChartArtifacts(root) {
  root.querySelectorAll('#chart-file').forEach((node) => node.remove());
  root.querySelectorAll('script').forEach((scriptNode) => {
    const currentContent = scriptNode.innerHTML;
    const nextContent = removeLegacyFileChartInitializer(currentContent);
    if (nextContent !== currentContent) {
      scriptNode.set_content(nextContent);
    }
  });
}

function normalizeFailureMetadata(testMetadata) {
  const grouped = new Map();
  (Array.isArray(testMetadata) ? testMetadata : []).forEach((entry) => {
    if (!entry || typeof entry !== 'object') {
      return;
    }
    const target = typeof entry.target === 'string' ? entry.target : '';
    const identity = redactText(entry.testId || target.replace(/-\d+$/, '') || target || 'unknown');
    const attempts = grouped.get(identity) ?? [];
    attempts.push(entry);
    grouped.set(identity, attempts);
  });

  return Array.from(grouped.values())
    .flatMap((attempts) => {
      const orderedAttempts = [...attempts].sort((left, right) => Number(left.retry ?? 0) - Number(right.retry ?? 0));
      const finalAttempt = orderedAttempts.at(-1);
      const finalStatus = finalAttempt?.status || finalAttempt?.failure?.status || 'failed';
      if (!['failed', 'timedOut', 'interrupted'].includes(finalStatus)) {
        return [];
      }
      return orderedAttempts.filter((entry) => entry?.failure && typeof entry.failure === 'object');
    })
    .map((entry) => {
      const failure = entry.failure;
      const nextChecks = Array.isArray(failure.nextChecks) ? failure.nextChecks.map(redactText).slice(0, 3) : [];
      const target = typeof entry.target === 'string' && /^#[A-Za-z0-9_-]+$/.test(entry.target) ? entry.target : '';
      return {
        target,
        title: redactText(failure.title || 'Unnamed test'),
        file: redactText(failure.file || 'unknown file'),
        line: Number.isInteger(failure.line) ? failure.line : null,
        column: Number.isInteger(failure.column) ? failure.column : null,
        project: redactText(failure.project || 'unknown'),
        retry: Number.isInteger(Number(failure.retry)) ? Number(failure.retry) : 0,
        status: redactText(failure.status || 'failed'),
        classification: redactText(failure.classification || 'UNKNOWN'),
        confidence: redactText(failure.confidence || 'observed'),
        source: redactText(failure.source || 'unconfirmed'),
        failureLocation: redactText(failure.failureLocation || ''),
        phase: redactText(failure.phase || ''),
        actionableError: redactText(failure.actionableError || 'No actionable error captured'),
        hypothesis: redactText(failure.hypothesis || 'No hypothesis recorded'),
        nextChecks: nextChecks.length ? nextChecks : ['Open the trace and raw Playwright error before changing the test.'],
      };
    })
    .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.retry - right.retry);
}

function renderFailureTriageBlock(failures, target = '') {
  if (!failures.length) {
    return '';
  }

  const rows = failures
    .map((failure) => {
      const location = `${failure.file}${failure.line ? `:${failure.line}${failure.column ? `:${failure.column}` : ''}` : ''}`;
      const checks = failure.nextChecks.map((check) => `<li>${escapeHtml(check)}</li>`).join('');
      const hypothesis = `<div><strong>Hypothesis (not confirmed):</strong> ${escapeHtml(failure.hypothesis)}</div>`;
      const failureLocation = failure.failureLocation
        ? `<br><small>Failure action: ${escapeHtml(failure.failureLocation)}</small>`
        : '';
      return `<tr><td><span class="odhin-failure-observed">${escapeHtml(failure.classification)}</span><br><small>${escapeHtml(failure.confidence)} signal</small></td><td>${escapeHtml(failure.title)}<br><small>${escapeHtml(failure.status)} · retry ${failure.retry} · ${escapeHtml(failure.project)}</small></td><td>${escapeHtml(location)}<br><small>${escapeHtml(failure.phase || failure.source)}</small>${failureLocation}</td><td>${escapeHtml(failure.actionableError)}<br>${hypothesis}</td><td><ul class="odhin-failure-next-checks">${checks}</ul></td></tr>`;
    })
    .join('');

  const suffix = target ? target.slice(1) : 'report';
  const blockId = `odhin-failure-triage-${suffix}`;
  return `<details class="mt-3 mb-3 odhin-thin-border odhin-failure-triage" id="${escapeAttribute(blockId)}" open><summary class="info-box-header">Failed test triage</summary><p class="odhin-failure-triage-note">Observed signals are evidence for investigation, not confirmed root causes. Retry attempts are shown separately inside the failed test attempt.</p><div class="odhin-table table-responsive"><table class="table table-sm mb-0"><thead><tr><th>Observed signal</th><th>Test / attempt</th><th>Source</th><th>Actionable error</th><th>Next checks</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

function buildFailureTriageBlock(testMetadata = [], target = '') {
  return renderFailureTriageBlock(
    normalizeFailureMetadata(testMetadata).filter((failure) => !target || failure.target === target),
    target
  );
}

function injectFailureTriage(root, testMetadata) {
  const failuresByTarget = new Map();
  normalizeFailureMetadata(testMetadata).forEach((failure) => {
    if (!failure.target) {
      return;
    }
    const failures = failuresByTarget.get(failure.target) ?? [];
    failures.push(failure);
    failuresByTarget.set(failure.target, failures);
  });

  if (!failuresByTarget.size) {
    return;
  }

  root.querySelectorAll('.odhin-failure-triage').forEach((node) => node.remove());
  failuresByTarget.forEach((failures, target) => {
    const modal = root.querySelector(target);
    const host = modal?.querySelector('.modal-content') ?? modal;
    const block = renderFailureTriageBlock(failures, target);
    if (host && block) {
      host.insertAdjacentHTML('afterbegin', block);
    }
  });
}

function defaultTestListRowsPerPage(html) {
  return String(html)
    .replace(
      /\$\("#test-list-table"\)\.DataTable\(\{pageLength:100,lengthMenu:\[10,25,50,100\]\}\)/g,
      '$("#test-list-table").DataTable({pageLength:100,lengthMenu:[10,25,50,100],stateSave:true,stateDuration:-1})'
    )
    .replace(
      /\$\('#test-list-table'\)\.DataTable\(\{pageLength:100,lengthMenu:\[10,25,50,100\]\}\)/g,
      "$('#test-list-table').DataTable({pageLength:100,lengthMenu:[10,25,50,100],stateSave:true,stateDuration:-1})"
    )
    .replace(
      /\$\("#test-list-table"\)\.DataTable\(\{\}\)/g,
      '$("#test-list-table").DataTable({pageLength:100,lengthMenu:[10,25,50,100],stateSave:true,stateDuration:-1})'
    )
    .replace(
      /\$\('#test-list-table'\)\.DataTable\(\{\}\)/g,
      "$('#test-list-table').DataTable({pageLength:100,lengthMenu:[10,25,50,100],stateSave:true,stateDuration:-1})"
    );
}

function enhanceDashboardHtml(
  html,
  featureStats,
  evidenceEntries = [],
  perfettoFiles = [],
  perfettoHrefPrefix = '../test-results',
  testMetadata = [],
  apiInventory = { endpoints: [], logFiles: 0 }
) {
  const htmlWithDefaultTestRows = defaultTestListRowsPerPage(html);
  const normalizedStats = normalizeFeatureStats(featureStats);
  const normalizedEvidenceEntries = normalizeEvidenceEntries(evidenceEntries);
  const root = parse(htmlWithDefaultTestRows);
  removePresentationArtifacts(root);
  injectEnhancerStyles(root);
  removeDashboardAccessibilityEvidence(root);
  removeAccessibilityTableEnhancements(root);

  if (normalizedStats.length) {
    const overview = root.querySelector('#odhin-feature-summary');
    if (overview) overview.replaceWith(parse(buildFeatureOverviewBlock(normalizedStats)));
    else replaceDashboardBlock(root, 'Files Summary', buildFeatureOverviewBlock(normalizedStats));
    removeDuplicateFeatureStatusBlock(root);
    stripLegacyFileChartArtifacts(root);
  }

  injectAccessibilityEvidenceIntoTestModals(root, normalizedEvidenceEntries);
  injectAccessibilityIssueSummary(root, normalizedEvidenceEntries);
  injectAccessibilityIssueFilters(root, normalizedEvidenceEntries);
  injectAccessibilityIssueColumns(root, normalizedEvidenceEntries);
  injectAccessibilityWorkspace(
    root,
    normalizedEvidenceEntries,
    buildIssueSummaryBlock(normalizedEvidenceEntries),
    buildDeveloperHint
  );
  injectFailureTriage(root, testMetadata);
  injectNodeApiInventory(root, apiInventory);
  if (perfettoFiles.length) injectPerfettoTab(root, perfettoFiles, perfettoHrefPrefix);

  applyPresentation(root, testMetadata);
  return root.toString();
}

function injectPerfettoTab(root, perfettoFiles, perfettoHrefPrefix = '../test-results') {
  root.querySelector('#odhin-perfetto-link')?.remove();
  root.querySelector('#TabPerfetto')?.remove();
  root.querySelector('.main-tablinks[onclick*="TabPerfetto"]')?.remove();

  const links = perfettoFiles
    .map(
      (fileName) =>
        `<div class="perfetto-file"><strong>${escapeHtml(fileName)}</strong><a href="${escapeAttribute(perfettoHrefPrefix)}/${encodeURIComponent(fileName)}" download="${escapeAttribute(fileName)}">Download JSON</a><button type="button" class="perfetto-open">Open in Perfetto ↗</button><span class="perfetto-status" role="status"></span></div>`
    )
    .join('');
  root
    .querySelector('.tab')
    ?.insertAdjacentHTML(
      'beforeend',
      `<button class="main-tablinks" onclick="openMainTab(event, 'TabPerfetto')">Perfetto Results</button>`
    );
  root
    .querySelector('body')
    ?.insertAdjacentHTML(
      'beforeend',
      `<div id="TabPerfetto" style="display: none" class="main-tabcontent"><div class="container-fluid text-center mt-3 mb-5"><div class="row ms-3 me-3"><div class="col-12"><div class="mt-3 mb-3 odhin-thin-border dashboard-block"><div class="info-box-header">Perfetto Results</div><p class="text-secondary-emphasis small mb-3 ps-4">Suite timeline with test names and statuses.</p><div id="odhin-perfetto-link">${links}</div></div></div></div></div></div>`
    );
}

function readAccessibilityEvidenceEntries(outputFolder, warnings = []) {
  const evidenceDir = path.join(outputFolder, 'accessibility-evidence');
  if (!fs.existsSync(evidenceDir) || !fs.lstatSync(evidenceDir).isDirectory()) {
    return [];
  }

  const entriesByKey = new Map();

  try {
    const manifestFile = safeEvidenceFile(evidenceDir, 'manifest.json');
    if (!manifestFile) throw new Error('Missing or unsafe manifest');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    const normalized = normalizeEvidenceEntries(manifest);
    if (!Array.isArray(manifest) || normalized.length !== manifest.length)
      warnings.push('Some accessibility manifest entries were invalid; verify scan coverage against the original run.');
    normalized.forEach((entry) => {
      entriesByKey.set(`${entry.testTitle}\u0000${entry.htmlFileName}`, entry);
    });
  } catch {
    warnings.push(
      'The aggregate accessibility manifest was unavailable; verify coverage against per-test evidence and the original run.'
    );
    // Per-test entry files below are the source of truth when parallel workers race on the aggregate manifest.
  }

  fs.readdirSync(evidenceDir)
    .filter((fileName) => fileName.startsWith('manifest-entry-') && fileName.endsWith('.json'))
    .forEach((fileName) => {
      try {
        const entryFile = safeEvidenceFile(evidenceDir, fileName);
        if (!entryFile) throw new Error('Unsafe entry file');
        const normalized = normalizeEvidenceEntries([JSON.parse(fs.readFileSync(entryFile, 'utf8'))]);
        if (!normalized.length) throw new Error('Invalid entry');
        normalized.forEach((entry) => {
          entriesByKey.set(`${entry.testTitle}\u0000${entry.htmlFileName}`, entry);
        });
      } catch {
        warnings.push('Some per-test accessibility evidence could not be read; verify scan coverage before proposing fixes.');
        // Ignore corrupt per-test evidence so one bad entry cannot suppress the full report.
      }
    });

  return resolveAccessibilityStatuses(evidenceDir, Array.from(entriesByKey.values()));
}

function enhanceGeneratedReport(outputFolder, featureStats, testMetadata = [], configuredTestResultsFolder) {
  if (!outputFolder || !fs.existsSync(outputFolder)) {
    return;
  }

  const normalizedStats = normalizeFeatureStats(featureStats);
  const evidenceWarnings = [];
  const evidenceEntries = readAccessibilityEvidenceEntries(outputFolder, evidenceWarnings);
  const remediationPack = writeAccessibilityRemediationPack(outputFolder, evidenceEntries, evidenceWarnings);
  const testResultsFolder = [
    configuredTestResultsFolder,
    path.join(outputFolder, 'test-results'),
    path.join(outputFolder, '..', 'test-results'),
    path.join(outputFolder, '..', '..', 'test-results'),
  ].find((folder) => folder && fs.existsSync(folder));
  const apiInventory = publishNodeApiInventory(outputFolder, readNodeApiInventory(testResultsFolder));
  const perfettoFiles =
    testResultsFolder && fs.existsSync(testResultsFolder)
      ? fs.readdirSync(testResultsFolder).filter((name) => /^perfetto(?:[-_].*)?\.json$/i.test(name))
      : [];
  if (perfettoFiles.length) {
    const publishedPerfettoFolder = path.join(outputFolder, 'perfetto');
    fs.mkdirSync(publishedPerfettoFolder, { recursive: true });
    perfettoFiles.forEach((fileName) => {
      fs.copyFileSync(path.join(testResultsFolder, fileName), path.join(publishedPerfettoFolder, fileName));
    });
  }

  const reportFiles = fs.readdirSync(outputFolder).filter((fileName) => fileName.toLowerCase().endsWith('.html'));

  reportFiles.forEach((fileName) => {
    const filePath = path.join(outputFolder, fileName);
    const currentHtml = fs.readFileSync(filePath, 'utf8');
    const nextHtml = enhanceDashboardHtml(
      currentHtml,
      normalizedStats,
      evidenceEntries,
      perfettoFiles,
      'perfetto',
      testMetadata,
      apiInventory
    );
    if (!remediationPack && !nextHtml.includes('id="odhin-a11y-remediation"')) {
      fs.writeFileSync(filePath, nextHtml, 'utf8');
      return;
    }
    const root = parse(nextHtml);
    root.querySelector('#odhin-a11y-remediation')?.remove();
    if (remediationPack) {
      applyAccessibilitySourceLocations(root, remediationPack.sourceAnalysis);
      root
        .querySelector('.a11y-intro')
        ?.insertAdjacentHTML(
          'afterend',
          `<section id="odhin-a11y-remediation" class="a11y-handoff" aria-labelledby="odhin-a11y-remediation-title"><h2 id="odhin-a11y-remediation-title">Agent handoff</h2><p>Download both files together. Instructions describe the investigation workflow; structured findings contain affected states, evidence references and source ownership.</p><div class="a11y-downloads"><a href="./ACCESSIBILITY_FIX_INSTRUCTIONS.md" download>Download agent instructions (.md)</a><a href="./accessibility-findings.json" download>Download findings and source evidence (.json)</a></div></section>`
        );
      root
        .querySelector('.a11y-intro nav')
        ?.insertAdjacentHTML('beforeend', '<a href="#odhin-a11y-remediation">Agent handoff</a>');
    }
    fs.writeFileSync(filePath, root.toString(), 'utf8');
  });
}

module.exports = {
  createEmptyFeatureStat,
  deriveFeatureName,
  enhanceDashboardHtml,
  enhanceGeneratedReport,
  formatDuration,
  normalizeFeatureStats,
  percentOf,
  __test__: {
    buildFeatureOverviewBlock,
    buildFailureTriageBlock,
    buildIssueSummaryBlock,
    buildAccessibilityEvidenceBlock,
    createEmptyFeatureStat,
    defaultTestListRowsPerPage,
    deriveFeatureName,
    enhanceDashboardHtml,
    formatDuration,
    normalizeFailureMetadata,
    normalizeEvidenceEntries,
    readAccessibilityEvidenceEntries,
    removeLegacyFileChartInitializer,
    normalizeFeatureStats,
    percentOf,
  },
};
