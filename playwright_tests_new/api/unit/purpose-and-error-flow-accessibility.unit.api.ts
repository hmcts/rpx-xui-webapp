import { expect, test } from '@playwright/test';
import { errorFlowChecks } from '../../E2E/utils/accessibility/accessibilityAssertions';
import type { AxeResults } from 'axe-core';
import { summarizeAxeOutcome, summarizeWaveLikeOutcome } from '../../E2E/utils/accessibility/accessibilityAudit';
import {
  findSharedPageTitles,
  type PublishedAccessibilityEvidenceEntry,
} from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';
import { buildAxeRunOptions, runAxeAudit } from '../../E2E/utils/accessibility/axeEvidence';
import { collectPurposeAndOperationFindings } from '../../E2E/utils/accessibility/purposeAndOperationRules';

const shell = (body: string, title = 'Fixture page') =>
  `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>Fixture page</h1>${body}</main></body></html>`;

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

  test('title-h1-mismatch compares the document title with the single h1', async ({ page }) => {
    await page.setContent(shell('', 'HMCTS Manage cases'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).toContain('title-h1-mismatch');

    await page.setContent(shell('', 'Fixture page - HMCTS Manage cases'));
    expect((await collectPurposeAndOperationFindings(page)).map((finding) => finding.rule)).not.toContain('title-h1-mismatch');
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
  linkHref = '#reason'
) => `
  <!doctype html><html lang="en"><head><title>Fixture form</title></head><body><main><h1>Fixture form</h1>
    <div class="govuk-error-summary" tabindex="-1" hidden>
      <h2>There is a problem</h2>
      <ul><li><a href="${linkHref}">Enter a reason</a></li></ul>
    </div>
    <label for="reason">Reason</label>
    <span class="govuk-error-message" id="reason-error" hidden>Enter a reason</span>
    <input id="reason" ${behaviour.describe ? 'aria-describedby="reason-error"' : ''}>
    <button type="button" id="submit">Submit</button>
  </main>
  <script>
    // Block scope: the same page reloads this fixture, and top-level const declarations would collide.
    {
    const summary = document.querySelector('.govuk-error-summary');
    const error = document.getElementById('reason-error');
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
  async function runChecks(page: import('@playwright/test').Page) {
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

  test('fails each broken behaviour on its own', async ({ page }) => {
    test.setTimeout(60_000);
    const broken = [
      { behaviour: { focusSummary: false, focusField: true, describe: true, cleared: true }, failing: 0 },
      { behaviour: { focusSummary: true, focusField: false, describe: true, cleared: true }, failing: 1 },
      { behaviour: { focusSummary: true, focusField: true, describe: false, cleared: true }, failing: 1 },
      { behaviour: { focusSummary: true, focusField: true, describe: true, cleared: false }, failing: 2 },
    ];
    for (const { behaviour, failing } of broken) {
      await page.setContent(errorForm(behaviour));
      const outcomes = await runChecks(page);
      expect(
        outcomes.map((outcome) => outcome.passed),
        `${JSON.stringify(behaviour)}\n${JSON.stringify(outcomes, null, 2)}`
      ).toEqual([0, 1, 2].map((index) => index !== failing));
    }
  });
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
