import {
  expectFirstErrorSummaryLinkTargetsInvalidControl,
  expectNarrowViewportReflow,
  expectSkipLinkBypassesToMain,
} from './accessibilityAssertions';
import { attachAtceCoverage } from './atceCoverage';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { AxeResults } from 'axe-core';
import { attachAccessibilityEvidence, runAxeAudit } from './axeEvidence';
import {
  findUnexpectedAxeViolations,
  summarizeAxeViolations,
  type AxeViolationSummary,
  type KnownAxeViolation,
} from './axeKnownViolations';
import type { LighthouseAuditEvidence } from './lighthouseEvidence';
import {
  escapeAttribute,
  escapeHtml,
  sanitiseFileName,
  allowsRawAccessibilityEvidence,
  setAccessibilityEvidenceContext,
  setAccessibilityEvidencePage,
  formatAccessibilityContext,
  type AccessibilityContext,
} from './accessibilityEvidencePublisher';
import {
  attachAccessibilityPageSummaryEvidence,
  attachScreenReaderLikeAccessibilityEvidence,
  captureAccessibilityPageSummaryState,
  collectScreenReaderLikeAccessibilityViolations,
} from './screenReaderLikeAccessibility';
import {
  isAccessibilityCheckFailure,
  runAccessibilityBehaviourChecks,
  type AccessibilityBehaviourCheck,
  type AccessibilityCheckOutcome,
} from './accessibilityChecks';
import {
  DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
  findKnownAccessibilityFinding,
  type KnownAccessibilityFinding,
} from './accessibilityKnownFindings';
import { attachInteractionEvidence } from './interactionEvidence';
import { collectReviewHandover } from './accessibilityReviewHandover';
import { collectKeyboardAccessibilityFindings, KEYBOARD_REVIEW_RULES } from './keyboardAccessibility';
import { collectReflowAccessibilityFindings, REFLOW_REVIEW_RULES } from './reflowAccessibility';
import { collectVisualStateFindings, VISUAL_STATE_REVIEW_RULES } from './visualStatesAccessibility';
import {
  attachWaveLikeAccessibilityEvidence,
  collectWaveLikeAccessibilityViolations,
  type WaveLikeViolation,
} from './waveLikeAccessibility';

export type AccessibilityEngine = 'axe' | 'wave-like' | 'screen-reader' | 'lighthouse' | 'keyboard' | 'reflow' | 'visual-states';

/** Engines supported by suites whose page states stay put while scanned. Reflow requires an explicit request. */
export const INTERACTIVE_ACCESSIBILITY_ENGINES: AccessibilityEngine[] = [
  'axe',
  'wave-like',
  'screen-reader',
  'reflow',
  'visual-states',
  'keyboard',
];

/**
 * Static engines read the page as it was reached. Reflow resizes the viewport, visual states emulate forced colours
 * and move the pointer, and keyboard moves focus and may follow the skip link, so they run after every static engine
 * whatever order a suite lists them in.
 */
const ENGINE_RUN_ORDER: AccessibilityEngine[] = [
  'axe',
  'wave-like',
  'screen-reader',
  'lighthouse',
  'reflow',
  'visual-states',
  'keyboard',
];

export const REQUIRED_PAGE_STATE_ENGINES: AccessibilityEngine[] = ['axe', 'wave-like', 'screen-reader'];

export type { AccessibilityCheckOutcome } from './accessibilityChecks';

export interface AccessibilityAuditOptions {
  context?: AccessibilityContext;
  checks?: AccessibilityBehaviourCheck[];
  checkErrorSummary?: boolean;
  checkSkipLink?: boolean;
  checkNarrowViewport?: boolean;
  defaultEngines: AccessibilityEngine[];
  requiredEngines?: AccessibilityEngine[];
  feature: string;
  pageState: string;
  axeKnownViolations?: KnownAxeViolation[];
  /** Added to `DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS` for the WAVE-like engine and the behavioural checks. */
  knownFindings?: KnownAccessibilityFinding[];
  runLighthouse?: () => Promise<LighthouseAuditEvidence | void>;
  strict?: boolean;
  continueAfterFindings?: boolean;
}

type EngineOutcome = {
  engine: AccessibilityEngine;
  status: 'passed' | 'known-findings' | 'issues-found' | 'needs-review' | 'error';
  issueCount: number;
  reviewCount?: number;
  reviewRules?: string[];
  knownIssueCount?: number;
  unexpectedIssueCount?: number;
  message?: string;
  evidenceFiles?: string[];
  rules: string[];
};

const engineAliases: Record<string, AccessibilityEngine> = {
  axe: 'axe',
  ax: 'axe',
  'wave-like': 'wave-like',
  wave: 'wave-like',
  waveLike: 'wave-like',
  'screen-reader': 'screen-reader',
  screenreader: 'screen-reader',
  screenReader: 'screen-reader',
  sr: 'screen-reader',
  jaws: 'screen-reader',
  nvda: 'screen-reader',
  lighthouse: 'lighthouse',
  keyboard: 'keyboard',
  kbd: 'keyboard',
  reflow: 'reflow',
  zoom: 'reflow',
  'visual-states': 'visual-states',
  states: 'visual-states',
  'forced-colors': 'visual-states',
  hover: 'visual-states',
};

function parseAccessibilityEngineList(rawEngines: string | undefined, allowAll = false): string[] | undefined {
  if (!rawEngines?.trim()) return undefined;
  const names = rawEngines
    .split(',')
    .map((engine) => engine.trim())
    .filter(Boolean);
  const unknownEngines = names.filter(
    (name) => !(allowAll && name === 'all') && !Object.prototype.hasOwnProperty.call(engineAliases, name)
  );
  if (unknownEngines.length > 0) {
    const supportedNames = allowAll ? ['all', ...Object.keys(engineAliases)] : Object.keys(engineAliases);
    throw new Error(
      `Unsupported accessibility engine(s): ${Array.from(new Set(unknownEngines)).join(', ')}. ` +
        `Supported values: ${supportedNames.join(', ')}.`
    );
  }
  return names;
}

function requestedAccessibilityEngines(): string[] | undefined {
  return parseAccessibilityEngineList(process.env.A11Y_ENGINES ?? process.env.PLAYWRIGHT_A11Y_ENGINES, true);
}

function excludedAccessibilityEngines(): AccessibilityEngine[] {
  return (parseAccessibilityEngineList(process.env.A11Y_EXCLUDE_ENGINES) ?? []).map((name) => engineAliases[name]);
}

function requestsReflow(requested: string[] | undefined): boolean {
  return requested?.some((engine) => engineAliases[engine] === 'reflow') ?? false;
}

export function isAccessibilityReflowEnabled(): boolean {
  return requestsReflow(requestedAccessibilityEngines()) && !excludedAccessibilityEngines().includes('reflow');
}

export function resolveAccessibilityEngines(
  defaultEngines: AccessibilityEngine[],
  requiredEngines: AccessibilityEngine[] = []
): AccessibilityEngine[] {
  const requested = requestedAccessibilityEngines();
  const excluded = excludedAccessibilityEngines();
  let selectedEngines = defaultEngines;
  if (requested && !requested.includes('all')) {
    const supportedEngines = new Set(defaultEngines);
    selectedEngines = requested.map((engine) => engineAliases[engine]).filter((engine) => supportedEngines.has(engine));
  }

  const includeReflow = requestsReflow(requested);
  return Array.from(new Set([...selectedEngines, ...requiredEngines])).filter(
    (engine) => (engine !== 'reflow' || includeReflow) && !excluded.includes(engine)
  );
}

export function isAccessibilityStrictMode(): boolean {
  return ['1', 'true', 'yes', 'on'].includes((process.env.A11Y_STRICT ?? '').trim().toLowerCase());
}

export async function auditAccessibilityPage(page: Page, testInfo: TestInfo, options: AccessibilityAuditOptions): Promise<void> {
  const engines = resolveAccessibilityEngines(options.defaultEngines, options.requiredEngines).sort(
    (left, right) => ENGINE_RUN_ORDER.indexOf(left) - ENGINE_RUN_ORDER.indexOf(right)
  );
  const checkNarrowViewport = options.checkNarrowViewport && isAccessibilityReflowEnabled();
  if (engines.length === 0 && !checkNarrowViewport) testInfo.skip(true, 'No accessibility engines selected for this scenario.');
  const strict = options.strict ?? isAccessibilityStrictMode();
  const knownFindings = [...DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS, ...(options.knownFindings ?? [])];
  const outcomes: EngineOutcome[] = [];

  setAccessibilityEvidenceContext(testInfo, options.context);
  setAccessibilityEvidencePage(testInfo, page);
  const errorSummaryFocusedBeforeScan = options.checkErrorSummary
    ? await page
        .locator('.govuk-error-summary, .error-summary')
        .first()
        .evaluate((summary) => summary === document.activeElement || summary.contains(document.activeElement))
        .catch(() => false)
    : false;
  // Engine entries published before this moment belong to an earlier attempt or run.
  const auditStartedAt = new Date().toISOString();
  // Read before engines and checks interact with the page, so the tree is the state that was scanned.
  const handover = await collectReviewHandover(page, allowsRawAccessibilityEvidence(testInfo));
  const runners: Record<AccessibilityEngine, () => Promise<EngineOutcome>> = {
    axe: () => runAxeEngine(page, testInfo, options),
    'wave-like': () => runWaveLikeEngine(page, testInfo, options, knownFindings),
    'screen-reader': () => runScreenReaderLikeEngine(page, testInfo, options),
    lighthouse: () => {
      if (!options.runLighthouse) throw new Error('Lighthouse was requested without an audit runner.');
      return runLighthouseEngine(options.runLighthouse);
    },
    reflow: () => runReflowEngine(page, testInfo, options),
    keyboard: () => runKeyboardEngine(page, testInfo, options),
    'visual-states': () => runVisualStatesEngine(page, testInfo, options),
  };
  for (const engine of engines) {
    try {
      outcomes.push(await runners[engine]());
    } catch (error) {
      outcomes.push({
        engine,
        status: 'error',
        issueCount: 1,
        unexpectedIssueCount: 1,
        message: error instanceof Error ? error.message : String(error),
        rules: ['engine-execution'],
      });
    }
  }
  // Checks may move focus, submit the form or navigate, so the summary describes the audited state captured first.
  const auditedUrl = page.url();
  const auditedState = await captureAccessibilityPageSummaryState(page, {
    feature: options.feature,
    pageState: options.pageState,
    outcomes,
  });
  const errorSummaryChecks = options.checkErrorSummary
    ? [
        {
          name: 'ATCE-3: keyboard error summary to invalid field',
          run: async () => {
            expect(
              errorSummaryFocusedBeforeScan,
              'ATCE-3: invalid submission should focus the error summary before scanning.'
            ).toBe(true);
            await expectFirstErrorSummaryLinkTargetsInvalidControl(page);
          },
        },
      ]
    : [];
  const checks = await runAccessibilityBehaviourChecks(
    page,
    [
      ...errorSummaryChecks,
      ...(options.checkSkipLink && !engines.includes('keyboard')
        ? [{ name: 'keyboard skip link reaches main content', run: () => expectSkipLinkBypassesToMain(page) }]
        : []),
      ...(checkNarrowViewport
        ? [{ name: '320px reflow preserves usable main content', run: () => expectNarrowViewportReflow(page) }]
        : []),
      ...(options.checks ?? []),
    ],
    { auditedUrl, knownFindings }
  );
  const mappedChecks = new Map([
    ['ATCE-3: keyboard error summary to invalid field', 3],
    ['ATCE-12: document language matches selected language', 12],
    ['keyboard skip link reaches main content', 7],
    ['320px reflow preserves usable main content', 13],
  ]);
  await attachAtceCoverage(
    testInfo,
    `${options.feature} / ${options.pageState}`,
    outcomes,
    checks.flatMap(({ name, status }) => {
      const criterion = mappedChecks.get(name);
      return criterion === undefined || (status !== 'passed' && status !== 'failed') ? [] : [{ criterion, name, status }];
    })
  );

  await attachAccessibilityAuditSummary(testInfo, {
    feature: options.feature,
    pageState: options.pageState,
    strict,
    url: auditedUrl,
    outcomes,
    context: options.context,
    checks,
  });
  await attachAccessibilityPageSummaryEvidence(
    page,
    testInfo,
    {
      feature: options.feature,
      pageState: options.pageState,
      strict,
      url: auditedUrl,
      outcomes,
      context: options.context,
      checks,
      handover,
      auditStartedAt,
    },
    auditedState
  );

  const unexpectedIssues = outcomes.filter(
    (outcome) => outcome.status !== 'passed' && (outcome.unexpectedIssueCount ?? outcome.issueCount) > 0
  );
  const assertFindings =
    options.continueAfterFindings && !outcomes.some(({ status }) => status === 'error') ? expect.soft : expect;
  assertFindings(
    [...unexpectedIssues, ...checks.filter(isAccessibilityCheckFailure)],
    [
      `Accessibility issue(s) found for ${options.feature}: ${options.pageState}.`,
      strict
        ? 'A11Y_STRICT is enabled, so the test and wrapper command are blocking.'
        : 'A11Y_STRICT is disabled, so Playwright marks this test red but the accessibility wrapper keeps Jenkins non-blocking.',
      `Audited URL: ${auditedUrl}`,
      `Current URL: ${page.url()}`,
      JSON.stringify(outcomes, null, 2),
    ].join('\n')
  ).toEqual([]);
}

async function runAxeEngine(page: Page, testInfo: TestInfo, options: AccessibilityAuditOptions): Promise<EngineOutcome> {
  const results = await runAxeAudit(page);
  const outcome = summarizeAxeOutcome(results, options.axeKnownViolations ?? []);
  await attachAccessibilityEvidence(page, testInfo, results, `${evidencePrefix(options)}-axe`, {
    engine: 'axe',
    feature: options.feature,
    pageState: options.pageState,
    status: outcome.status,
  });
  return outcome;
}

/**
 * Violations tagged only `best-practice` (the structural rules added to the run) are not WCAG failures on their
 * own, and several overlap the WAVE-like structure rules, so they are counted for review rather than as issues.
 */
const isBestPracticeOnly = (violation: { tags?: string[] }): boolean =>
  Boolean(violation.tags?.includes('best-practice')) && !violation.tags?.some((tag) => /^wcag/.test(tag));

export function summarizeAxeOutcome(results: AxeResults, knownViolations: KnownAxeViolation[] = []): EngineOutcome {
  const bestPractice = results.violations.filter(isBestPracticeOnly);
  const review = [...(results.incomplete ?? []), ...bestPractice];
  const summary = summarizeAxeViolations(results.violations.filter((violation) => !isBestPracticeOnly(violation)));
  const unexpected = findUnexpectedAxeViolations(summary, knownViolations);
  const knownIssueCount = countKnownAxeIssues(summary, unexpected);

  return {
    engine: 'axe',
    status:
      unexpected.length > 0
        ? 'issues-found'
        : knownIssueCount > 0
          ? 'known-findings'
          : review.length > 0
            ? 'needs-review'
            : 'passed',
    reviewCount: review.reduce((count, result) => count + result.nodes.length, 0),
    reviewRules: review.map((result) => result.id),
    issueCount: summary.reduce((count, violation) => count + violation.nodeCount, 0),
    knownIssueCount,
    unexpectedIssueCount: unexpected.reduce((count, violation) => count + violation.nodeCount, 0),
    rules: summary.map((violation) => violation.id),
  };
}

async function runWaveLikeEngine(
  page: Page,
  testInfo: TestInfo,
  options: AccessibilityAuditOptions,
  knownFindings: KnownAccessibilityFinding[]
): Promise<EngineOutcome> {
  const violations = markKnownWaveLikeViolations(await collectWaveLikeAccessibilityViolations(page), knownFindings);
  await attachWaveLikeAccessibilityEvidence(page, testInfo, violations, `${evidencePrefix(options)}-wave-like`, {
    engine: 'wave-like',
    feature: options.feature,
    pageState: options.pageState,
  });

  return summarizeWaveLikeOutcome(violations);
}

/** Errors that match an active known finding keep their place in the evidence, labelled with the reason. */
export function markKnownWaveLikeViolations(
  violations: WaveLikeViolation[],
  knownFindings: KnownAccessibilityFinding[],
  today: Date = new Date()
): WaveLikeViolation[] {
  return violations.map((violation) => {
    if (violation.level === 'alert') return violation;
    const known = findKnownAccessibilityFinding('wave-like', violation, knownFindings, today);
    return known ? { ...violation, knownFinding: { reason: known.reason, reviewBy: known.reviewBy } } : violation;
  });
}

/**
 * Alerts are heuristics for a person to judge, so they are counted for review and do not fail the engine. Errors
 * marked as known findings are counted as known and do not fail it either.
 */
export function summarizeWaveLikeOutcome(
  violations: Array<{ rule: string; level?: 'error' | 'alert'; knownFinding?: unknown }>
): EngineOutcome {
  const errors = violations.filter((violation) => violation.level !== 'alert');
  const alerts = violations.filter((violation) => violation.level === 'alert');
  const unexpected = errors.filter((violation) => !violation.knownFinding);
  const knownIssueCount = errors.length - unexpected.length;
  return {
    engine: 'wave-like',
    status:
      unexpected.length > 0
        ? 'issues-found'
        : knownIssueCount > 0
          ? 'known-findings'
          : alerts.length > 0
            ? 'needs-review'
            : 'passed',
    issueCount: errors.length,
    knownIssueCount,
    unexpectedIssueCount: unexpected.length,
    reviewCount: alerts.length,
    reviewRules: Array.from(new Set(alerts.map((alert) => alert.rule))),
    rules: Array.from(new Set(errors.map((violation) => violation.rule))),
  };
}

async function runReflowEngine(page: Page, testInfo: TestInfo, options: AccessibilityAuditOptions): Promise<EngineOutcome> {
  const evidence = await collectReflowAccessibilityFindings(page);
  await attachInteractionEvidence(testInfo, {
    engine: 'reflow',
    attachmentPrefix: `${evidencePrefix(options)}-reflow`,
    feature: options.feature,
    pageState: options.pageState,
    url: evidence.url,
    findings: evidence.findings,
    details: {
      originalViewport: evidence.originalViewport,
      measurements: evidence.measurements,
      resizeText: evidence.resizeText,
    },
    reviewRules: REFLOW_REVIEW_RULES,
  });
  return findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES);
}

async function runKeyboardEngine(page: Page, testInfo: TestInfo, options: AccessibilityAuditOptions): Promise<EngineOutcome> {
  const evidence = await collectKeyboardAccessibilityFindings(page);
  await attachInteractionEvidence(testInfo, {
    engine: 'keyboard',
    attachmentPrefix: `${evidencePrefix(options)}-keyboard`,
    feature: options.feature,
    pageState: options.pageState,
    url: evidence.url,
    findings: evidence.findings,
    reviewRules: KEYBOARD_REVIEW_RULES,
    details: {
      completedCycle: evidence.completedCycle,
      settleBudgetSpent: evidence.settleBudgetSpent,
      tabStops: evidence.tabStops,
    },
  });
  return findingsOutcome('keyboard', evidence.findings, KEYBOARD_REVIEW_RULES);
}

async function runVisualStatesEngine(page: Page, testInfo: TestInfo, options: AccessibilityAuditOptions): Promise<EngineOutcome> {
  const evidence = await collectVisualStateFindings(page);
  await attachInteractionEvidence(testInfo, {
    engine: 'visual-states',
    attachmentPrefix: `${evidencePrefix(options)}-visual-states`,
    feature: options.feature,
    pageState: options.pageState,
    url: evidence.url,
    findings: evidence.findings,
    reviewRules: VISUAL_STATE_REVIEW_RULES,
    details: {
      forcedColoursTabStops: evidence.forcedColoursTabStops,
      hoveredElements: evidence.hoveredElements,
      hoverCoverage: evidence.hoverCoverage,
      settleBudgetSpent: evidence.settleBudgetSpent,
    },
  });
  return findingsOutcome('visual-states', evidence.findings, VISUAL_STATE_REVIEW_RULES);
}

/** `reviewRules` record a gap in what was checked, not a defect, so they are counted for review only. */
export function findingsOutcome(
  engine: AccessibilityEngine,
  findings: Array<{ rule: string }>,
  reviewRules: ReadonlySet<string> = new Set()
): EngineOutcome {
  const issues = findings.filter((finding) => !reviewRules.has(finding.rule));
  const reviews = findings.filter((finding) => reviewRules.has(finding.rule));
  return {
    engine,
    status: issues.length > 0 ? 'issues-found' : reviews.length > 0 ? 'needs-review' : 'passed',
    issueCount: issues.length,
    unexpectedIssueCount: issues.length,
    reviewCount: reviews.length,
    reviewRules: Array.from(new Set(reviews.map((finding) => finding.rule))),
    rules: Array.from(new Set(issues.map((finding) => finding.rule))),
  };
}

async function runScreenReaderLikeEngine(
  page: Page,
  testInfo: TestInfo,
  options: AccessibilityAuditOptions
): Promise<EngineOutcome> {
  const evidence = await collectScreenReaderLikeAccessibilityViolations(page);
  await attachScreenReaderLikeAccessibilityEvidence(page, testInfo, evidence, `${evidencePrefix(options)}-screen-reader`, {
    engine: 'screen-reader',
    feature: options.feature,
    pageState: options.pageState,
  });

  return {
    engine: 'screen-reader',
    status: evidence.violations.length > 0 ? 'issues-found' : 'passed',
    issueCount: evidence.violations.length,
    unexpectedIssueCount: evidence.violations.length,
    rules: Array.from(new Set(evidence.violations.map((violation) => violation.rule))),
  };
}

async function runLighthouseEngine(runLighthouse: () => Promise<LighthouseAuditEvidence | void>): Promise<EngineOutcome> {
  try {
    const evidence = await runLighthouse();
    return {
      engine: 'lighthouse',
      status: 'passed',
      issueCount: 0,
      unexpectedIssueCount: 0,
      message: evidence ? evidence.message : undefined,
      evidenceFiles: evidence ? evidence.evidenceFiles : undefined,
      rules: ['accessibility-threshold'],
    };
  } catch (error) {
    return {
      engine: 'lighthouse',
      status: 'error',
      issueCount: 1,
      unexpectedIssueCount: 1,
      message: error instanceof Error ? error.message : String(error),
      rules: ['engine-execution'],
    };
  }
}

function countKnownAxeIssues(summary: AxeViolationSummary[], unexpected: AxeViolationSummary[]): number {
  const unexpectedKeys = new Set(unexpected.map((violation) => `${violation.id}|${violation.description}`));
  return summary
    .filter((violation) => !unexpectedKeys.has(`${violation.id}|${violation.description}`))
    .reduce((count, violation) => count + violation.nodeCount, 0);
}

function evidencePrefix(options: AccessibilityAuditOptions): string {
  return `${sanitiseFileName(options.feature)}-${sanitiseFileName(options.pageState)}`.slice(0, 80);
}

async function attachAccessibilityAuditSummary(
  testInfo: TestInfo,
  summary: {
    feature: string;
    pageState: string;
    strict: boolean;
    url: string;
    outcomes: EngineOutcome[];
    context?: AccessibilityContext;
    checks?: AccessibilityCheckOutcome[];
  }
): Promise<void> {
  await testInfo.attach('accessibility-audit-summary.json', {
    body: JSON.stringify(summary, null, 2),
    contentType: 'application/json',
  });

  await testInfo.attach('accessibility-audit-summary.html', {
    body: buildSummaryHtml(summary),
    contentType: 'text/html',
  });
}

function buildSummaryHtml(summary: {
  feature: string;
  pageState: string;
  strict: boolean;
  url: string;
  outcomes: EngineOutcome[];
  context?: AccessibilityContext;
  checks?: AccessibilityCheckOutcome[];
}): string {
  const rows = summary.outcomes
    .map((outcome) => {
      const className = outcome.status === 'passed' ? 'passed' : 'issues';
      return `
        <tr class="${className}">
          <td>${escapeHtml(outcome.engine)}</td>
          <td>${escapeHtml(outcome.status)}</td>
          <td>${outcome.issueCount}</td>
          <td>${outcome.reviewCount ?? 0}: ${escapeHtml((outcome.reviewRules ?? []).join(', '))}</td>
          <td>${outcome.knownIssueCount ?? 0}</td>
          <td>${outcome.unexpectedIssueCount ?? outcome.issueCount}</td>
          <td>${escapeHtml(outcome.rules.join(', ') || 'none')}</td>
          <td>${formatEvidenceLinks(outcome.evidenceFiles)}</td>
          <td>${escapeHtml(outcome.message ?? '')}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <html>
      <head>
        <title>Accessibility Audit Summary</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 24px; color: #0b0c0c; }
          .banner { background: #1d70b8; color: #fff; padding: 16px; margin-bottom: 24px; }
          table { border-collapse: collapse; width: 100%; }
          th, td { border: 1px solid #b1b4b6; padding: 8px; text-align: left; vertical-align: top; }
          th { background: #f3f2f1; }
          .passed td:first-child { border-left: 6px solid #00703c; }
          .issues td:first-child { border-left: 6px solid #d4351c; }
          code { background: #f3f2f1; padding: 2px 4px; }
          .checks li { border-left: 6px solid #b1b4b6; padding-left: 8px; margin-bottom: 4px; }
          .checks li.check-passed { border-left-color: #00703c; }
          .checks li.check-failed { border-left-color: #d4351c; }
          .checks li.check-known { border-left-color: #f47738; }
          .checks li.check-needs-review { border-left-color: #1d70b8; }
          .checks li.check-skipped { border-left-color: #505a5f; }
        </style>
      </head>
      <body>
        <div class="banner">
          <h1>Accessibility Audit Summary</h1>
          <p>${escapeHtml(summary.feature)} / ${escapeHtml(summary.pageState)}</p>
        </div>
        <p>${escapeHtml(formatAccessibilityContext(summary.context))}</p>
        <h2>Behavioral checks</h2>
        <ul class="checks">${(summary.checks ?? []).map((check) => `<li class="check-${escapeAttribute(check.status)}"><strong>${escapeHtml(check.status)}</strong>: ${escapeHtml(check.name)} ${escapeHtml(check.message ?? '')}</li>`).join('') || '<li>No behavioral checks requested.</li>'}</ul>
        <p><strong>URL:</strong> <code>${escapeHtml(summary.url)}</code></p>
        <p><strong>Strict mode:</strong> ${summary.strict ? 'on' : 'off'}</p>
        <table>
          <thead>
            <tr>
              <th>Engine</th>
              <th>Status</th>
              <th>Total issues</th>
              <th>Needs investigation (nodes)</th>
              <th>Known issues</th>
              <th>Unexpected issues</th>
              <th>Rules</th>
              <th>Evidence</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </body>
    </html>
  `;
}

function formatEvidenceLinks(fileNames: string[] | undefined): string {
  if (!fileNames || fileNames.length === 0) {
    return '';
  }

  return fileNames
    .map((fileName) => `<a href="./accessibility-evidence/${escapeAttribute(fileName)}">${escapeHtml(fileName)}</a>`)
    .join('<br />');
}
