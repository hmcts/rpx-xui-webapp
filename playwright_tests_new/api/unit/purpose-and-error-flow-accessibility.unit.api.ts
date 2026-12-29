import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { JSDOM } from 'jsdom';
import {
  errorFlowChecks,
  expectFirstErrorSummaryLinkTargetsInvalidControl,
} from '../../E2E/utils/accessibility/accessibilityAssertions';
import type { AxeResults } from 'axe-core';
import {
  auditAccessibilityPage,
  markKnownWaveLikeViolations,
  summarizeAxeOutcome,
  summarizeWaveLikeOutcome,
} from '../../E2E/utils/accessibility/accessibilityAudit';
import {
  AccessibilityCheckPreconditionError,
  AccessibilityCheckProblemsError,
  classifyAccessibilityCheckError,
  isAccessibilityCheckFailure,
  runAccessibilityBehaviourChecks,
  type AccessibilityCheckStatus,
} from '../../E2E/utils/accessibility/accessibilityChecks';
import {
  DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
  findKnownAccessibilityFinding,
  KNOWN_FINDING_REVIEW_BY,
} from '../../E2E/utils/accessibility/accessibilityKnownFindings';
import {
  findSharedPageTitles,
  type PublishedAccessibilityEvidenceEntry,
} from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';
import { buildAxeRunOptions, runAxeAudit } from '../../E2E/utils/accessibility/axeEvidence';
import { collectPurposeAndOperationFindings } from '../../E2E/utils/accessibility/purposeAndOperationRules';

const BEFORE_REVIEW = new Date('2026-12-01T00:00:00Z');
const AFTER_REVIEW = new Date(`${KNOWN_FINDING_REVIEW_BY}T23:59:59.999Z`);
AFTER_REVIEW.setUTCDate(AFTER_REVIEW.getUTCDate() + 1);

const shell = (body: string, title = 'Fixture page', heading = 'Fixture page') =>
  `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${heading}</h1>${body}</main></body></html>`;

test.describe('purpose and operation rules', { tag: '@svc-internal' }, () => {
  const cases: Array<{ rule: string; level: 'error' | 'alert'; broken: string; fixed: string }> = [
    {
      rule: 'placeholder-as-label',
      level: 'error',
      broken: '<input id="ref" placeholder="Case reference">',
      fixed: '<label for="ref">Case reference</label><input id="ref" placeholder="1234">',
    },
    {
      rule: 'hint-not-associated',
      level: 'alert',
      broken:
        '<div class="govuk-form-group"><label for="d">Date</label><div class="govuk-hint" id="d-hint">For example 1 2 2020</div><input id="d"></div>',
      fixed:
        '<div class="govuk-form-group"><label for="d">Date</label><div class="govuk-hint" id="d-hint">For example 1 2 2020</div><input id="d" aria-describedby="d-hint"></div>',
    },
    {
      rule: 'error-message-not-associated',
      level: 'error',
      broken:
        '<fieldset><legend>Date of birth</legend><span class="error-message" id="dob-error">Date of birth is required</span><input aria-label="Day"></fieldset>',
      fixed:
        '<fieldset aria-describedby="dob-error"><legend>Date of birth</legend><span class="error-message" id="dob-error">Date of birth is required</span><input aria-label="Day"></fieldset>',
    },
    {
      rule: 'input-purpose-missing',
      level: 'alert',
      broken:
        '<fieldset><legend>Date of birth</legend><span id="l">Day</span><input aria-labelledby="l" inputmode="numeric"></fieldset>',
      fixed:
        '<fieldset><legend>Date of birth</legend><span id="l">Day</span><input aria-labelledby="l" inputmode="numeric" autocomplete="bday-day"></fieldset>',
    },
    {
      rule: 'link-generic-text',
      level: 'alert',
      broken: '<a href="/case/1">View</a>',
      fixed: '<a href="/case/1">View case 1</a>',
    },
    {
      rule: 'link-new-window-unannounced',
      level: 'alert',
      broken: '<a href="/guide" target="_blank">Guidance</a>',
      fixed: '<a href="/guide" target="_blank">Guidance (opens in new tab)</a>',
    },
    {
      rule: 'link-ambiguous',
      level: 'alert',
      broken: '<a href="/case/1">Change case</a><a href="/case/2">Change case</a>',
      fixed: '<a href="/case/1">Change case 1</a><a href="/case/2">Change case 2</a>',
    },
    {
      rule: 'drag-without-alternative',
      level: 'alert',
      broken: '<section><div class="dropzone">Drop files here</div></section>',
      fixed:
        '<section><div class="dropzone">Drop files here</div><label for="f">Upload</label><input type="file" id="f"></section>',
    },
  ];

  for (const { rule, level, broken, fixed } of cases) {
    test(`${rule} fires on the broken fixture and not on the fixed one`, async ({ page }) => {
      await page.setContent(shell(broken));
      const brokenFindings = await collectPurposeAndOperationFindings(page);
      expect(brokenFindings.filter((finding) => finding.rule === rule)).toEqual([expect.objectContaining({ rule, level })]);

      await page.setContent(shell(fixed));
      const fixedFindings = await collectPurposeAndOperationFindings(page);
      expect(fixedFindings.filter((finding) => finding.rule === rule)).toEqual([]);
    });
  }

  test('document-title-h1 checks the visible h1 prefix and optional error prefix', async ({ page }) => {
    await page.setContent(shell('', 'HMCTS Manage cases'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).toContain('document-title-h1');

    await page.setContent(shell('', 'Fixture page - HMCTS Manage cases'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).not.toContain('document-title-h1');

    await page.setContent(shell('', 'Error: Fixture page - HMCTS Manage cases'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).not.toContain('document-title-h1');

    await page.setContent(shell('', 'Manage cases - Fixture'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).toContain('document-title-h1');
  });

  test('document-title-h1 skips headings with a case reference but not other numbers', async ({ page }) => {
    const titleFindings = async (heading: string) => {
      await page.setContent(
        `<html lang="en"><head><title>Case Details - HMCTS Manage cases</title></head><body><main><h1>${heading}</h1></main></body></html>`
      );
      return (await collectPurposeAndOperationFindings(page)).filter((finding) => finding.rule === 'document-title-h1');
    };

    for (const heading of [
      '1234-5678-1234-5678',
      '#1234 5678 1234 5678:',
      'Request sent<br>Case reference:<br>1234567812345678',
    ]) {
      expect(await titleFindings(heading), heading).toEqual([]);
    }
    for (const heading of ['Hearings 2025-2026', 'Order 12345678', 'Reference 12345678123456789']) {
      expect(await titleFindings(heading), heading).toHaveLength(1);
    }
  });

  test('alerts are counted for review and only errors fail the WAVE-like engine', () => {
    expect(summarizeWaveLikeOutcome([{ rule: 'link-generic-text', level: 'alert' }])).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
      unexpectedIssueCount: 0,
      reviewCount: 1,
      reviewRules: ['link-generic-text'],
    });
    expect(summarizeWaveLikeOutcome([{ rule: 'duplicate-id' }, { rule: 'link-ambiguous', level: 'alert' }])).toMatchObject({
      status: 'issues-found',
      issueCount: 1,
      rules: ['duplicate-id'],
      reviewRules: ['link-ambiguous'],
    });
  });
});

test.describe('axe structural best-practice rules', { tag: '@svc-internal' }, () => {
  test('counts best-practice-only violations for review, not as WCAG issues', () => {
    const outcome = summarizeAxeOutcome({
      violations: [
        { id: 'heading-order', description: 'Heading levels', tags: ['cat.semantics', 'best-practice'], nodes: [{}] },
        { id: 'label', description: 'Missing label', tags: ['cat.forms', 'wcag2a', 'wcag412'], nodes: [{}] },
      ],
      incomplete: [],
    } as unknown as AxeResults);
    expect(outcome).toMatchObject({
      status: 'issues-found',
      issueCount: 1,
      rules: ['label'],
      reviewCount: 1,
      reviewRules: ['heading-order'],
    });
  });

  test('keeps the WCAG tag filter and adds the structural rules in one options object', () => {
    const options = buildAxeRunOptions(['color-contrast']);
    expect(options.runOnly.values).toEqual(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']);
    expect(options.rules['heading-order']).toEqual({ enabled: true });
    expect(options.rules['landmark-one-main']).toEqual({ enabled: true });
    expect(options.rules.region).toBeUndefined();
    expect(options.rules['color-contrast']).toEqual({ enabled: false });
  });

  test('reports a skipped heading level that the WCAG tags alone do not cover', async ({ page }) => {
    await page.setContent(shell('<h3>Skipped level</h3>'));
    const results = await runAxeAudit(page);
    expect(results.violations.map((violation) => violation.id)).toContain('heading-order');

    await page.setContent(shell('<h2>Correct level</h2>'));
    const fixed = await runAxeAudit(page);
    expect(fixed.violations.map((violation) => violation.id)).not.toContain('heading-order');
  });
});

const errorForm = (
  behaviour: { focusSummary: boolean; focusField: boolean; describe: boolean; cleared: boolean },
  linkHref = '#reason',
  // The ccd-case-ui-toolkit field error: a bare span.error-message with no id.
  errorMarkup = '<span class="govuk-error-message" id="reason-error" hidden>Enter a reason</span>'
) => `
  <!doctype html><html lang="en"><head><title>Fixture form</title></head><body><main><h1>Fixture form</h1>
    <div class="govuk-error-summary" tabindex="-1" hidden>
      <h2>There is a problem</h2>
      <ul><li><a href="${linkHref}">Enter a reason</a></li></ul>
    </div>
    <div class="form-group">
      <label for="reason">Reason</label>
      ${errorMarkup}
      <input id="reason" ${behaviour.describe ? 'aria-describedby="reason-error"' : ''}>
    </div>
    <button type="button" id="submit">Submit</button>
  </main>
  <script>
    // Block scope: the same page reloads this fixture, and top-level const declarations would collide.
    {
    const summary = document.querySelector('.govuk-error-summary');
    const error = document.querySelector('.govuk-error-message, .error-message');
    const input = document.getElementById('reason');
    document.getElementById('submit').addEventListener('click', () => {
      const valid = ${behaviour.cleared} && input.value.trim().length > 0;
      summary.hidden = valid;
      error.hidden = valid;
      document.title = valid ? 'Fixture form' : 'Error: Fixture form';
      if (!valid && ${behaviour.focusSummary}) summary.focus();
    });
    summary.querySelector('a').addEventListener('click', (event) => {
      event.preventDefault();
      if (${behaviour.focusField}) input.focus();
    });
    }
  </script></body></html>`;

test.describe('error flow checks', { tag: '@svc-internal' }, () => {
  async function runChecks(page: Page) {
    const outcomes: Array<{ name: string; passed: boolean; message?: string }> = [];
    for (const check of errorFlowChecks(page, {
      submit: page.locator('#submit'),
      correct: () => page.locator('#reason').fill('Because'),
    })) {
      try {
        await check.run();
        outcomes.push({ name: check.name, passed: true });
      } catch (error) {
        outcomes.push({ name: check.name, passed: false, message: String(error) });
      }
    }
    return outcomes;
  }

  test('passes a form that follows the GOV.UK error pattern', async ({ page }) => {
    await page.setContent(errorForm({ focusSummary: true, focusField: true, describe: true, cleared: true }));
    expect((await runChecks(page)).filter((outcome) => !outcome.passed)).toEqual([]);
  });

  test('judges script-driven href="#" error links by where focus goes', async ({ page }) => {
    await page.setContent(errorForm({ focusSummary: true, focusField: true, describe: true, cleared: true }, '#'));
    expect((await runChecks(page)).filter((outcome) => !outcome.passed)).toEqual([]);
  });

  const broken = [
    {
      name: 'focus the error summary after invalid submission',
      behaviour: { focusSummary: false, focusField: true, describe: true, cleared: true },
      expected: [false, true, true],
    },
    {
      name: 'move focus to the invalid field from the summary link',
      behaviour: { focusSummary: true, focusField: false, describe: true, cleared: true },
      expected: [true, false, true],
    },
    {
      name: 'associate the invalid field with its visible error',
      behaviour: { focusSummary: true, focusField: true, describe: false, cleared: true },
      expected: [true, false, true],
    },
    {
      name: 'clear errors after correcting and resubmitting',
      behaviour: { focusSummary: true, focusField: true, describe: true, cleared: false },
      expected: [true, true, false],
    },
  ];
  for (const { name, behaviour, expected } of broken) {
    test(`detects a form that does not ${name}`, async ({ page }) => {
      await page.setContent(errorForm(behaviour));
      const outcomes = await runChecks(page);
      expect(
        outcomes.map((outcome) => outcome.passed),
        JSON.stringify(outcomes, null, 2)
      ).toEqual(expected);
    });
  }
});

test.describe('shared page titles', { tag: '@svc-internal' }, () => {
  const entry = (testTitle: string, url: string, pageTitle: string): PublishedAccessibilityEvidenceEntry => ({
    engine: 'summary',
    testTitle,
    url,
    pageTitle,
    attachmentPrefix: testTitle,
    htmlFileName: `${testTitle}.html`,
    jsonFileName: `${testTitle}.json`,
    screenshotFileName: '',
    violationCount: 0,
    rules: [],
    targets: [],
  });

  test('groups one title used by screens with different paths, ignoring query strings', () => {
    expect(
      findSharedPageTitles([
        entry('task list', 'https://example.test/work/my-work/list', 'HMCTS Manage cases'),
        entry('case list', 'https://example.test/cases', 'HMCTS Manage cases'),
        entry('access validation', 'https://example.test/role-access/request?step=2', 'Error: Request access'),
        entry('access start', 'https://example.test/role-access/request?step=1', 'Error: Request access'),
      ])
    ).toEqual([
      {
        title: 'HMCTS Manage cases',
        screens: [
          { path: '/cases', testTitle: 'case list' },
          { path: '/work/my-work/list', testTitle: 'task list' },
        ],
      },
    ]);
  });
});

const govukGroupedErrorForm = (control: 'date' | 'radios', describeFieldset: boolean) => `
  <!doctype html><html lang="en"><head><title>Error: Fixture form</title></head><body><main><h1>Fixture form</h1>
    <div class="govuk-error-summary" tabindex="-1">
      <h2>There is a problem</h2>
      <ul><li><a href="#field">Answer the question</a></li></ul>
    </div>
    <div class="govuk-form-group govuk-form-group--error">
      <fieldset class="govuk-fieldset" ${control === 'date' ? 'role="group"' : ''} ${describeFieldset ? 'aria-describedby="field-hint field-error"' : ''}>
        <legend class="govuk-fieldset__legend">Question</legend>
        <div class="govuk-hint" id="field-hint">Choose or enter an answer</div>
        <p class="govuk-error-message" id="field-error">Answer the question</p>
        ${
          control === 'date'
            ? `<div class="govuk-date-input">
                 <input class="govuk-input" id="field" name="day" aria-label="Day">
                 <input class="govuk-input" id="field-month" name="month" aria-label="Month">
                 <input class="govuk-input" id="field-year" name="year" aria-label="Year">
               </div>`
            : `<div class="govuk-radios">
                 <input class="govuk-radios__input" id="field" name="answer" type="radio" value="yes"><label for="field">Yes</label>
                 <input class="govuk-radios__input" id="field-no" name="answer" type="radio" value="no"><label for="field-no">No</label>
               </div>`
        }
      </fieldset>
    </div>
  </main>
  <script>
    document.querySelector('.govuk-error-summary a').addEventListener('click', (event) => {
      event.preventDefault();
      document.getElementById('field').focus();
    });
  </script></body></html>`;

test.describe('error description on grouped GOV.UK controls', { tag: '@svc-internal' }, () => {
  for (const control of ['date', 'radios'] as const) {
    test(`accepts a ${control} error described on the enclosing fieldset`, async ({ page }) => {
      await page.setContent(govukGroupedErrorForm(control, true));
      await expectFirstErrorSummaryLinkTargetsInvalidControl(page);
    });

    test(`still fails a ${control} error that nothing describes`, async ({ page }) => {
      await page.setContent(govukGroupedErrorForm(control, false));
      await expect(expectFirstErrorSummaryLinkTargetsInvalidControl(page)).rejects.toMatchObject({
        problems: [expect.objectContaining({ rule: 'error-description-not-associated' })],
      });
    });
  }
});

const ccdToolkitError = '<span class="error-message" hidden>Enter a reason</span>';

test.describe('known findings for non-axe engines', { tag: '@svc-internal' }, () => {
  test('tolerates the ccd-case-ui-toolkit unassociated error message as a known WAVE-like finding', async ({ page }) => {
    await page.setContent(
      shell(
        '<div class="form-group"><label for="d">Date</label><span class="error-message">Date is required</span><input id="d"></div>'
      )
    );
    const findings = await collectPurposeAndOperationFindings(page);
    const marked = markKnownWaveLikeViolations(findings, DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS, BEFORE_REVIEW);

    expect(marked.find((finding) => finding.rule === 'error-message-not-associated')?.knownFinding).toEqual({
      reason: expect.stringContaining('ccd-case-ui-toolkit'),
      reviewBy: KNOWN_FINDING_REVIEW_BY,
    });
    expect(summarizeWaveLikeOutcome(marked)).toMatchObject({
      status: 'known-findings',
      issueCount: 1,
      knownIssueCount: 1,
      unexpectedIssueCount: 0,
    });
  });

  test('stops tolerating the finding after its review date or when the date cannot be read', () => {
    const finding = {
      rule: 'error-message-not-associated',
      message: 'unassociated',
      html: '<span class="error-message">Required</span>',
    };
    expect(
      summarizeWaveLikeOutcome(markKnownWaveLikeViolations([finding], DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS, AFTER_REVIEW))
    ).toMatchObject({
      status: 'issues-found',
      knownIssueCount: 0,
      unexpectedIssueCount: 1,
    });
    const unreadable = DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS.map((known) => ({ ...known, reviewBy: 'next spring' }));
    expect(summarizeWaveLikeOutcome(markKnownWaveLikeViolations([finding], unreadable, BEFORE_REVIEW))).toMatchObject({
      status: 'issues-found',
      unexpectedIssueCount: 1,
    });
  });

  test('keeps other rules and other error markup unexpected', () => {
    const marked = markKnownWaveLikeViolations(
      [
        { rule: 'duplicate-id', message: 'duplicate', html: '<span class="error-message">Required</span>' },
        {
          rule: 'error-message-not-associated',
          message: 'unassociated',
          html: '<span class="error-message" id="x-error">Required</span>',
        },
        { rule: 'error-message-not-associated', message: 'unassociated', html: '<p class="error-message">Required</p>' },
      ],
      DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
      BEFORE_REVIEW
    );
    expect(marked.filter((finding) => finding.knownFinding)).toEqual([]);
    expect(summarizeWaveLikeOutcome(marked)).toMatchObject({
      status: 'issues-found',
      knownIssueCount: 0,
      unexpectedIssueCount: 3,
    });
  });

  test('matches the toolkit error span with or without the classes Angular adds, and nothing else', () => {
    const isKnown = (html: string) =>
      Boolean(
        findKnownAccessibilityFinding(
          'wave-like',
          { rule: 'error-message-not-associated', html },
          DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
          BEFORE_REVIEW
        )
      );
    for (const html of [
      '<span class="error-message">Required</span>',
      '<span _ngcontent-ng-c123="" class="error-message ng-star-inserted">Required</span>',
      '<span class="error-message ng-tns-c45-12 ng-trigger ng-trigger-fadeIn ng-star-inserted">Required</span>',
    ]) {
      expect(isKnown(html), html).toBe(true);
    }
    for (const html of [
      '<span class="error-message ng-star-inserted" id="reason-error">Required</span>',
      '<span class="error-message govuk-error-message">Required</span>',
      '<span class="govuk-error-message ng-star-inserted">Required</span>',
      '<span class="error-message ng-star-inserted custom">Required</span>',
      '<p class="error-message ng-star-inserted">Required</p>',
    ]) {
      expect(isKnown(html), html).toBe(false);
    }
  });

  test('reports the error-flow description check as known for ccd-case-ui-toolkit markup', async ({ page }) => {
    const describeCheck = (current: Page) =>
      errorFlowChecks(current, { submit: current.locator('#submit') }).filter((check) =>
        check.name.includes('error-summary link')
      );
    const run = async (html: string, today: Date) => {
      await page.setContent(html);
      await page.locator('#submit').click();
      return runAccessibilityBehaviourChecks(page, describeCheck(page), {
        auditedUrl: page.url(),
        knownFindings: DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
        today,
      });
    };
    const ccdForm = errorForm(
      { focusSummary: true, focusField: true, describe: false, cleared: true },
      '#reason',
      ccdToolkitError
    );

    expect(await run(ccdForm, BEFORE_REVIEW)).toEqual([
      expect.objectContaining({ status: 'known', rules: ['error-description-not-associated'] }),
    ]);
    expect(await run(ccdForm, AFTER_REVIEW)).toEqual([
      expect.objectContaining({ status: 'failed', rules: ['error-description-not-associated'] }),
    ]);
    // GOV.UK markup is not the toolkit pattern, so the same problem stays a failure.
    expect(await run(errorForm({ focusSummary: true, focusField: true, describe: false, cleared: true }), BEFORE_REVIEW)).toEqual(
      [expect.objectContaining({ status: 'failed' })]
    );
  });

  test('a known problem does not excuse an unknown one in the same check', () => {
    const knownProblem = {
      rule: 'error-description-not-associated',
      message: 'not described',
      html: '<span class="error-message">Enter a reason</span>',
    };
    expect(
      classifyAccessibilityCheckError(
        new AccessibilityCheckProblemsError('Contract failed.', [knownProblem]),
        DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
        BEFORE_REVIEW
      )
    ).toMatchObject({ status: 'known' });
    expect(
      classifyAccessibilityCheckError(
        new AccessibilityCheckProblemsError('Contract failed.', [knownProblem, { message: 'Focus stayed on the link' }]),
        DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS,
        BEFORE_REVIEW
      )
    ).toMatchObject({ status: 'failed' });
    expect(
      classifyAccessibilityCheckError(new Error('plain failure'), DEFAULT_KNOWN_ACCESSIBILITY_FINDINGS, BEFORE_REVIEW)
    ).toEqual({
      status: 'failed',
      message: 'plain failure',
    });
  });

  test('only a failed check fails the audit', () => {
    const statuses: AccessibilityCheckStatus[] = ['passed', 'failed', 'known', 'needs-review', 'skipped'];
    expect(statuses.filter((status) => isAccessibilityCheckFailure({ status }))).toEqual(['failed']);
  });
});

test.describe('behavioural checks inside the audit', { tag: '@svc-internal' }, () => {
  const ORIGIN = 'http://a11y-checks.test';
  let evidenceDir = '';
  let previousEvidenceDir: string | undefined;
  let previousEngines: string | undefined;

  test.beforeEach(async ({ page }) => {
    previousEvidenceDir = process.env.PW_A11Y_EVIDENCE_DIR;
    previousEngines = process.env.A11Y_ENGINES;
    evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-checks-'));
    process.env.PW_A11Y_EVIDENCE_DIR = evidenceDir;
    delete process.env.A11Y_ENGINES;
    await page.route(`${ORIGIN}/**`, (route) => {
      const next = new URL(route.request().url()).pathname === '/next';
      return route.fulfill({
        contentType: 'text/html',
        body: shell(
          next ? '<p>Saved</p>' : '<p>Audited content</p>',
          next ? 'Next page' : 'Audited page',
          next ? 'Next page' : 'Audited page'
        ),
      });
    });
    await page.goto(`${ORIGIN}/form`);
  });

  test.afterEach(() => {
    restoreEnv('PW_A11Y_EVIDENCE_DIR', previousEvidenceDir);
    restoreEnv('A11Y_ENGINES', previousEngines);
    fs.rmSync(evidenceDir, { recursive: true, force: true });
  });

  const recordingTestInfo = (attachments: Map<string, string>) =>
    ({
      title: 'checks audit',
      attach: async (name: string, attachment: { body: string | Buffer }) => {
        attachments.set(name, String(attachment.body));
      },
    }) as unknown as TestInfo;

  test('describes the audited page when a check navigates, and skips the checks after it', async ({ page }) => {
    const attachments = new Map<string, string>();
    let laterCheckRan = false;
    await auditAccessibilityPage(page, recordingTestInfo(attachments), {
      defaultEngines: ['wave-like'],
      feature: 'checks',
      pageState: 'navigating',
      checks: [
        {
          name: 'submits a valid form',
          run: async () => {
            await page.goto(`${ORIGIN}/next`);
          },
        },
        {
          name: 'runs on the audited page',
          run: async () => {
            laterCheckRan = true;
          },
        },
      ],
    });

    expect(page.url()).toBe(`${ORIGIN}/next`);
    expect(laterCheckRan).toBe(false);
    const summary = JSON.parse(attachments.get('accessibility-audit-summary.json')!);
    expect(summary.url).toBe(`${ORIGIN}/form`);
    expect(summary.checks).toEqual([
      { name: 'submits a valid form', status: 'passed' },
      { name: 'runs on the audited page', status: 'skipped', message: expect.stringContaining('left the audited page') },
    ]);
    const pageSummary = JSON.parse(attachments.get('checks-navigating-page-summary.json')!);
    expect(pageSummary.snapshot).toMatchObject({ title: 'Audited page', url: `${ORIGIN}/form` });
    const manifest = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'manifest.json'), 'utf8'));
    expect(manifest.find((entry: { engine: string }) => entry.engine === 'summary')).toMatchObject({
      pageTitle: 'Audited page',
      url: `${ORIGIN}/form`,
    });
  });

  test('skips the remaining checks once a precondition fails', async ({ page }) => {
    const outcomes = await runAccessibilityBehaviourChecks(
      page,
      [
        {
          name: 'needs an error summary',
          run: async () => {
            throw new AccessibilityCheckPreconditionError('No error summary is shown.');
          },
        },
        { name: 'uses the error summary', run: async () => undefined },
      ],
      { auditedUrl: page.url(), knownFindings: [] }
    );
    expect(outcomes).toEqual([
      { name: 'needs an error summary', status: 'failed', message: 'Precondition failed: No error summary is shown.' },
      { name: 'uses the error summary', status: 'skipped', message: expect.stringContaining('precondition') },
    ]);
  });

  test('passes the audit for known and needs-review checks, shows them distinctly, and fails it for a failed check', async ({
    page,
  }) => {
    const attachments = new Map<string, string>();
    const info = recordingTestInfo(attachments);
    await auditAccessibilityPage(page, info, {
      defaultEngines: ['wave-like'],
      feature: 'checks',
      pageState: 'tolerated',
      checks: [
        { name: 'known problem', run: async () => ({ status: 'known', message: 'Tracked in the toolkit' }) },
        { name: 'judgement call', run: async () => ({ status: 'needs-review', message: 'Focus moved to the heading' }) },
      ],
    });
    const html = new JSDOM(attachments.get('accessibility-audit-summary.html')).window.document;
    expect(html.querySelector('li.check-known')?.textContent).toContain('known problem');
    expect(html.querySelector('li.check-needs-review')?.textContent).toContain('judgement call');
    expect(
      JSON.parse(attachments.get('checks-tolerated-page-summary.json')!).checks.map((check: { status: string }) => check.status)
    ).toEqual(['known', 'needs-review']);

    await expect(
      auditAccessibilityPage(page, info, {
        defaultEngines: ['wave-like'],
        feature: 'checks',
        pageState: 'failing',
        checks: [
          {
            name: 'broken behaviour',
            run: async () => {
              throw new Error('Focus stayed on the button');
            },
          },
        ],
      })
    ).rejects.toThrow(/Accessibility issue\(s\) found/);
    const failedHtml = new JSDOM(attachments.get('accessibility-audit-summary.html')).window.document;
    expect(failedHtml.querySelector('li.check-failed')?.textContent).toContain('broken behaviour');
  });
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
    return;
  }
  process.env[key] = value;
}
