import { faker } from '@faker-js/faker';
import { expect, test } from '@playwright/test';
import type { AxeResults, Result } from 'axe-core';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as prettier from 'prettier';
import { auditAccessibilityPage, summarizeAxeOutcome } from '../../E2E/utils/accessibility/accessibilityAudit';
import {
  releaseAccessibilityTestDataSeed,
  seedAccessibilityTestData,
} from '../../E2E/utils/accessibility/accessibilityDeterministicData';
import {
  buildBaselineSectionHtml,
  displayBaselinePath,
  FINDINGS_COMPARISON_FILE,
  FINDINGS_CSV_FILE,
  FINDINGS_FINGERPRINTS_FILE,
  groupManualChecks,
  finalizeAccessibilityEvidence,
  publishAccessibilityEvidence,
  type PublishedAccessibilityEvidenceEntry,
} from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';
import {
  buildBaseline,
  collectFingerprints,
  collectUncoveredScopes,
  compareWithBaseline,
  currentEntries,
  DEFAULT_BASELINE_FILE,
  diffLines,
  isFindingsBaseline,
  isSyntheticDataMode,
  normaliseTarget,
  readBaseline,
  toFindingsCsv,
  type BaselineSourceEntry,
} from '../../E2E/utils/accessibility/accessibilityFindingsBaseline';
import {
  buildManualReviewChecklist,
  collectReviewHandover,
  normaliseAccessibilityTree,
} from '../../E2E/utils/accessibility/accessibilityReviewHandover';
import {
  AXE_EXPERIMENTAL_REVIEW_RULES,
  buildAxeRunOptions,
  demoteExperimentalViolations,
  runAxeAudit,
} from '../../E2E/utils/accessibility/axeEvidence';
import { attachInteractionEvidence } from '../../E2E/utils/accessibility/interactionEvidence';
import {
  attachAccessibilityPageSummaryEvidence,
  attachScreenReaderLikeAccessibilityEvidence,
} from '../../E2E/utils/accessibility/screenReaderLikeAccessibility';

const shell = (body: string) =>
  `<!doctype html><html lang="en"><head><title>Fixture</title></head><body><main><h1>Fixture</h1>${body}</main></body></html>`;

const EMPTY_INVENTORY = {
  images: 0,
  formControls: 0,
  errorMessages: 0,
  tables: 0,
  media: 0,
  frames: 0,
  links: 0,
  statusRegions: 0,
  dialogs: 0,
};

async function withEnv<T>(values: Record<string, string>, run: () => Promise<T>): Promise<T> {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    return await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const createdTempDirs: string[] = [];
const tempDir = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-triage-'));
  createdTempDirs.push(dir);
  return dir;
};

test.afterEach(async () => {
  await Promise.all(createdTempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

test.describe('axe experimental rules', { tag: '@svc-internal' }, () => {
  test('are enabled alongside the WCAG tags', () => {
    const options = buildAxeRunOptions();
    for (const rule of AXE_EXPERIMENTAL_REVIEW_RULES) expect(options.rules[rule]).toEqual({ enabled: true });
    expect(options.rules['hidden-content']).toBeUndefined();
  });

  test('report a paragraph styled as a heading for review, not as a violation', async ({ page }) => {
    await page.setContent(
      shell(
        '<p style="font-weight: bold; font-size: 28px">Looks like a heading</p><p>Body text that follows the fake heading.</p><p>More body text.</p>'
      )
    );

    const results = await runAxeAudit(page);

    expect(results.violations.map((violation) => violation.id)).not.toContain('p-as-heading');
    expect(results.incomplete.map((result) => result.id)).toContain('p-as-heading');
    expect(summarizeAxeOutcome(results)).toMatchObject({ status: 'needs-review', issueCount: 0 });
  });

  test('demotion leaves WCAG violations in place', () => {
    const violation = (id: string, tags: string[]) => ({ id, tags, nodes: [{ target: ['#x'] }] }) as unknown as Result;
    const results = {
      violations: [violation('label', ['wcag2a']), violation('td-has-header', ['wcag2a', 'experimental'])],
      incomplete: [],
    } as unknown as AxeResults;

    const demoted = demoteExperimentalViolations(results);

    expect(demoted.violations.map((result) => result.id)).toEqual(['label']);
    expect(demoted.incomplete.map((result) => result.id)).toEqual(['td-has-header']);
    expect(summarizeAxeOutcome(demoted)).toMatchObject({
      status: 'issues-found',
      rules: ['label'],
      reviewRules: ['td-has-header'],
    });
  });
});

test.describe('expert handover', { tag: '@svc-internal' }, () => {
  test('lists only the always-applicable checks for an empty page', () => {
    const checks = buildManualReviewChecklist(EMPTY_INVENTORY);
    expect(checks.map((check) => check.criterion)).toEqual(['1.3.2', '2.4.3', '2.4.6', '1.4.1', '1.3.3', '3.2.3 / 3.2.4']);
    expect(checks.every((check) => check.count === undefined)).toBe(true);
  });

  test('adds content-driven checks with their counts', () => {
    const checks = buildManualReviewChecklist({ ...EMPTY_INVENTORY, images: 2, tables: 1, dialogs: 1 });
    expect(checks.find((check) => check.criterion === '1.1.1')).toMatchObject({ count: 2 });
    expect(checks.find((check) => check.criterion === '1.3.1')).toMatchObject({ count: 1 });
    expect(checks.find((check) => check.criterion === '4.1.3')).toMatchObject({ count: 1 });
    expect(checks.some((check) => check.criterion.startsWith('3.3.2'))).toBe(false);
  });

  test('counts visible content and reads the main landmark tree with digits masked', async ({ page }) => {
    await page.setContent(
      `<!doctype html><html lang="en"><head><title>T</title></head><body>
        <nav><a href="/menu">Menu outside main</a></nav>
        <main><h1>Case 1234567890123456</h1>
          <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Court logo" width="10" height="10">
          <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" width="10" height="10">
          <div aria-hidden="true"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Hidden" width="10" height="10"></div>
          <label for="name">Name</label><input id="name" type="text">
          <input type="hidden" name="token" value="x">
        </main></body></html>`
    );

    const handover = await collectReviewHandover(page, true);

    expect(handover.manualChecks.find((check) => check.criterion === '1.1.1')).toMatchObject({ count: 1 });
    expect(handover.manualChecks.find((check) => check.criterion.startsWith('3.3.2'))).toMatchObject({ count: 1 });
    expect(handover.accessibilityTree).toContain('heading "Case #" [level=1]');
    expect(handover.accessibilityTree).toContain('textbox "Name"');
    expect(handover.accessibilityTree).not.toContain('Menu outside main');
  });

  test('falls back to the body when there is no main landmark', async ({ page }) => {
    await page.setContent('<!doctype html><html lang="en"><head><title>T</title></head><body><h1>No main</h1></body></html>');
    const handover = await collectReviewHandover(page, true);
    expect(handover.accessibilityTree).toContain('heading "No main"');
  });

  test('truncates a very long tree', () => {
    const tree = Array.from({ length: 450 }, (_, index) => `- listitem: row ${index}`).join('\n');
    const lines = normaliseAccessibilityTree(tree).split('\n');
    expect(lines).toHaveLength(401);
    expect(lines.at(-1)).toBe('# 50 more lines not shown');
  });

  test('masks month and weekday names so relative dates do not change the tree', () => {
    const monday = normaliseAccessibilityTree(
      '- cell "Mon 7 Dec 2026"\n- cell "Tuesday, 15 September 2026"\n- heading "Hearings" [level=2]'
    );
    const friday = normaliseAccessibilityTree(
      '- cell "Fri 4 Jun 2027"\n- cell "Saturday, 1 May 2027"\n- heading "Hearings" [level=2]'
    );
    expect(monday).toBe(friday);
    expect(monday).toBe('- cell "# # # #"\n- cell "#, # # #"\n- heading "Hearings" [level=2]');
    expect(normaliseAccessibilityTree('- button "Monitor"')).toBe('- button "Monitor"');
  });

  test('groups checks across page states', () => {
    const entry = (title: string, criteria: string[]) =>
      ({
        engine: 'summary',
        testTitle: title,
        htmlFileName: `${title}.html`,
        manualChecks: criteria.map((criterion) => ({ criterion, title: criterion, prompt: 'p' })),
      }) as unknown as PublishedAccessibilityEvidenceEntry;
    const groups = groupManualChecks([entry('a', ['1.1.1', '2.4.3']), entry('b', ['2.4.3'])]);
    expect(groups.map((group) => [group.criterion, group.screens.length])).toEqual([
      ['2.4.3', 2],
      ['1.1.1', 1],
    ]);
  });
});

const summaryEntry = (pageState: string, engines: string[], tree?: string): BaselineSourceEntry => ({
  engine: 'summary',
  feature: 'Case list',
  pageState,
  testTitle: pageState,
  htmlFileName: `${pageState}-summary.html`,
  engines,
  ...(tree === undefined ? {} : { accessibilityTree: tree }),
});

const engineEntry = (
  engine: string,
  pageState: string,
  findings: Array<{ rule: string; targets: string[]; components?: Array<string | null>; review?: boolean }>
): BaselineSourceEntry => ({
  engine,
  feature: 'Case list',
  pageState,
  testTitle: pageState,
  htmlFileName: `${pageState}-${engine}.html`,
  findings: findings.map((finding, index) => ({ ...finding, anchor: `issue-${index + 1}` })),
});

test.describe('findings baseline', { tag: '@svc-internal' }, () => {
  test('publishes a selectorless screen-reader finding to the findings export', async ({ page }, testInfo) => {
    const directory = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: directory, PW_A11Y_BASELINE_FILE: path.join(directory, 'none.json') }, async () => {
      await page.setContent(shell(''));
      await attachScreenReaderLikeAccessibilityEvidence(
        page,
        testInfo,
        {
          url: page.url(),
          violations: [{ rule: 'document-title', message: 'The page title does not identify this screen.' }],
          snapshot: {
            title: 'Fixture',
            url: page.url(),
            headings: [],
            landmarks: [],
            keyboardOrder: [],
            liveRegions: [],
            axTree: [],
          },
        },
        'page-level-screen-reader',
        { engine: 'screen-reader', feature: 'Fixture', pageState: 'title' }
      );
      const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
      expect(manifest[0].findings).toMatchObject([{ rule: 'document-title', targets: [] }]);
      await expect(fs.readFile(path.join(directory, FINDINGS_CSV_FILE), 'utf8')).resolves.toContain('"(page)"');
    });
  });

  test('keys a finding by the masked selector and keeps the component for display', () => {
    const fingerprints = collectFingerprints([
      engineEntry('axe', 'Results', [
        { rule: 'label', targets: ['#mat-input-3', '#mat-input-7'], components: [null, null] },
        {
          rule: 'color-contrast',
          targets: ['tr:nth-child(2) > td', 'tr:nth-child(2) > td'],
          components: ['ccd-search-result', null],
        },
      ]),
      engineEntry('keyboard', 'Results', [{ rule: 'skip-link-not-working', targets: [] }]),
    ]);

    expect(fingerprints.map((finding) => [finding.rule, finding.where, finding.component, finding.count])).toEqual([
      ['color-contrast', 'tr:nth-child(2) > td', 'ccd-search-result', 2],
      ['label', '#mat-input-#', undefined, 2],
      ['skip-link-not-working', '(page)', undefined, 1],
    ]);
  });

  test('exports failed behaviour checks and does not resolve an omitted check', () => {
    const failed = {
      ...summaryEntry('Results', ['axe']),
      checks: [{ name: 'date error summary link', status: 'failed' }],
    };
    const baseline = buildBaseline([failed]);
    expect(baseline.findings).toEqual([
      expect.objectContaining({ engine: 'behaviour:date error summary link', rule: 'failed-check', where: '(page)' }),
    ]);
    expect(toFindingsCsv(collectFingerprints([failed]))).toContain('failed-check');

    const omitted = {
      ...summaryEntry('Results', ['axe']),
      checks: [{ name: 'date error summary link', status: 'skipped' }],
    };
    const partial = compareWithBaseline([omitted], baseline, 'b.json');
    if (!partial.baselineFound) throw new Error('expected a baseline');
    expect(partial.resolvedFindings).toEqual([]);

    const passed = {
      ...summaryEntry('Results', ['axe']),
      checks: [{ name: 'date error summary link', status: 'passed' }],
    };
    const complete = compareWithBaseline([passed], baseline, 'b.json');
    if (!complete.baselineFound) throw new Error('expected a baseline');
    expect(complete.resolvedFindings.map(({ engine }) => engine)).toEqual(['behaviour:date error summary link']);
  });

  test('gives the same key when the component does not resolve or axe moves the node to review', () => {
    const first = collectFingerprints([
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#name'], components: ['exui-search'] }]),
    ]);
    const second = collectFingerprints([
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#name'], components: [null], review: true }]),
    ]);
    expect(second[0].key).toBe(first[0].key);
  });

  test('keeps each page state of a test that audits more than one', () => {
    const entries: BaselineSourceEntry[] = [
      { ...summaryEntry('First', ['axe']), testId: 't1', auditStartedAt: '2026-12-05T10:00:00.000Z' },
      {
        ...engineEntry('axe', 'First', [{ rule: 'label', targets: ['#a'] }]),
        testId: 't1',
        publishedAt: '2026-12-05T10:00:01.000Z',
      },
      { ...summaryEntry('Second', ['axe']), testId: 't1', auditStartedAt: '2026-12-05T10:01:00.000Z' },
      {
        ...engineEntry('axe', 'Second', [{ rule: 'label', targets: ['#b'] }]),
        testId: 't1',
        publishedAt: '2026-12-05T10:01:01.000Z',
      },
    ];
    expect(collectFingerprints(entries).map((finding) => finding.where)).toEqual(['#a', '#b']);
  });

  test('masks UUIDs in selectors', () => {
    expect(normaliseTarget('#doc-3f2504e0-4f89-11d3-9a0c-0305e82c3301')).toBe('#doc-#');
  });

  test('masks a case reference', () => {
    expect(normaliseTarget('#case-1234567890123456 a')).toBe('#case-# a');
    expect(normaliseTarget('#link-view-details-2000000001')).toBe('#link-view-details-#');
  });

  test('keeps distinct controls numbered by hand apart', () => {
    expect(normaliseTarget('#address-line-1')).toBe('#address-line-1');
    expect(normaliseTarget('#address-line-2')).toBe('#address-line-2');
    const keys = collectFingerprints([
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#address-line-1', '#address-line-2'] }]),
    ]).map((finding) => finding.key);
    expect(new Set(keys).size).toBe(2);
    for (const selector of ['#field-2', 'tr:nth-child(3) > td', 'main > h2', ':is(h1, h2)', '#party-label-0']) {
      expect(normaliseTarget(selector)).toBe(selector);
    }
    expect(new Set(['h2', 'h3', 'h4'].map(normaliseTarget)).size).toBe(3);
  });

  test('masks counter-numbered framework ids and encapsulation attributes', () => {
    expect(normaliseTarget('#mat-input-3')).toBe(normaliseTarget('#mat-input-17'));
    expect(normaliseTarget('#mat-input-17')).toBe('#mat-input-#');
    expect(normaliseTarget('#mat-mdc-checkbox-3-input')).toBe('#mat-mdc-checkbox-#-input');
    expect(normaliseTarget('#mat-select-value-11')).toBe('#mat-select-value-#');
    expect(normaliseTarget('#mat-option-4, #mat-radio-2, #cdk-overlay-0')).toBe('#mat-option-#, #mat-radio-#, #cdk-overlay-#');
    expect(normaliseTarget('div.ng-tns-c1234-5')).toBe('div.ng-tns-c#-#');
    expect(normaliseTarget('div.ng-tns-c12-5')).toBe('div.ng-tns-c#-#');
    expect(normaliseTarget('div.ng-tns-c7-0')).toBe(normaliseTarget('div.ng-tns-c345-11'));
    expect(normaliseTarget('#collection-item-4')).toBe('#collection-item-#');
    expect(normaliseTarget('[_ngcontent-ng-c1234567] > span[_nghost-abc-c12]')).toBe('[_ngcontent-ng-c#] > span[_nghost-abc-c#]');
    expect(normaliseTarget('#format-input-3')).toBe('#format-input-3');
  });

  test('stores occurrences and reports a known finding that occurs more often', () => {
    const before = buildBaseline([
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-1'] }]),
    ]);
    expect(before.version).toBe(2);
    expect(before.findings[0]).toMatchObject({ where: '#mat-input-#', occurrences: 1 });

    const now = [
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-1', '#mat-input-12'] }]),
    ];
    const comparison = compareWithBaseline(now, before, 'b.json');

    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.newFindings).toEqual([]);
    expect(comparison.increasedFindings.map((finding) => [finding.where, finding.baselineOccurrences, finding.count])).toEqual([
      ['#mat-input-#', 1, 2],
    ]);
    const unchanged = [
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-3'] }]),
    ];
    expect(compareWithBaseline(unchanged, before, 'b.json')).toMatchObject({ increasedFindings: [], newFindings: [] });
  });

  test('reports a needs-review item in the baseline that is now a violation as escalated', () => {
    const before = buildBaseline([
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'color-contrast', targets: ['#name'], review: true }]),
    ]);
    const now = [
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'color-contrast', targets: ['#name'] }]),
    ];

    const comparison = compareWithBaseline(now, before, 'b.json');

    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.newFindings).toEqual([]);
    expect(comparison.escalatedFindings.map((finding) => finding.rule)).toEqual(['color-contrast']);
    const stillReview = compareWithBaseline(
      [
        summaryEntry('Results', ['axe']),
        engineEntry('axe', 'Results', [{ rule: 'color-contrast', targets: ['#name'], review: true }]),
      ],
      before,
      'b.json'
    );
    if (!stillReview.baselineFound) throw new Error('expected a baseline');
    expect(stillReview.escalatedFindings).toEqual([]);
  });

  test('still reads a version 1 baseline without occurrences and reports no increase from it', async () => {
    const dir = await tempDir();
    const file = path.join(dir, 'v1.json');
    const v2 = buildBaseline([
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-1'] }]),
    ]);
    const v1 = {
      ...v2,
      version: 1,
      findings: v2.findings.map((finding) => {
        const withoutOccurrences: Record<string, unknown> = { ...finding };
        delete withoutOccurrences.occurrences;
        return withoutOccurrences;
      }),
    };
    await fs.writeFile(file, JSON.stringify(v1));

    const baseline = await readBaseline(file);
    expect(baseline?.version).toBe(1);
    const comparison = compareWithBaseline(
      [
        summaryEntry('Results', ['axe']),
        engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-1', '#mat-input-2'] }]),
      ],
      baseline!,
      'v1.json'
    );
    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.increasedFindings).toEqual([]);
    expect(comparison.newFindings).toEqual([]);
    expect(isFindingsBaseline({ ...v2, findings: [{ ...v2.findings[0], occurrences: 'many' }] })).toBe(false);
  });

  test('lists findings without a record of completed engines as not covered instead of dropping them', () => {
    const entries = [
      engineEntry('axe', 'Login', [{ rule: 'label', targets: [] }]),
      summaryEntry('Results', ['axe']),
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#a'] }]),
    ];
    expect(collectUncoveredScopes(entries)).toEqual([{ scope: 'Case list / Login', engines: ['axe'], noCoverageRecord: true }]);

    const before = buildBaseline(entries);
    const comparison = compareWithBaseline(entries, before, 'b.json');
    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.notInBaseline).toEqual([
      { scope: 'Case list / Login', engines: ['axe'], enginesWithoutCoverageRecord: ['axe'] },
    ]);
    expect(buildBaselineSectionHtml(comparison)).toContain(
      'findings for axe published without a record of which engines completed'
    );
  });

  test('lists a page state once when it is outside the baseline for one engine and lacks a coverage record for another', () => {
    const before = buildBaseline([summaryEntry('Results', ['axe'])]);
    const now = [
      summaryEntry('Results', ['axe', 'reflow']),
      engineEntry('keyboard', 'Results', [{ rule: 'focus-not-visible', targets: ['#save'] }]),
    ];

    const comparison = compareWithBaseline(now, before, '/baseline.json');

    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.notInBaseline).toEqual([
      { scope: 'Case list / Results', engines: ['keyboard', 'reflow'], enginesWithoutCoverageRecord: ['keyboard'] },
    ]);
    const html = buildBaselineSectionHtml(comparison);
    expect(html).toContain('Not covered by the baseline (1)');
    expect(html.match(/Case list \/ Results/g)).toHaveLength(1);
  });

  test('reads coverage from any entry that records its engines', () => {
    const login: BaselineSourceEntry = { ...engineEntry('axe', 'Login', [{ rule: 'label', targets: [] }]), engines: ['axe'] };
    expect(collectUncoveredScopes([login])).toEqual([]);
    const before = buildBaseline([login]);
    expect(before.scopes).toEqual({ 'Case list / Login': ['axe'] });
    const comparison = compareWithBaseline(
      [{ ...engineEntry('axe', 'Login', [{ rule: 'region', targets: [] }]), engines: ['axe'] }],
      before,
      'b.json'
    );
    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.newFindings.map((finding) => finding.rule)).toEqual(['region']);
    expect(comparison.resolvedFindings.map((finding) => finding.rule)).toEqual(['label']);
  });

  test('ignores engine entries left from an earlier attempt of the same test', () => {
    const entries: BaselineSourceEntry[] = [
      { ...summaryEntry('Results', ['axe']), testId: 't1', auditStartedAt: '2026-12-05T10:05:00.000Z' },
      {
        ...engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#old'] }]),
        testId: 't1',
        publishedAt: '2026-12-05T10:00:01.000Z',
      },
      {
        ...engineEntry('reflow', 'Results', [{ rule: 'reflow-overflow', targets: ['#wide'] }]),
        testId: 't1',
        publishedAt: '2026-12-05T10:05:02.000Z',
      },
    ];
    expect(currentEntries(entries).map((entry) => entry.engine)).toEqual(['summary', 'reflow']);
    expect(collectFingerprints(entries).map((finding) => finding.rule)).toEqual(['reflow-overflow']);
  });

  test('reports a new finding and a removed one only where the baseline and this run both ran the engine', () => {
    const before = buildBaseline(
      [
        summaryEntry('Results', ['axe', 'keyboard']),
        engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#name'] }]),
        engineEntry('keyboard', 'Results', [{ rule: 'focus-not-visible', targets: ['#save'] }]),
      ],
      '2026-12-01T00:00:00.000Z'
    );
    // This run: axe only (keyboard errored or was not selected), a new axe finding, the old one fixed.
    const now = [summaryEntry('Results', ['axe']), engineEntry('axe', 'Results', [{ rule: 'image-alt', targets: ['img.logo'] }])];

    const comparison = compareWithBaseline(now, before, '/baseline.json');

    expect(comparison.baselineFound).toBe(true);
    if (!comparison.baselineFound) return;
    expect(comparison.newFindings.map((finding) => finding.rule)).toEqual(['image-alt']);
    expect(comparison.resolvedFindings.map((finding) => finding.rule)).toEqual(['label']);
    expect(comparison.notInBaseline).toEqual([]);
  });

  test('does not call findings on an unbaselined page state new', () => {
    const before = buildBaseline([summaryEntry('Results', ['axe'])]);
    const now = [
      summaryEntry('Results', ['axe']),
      summaryEntry('Empty state', ['axe', 'reflow']),
      engineEntry('axe', 'Empty state', [{ rule: 'label', targets: ['#name'] }]),
    ];

    const comparison = compareWithBaseline(now, before, '/baseline.json');

    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.newFindings).toEqual([]);
    expect(comparison.notInBaseline).toEqual([{ scope: 'Case list / Empty state', engines: ['axe', 'reflow'] }]);
  });

  test('reports accessibility tree changes on synthetic data as added and removed lines', () => {
    const synthetic = (tree: string): BaselineSourceEntry => ({
      ...summaryEntry('Results', ['axe'], tree),
      context: { dataMode: 'synthetic' },
    });
    const before = buildBaseline([synthetic('- heading "Cases"\n- button "Apply"\n- link "Next"')]);
    const now = [synthetic('- heading "Cases"\n- button\n- link "Next"')];

    const comparison = compareWithBaseline(now, before, '/baseline.json');

    if (!comparison.baselineFound) throw new Error('expected a baseline');
    expect(comparison.treeChanges).toEqual([
      {
        scope: 'Case list / Results (dataMode=synthetic)',
        added: ['- button'],
        removed: ['- button "Apply"'],
        htmlFileName: 'Results-summary.html',
      },
    ]);
  });

  test('diffs lines as a multiset so a lost repeated row still shows', () => {
    expect(diffLines('a\nrow\nrow', 'row\na')).toEqual({ added: [], removed: ['row'] });
  });

  test('ignores a missing or foreign baseline file', async () => {
    const dir = await tempDir();
    expect(await readBaseline(path.join(dir, 'missing.json'))).toBeUndefined();
    await fs.writeFile(path.join(dir, 'other.json'), JSON.stringify({ findings: [] }));
    expect(await readBaseline(path.join(dir, 'other.json'))).toBeUndefined();
  });

  test('rejects every structurally broken baseline the comparison would trip over', () => {
    const valid = buildBaseline([summaryEntry('Results', ['axe'], '- heading "x"')]);
    expect(isFindingsBaseline(valid)).toBe(true);
    for (const broken of [
      { ...valid, trees: null },
      { ...valid, findings: [null] },
      { ...valid, findings: [{ key: 1 }] },
      { ...valid, scopes: { s: 3 } },
      { ...valid, generatedAt: 5 },
    ]) {
      expect(isFindingsBaseline(broken)).toBe(false);
    }
  });

  test('keeps a tree as text only for synthetic data, otherwise a hash that still detects a change', () => {
    const live = (tree: string): BaselineSourceEntry => ({
      ...summaryEntry('Live', ['axe'], tree),
      context: { dataMode: 'live' },
    });
    const baseline = buildBaseline([live('- heading "Jane Doe"')]);
    expect(JSON.stringify(baseline)).not.toContain('Jane Doe');

    const unchanged = compareWithBaseline([live('- heading "Jane Doe"')], baseline, '/b.json');
    const changed = compareWithBaseline([live('- heading "John Doe"')], baseline, '/b.json');

    if (!unchanged.baselineFound || !changed.baselineFound) throw new Error('expected a baseline');
    expect(unchanged.treeChanges).toEqual([]);
    expect(changed.treeChanges).toEqual([
      { scope: 'Case list / Live (dataMode=live)', added: [], removed: [], hashedOnly: true, htmlFileName: 'Live-summary.html' },
    ]);
  });

  test('keeps the tree as text for mocked data modes and hashes it when no data mode is recorded', () => {
    expect(['synthetic', 'mocked-backend', 'mocked-case-data-and-welsh-translations'].every(isSyntheticDataMode)).toBe(true);
    expect([undefined, 'live', 'real', 'synthetic-ish'].some(isSyntheticDataMode)).toBe(false);
    const withMode = (pageState: string, dataMode?: string): BaselineSourceEntry => ({
      ...summaryEntry(pageState, ['axe'], `- heading "${pageState}"`),
      ...(dataMode ? { context: { dataMode } } : {}),
    });
    const baseline = buildBaseline([withMode('Mocked', 'mocked-backend'), withMode('Unknown')]);
    expect(baseline.trees['Case list / Mocked (dataMode=mocked-backend)']).toBe('- heading "Mocked"');
    expect(baseline.trees['Case list / Unknown']).toMatch(/^sha256:/);
  });

  test('marks increased and escalated findings in the CSV', () => {
    const fingerprints = collectFingerprints([engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#a', '#b'] }])]);
    const csv = toFindingsCsv(fingerprints, new Set(), new Map([[fingerprints[0].key, ['increased', 'escalated']]]));
    const [header, row] = csv.trim().split('\n');
    expect(header.endsWith('"New since baseline","Change since baseline"')).toBe(true);
    expect(row.endsWith('"no","increased and escalated"')).toBe(true);
  });

  test('writes a CSV that a spreadsheet cannot run as a formula', () => {
    const csv = toFindingsCsv(
      collectFingerprints([engineEntry('axe', 'Results', [{ rule: 'label', targets: ['=HYPERLINK("x")'] }])]),
      new Set()
    );
    const [header, row] = csv.trim().split('\n');
    expect(header).toContain('"New since baseline"');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row.endsWith('"no",""')).toBe(true);
    const padded = toFindingsCsv(collectFingerprints([engineEntry('axe', 'Results', [{ rule: 'label', targets: [' =1+1'] }])]));
    expect(padded).toContain(`"' =1+1"`);
  });

  test('escapes finding text in the index section', () => {
    const html = buildBaselineSectionHtml({
      baselineFound: true,
      baselinePath: '/b.json',
      generatedAt: 'then',
      newFindings: collectFingerprints([engineEntry('axe', '<script>', [{ rule: 'label', targets: ['<b>'] }])]),
      increasedFindings: [],
      escalatedFindings: [],
      resolvedFindings: [],
      treeChanges: [],
      notInBaseline: [],
    });
    expect(html).toContain('New since baseline (1)');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
  });

  test('shows increased and escalated findings in the index section', () => {
    const [finding] = collectFingerprints([
      engineEntry('axe', 'Results', [{ rule: 'label', targets: ['#mat-input-1', '#mat-input-2'] }]),
    ]);
    const html = buildBaselineSectionHtml({
      baselineFound: true,
      baselinePath: 'b.json',
      generatedAt: 'then',
      newFindings: [],
      increasedFindings: [{ ...finding, baselineOccurrences: 1 }],
      escalatedFindings: [finding],
      resolvedFindings: [],
      treeChanges: [],
      notInBaseline: [],
    });
    expect(html).toContain('Occurring more often than in the baseline (1)');
    expect(html).toContain('1 then, 2 now');
    expect(html).toContain('Review items that are now issues (1)');
  });
});

test.describe('deterministic accessibility test data', { tag: '@svc-internal' }, () => {
  test.afterEach(() => releaseAccessibilityTestDataSeed());

  const sample = (titlePath: string[]) => {
    seedAccessibilityTestData(titlePath);
    return [faker.person.fullName(), faker.lorem.word(), faker.number.int({ min: 1000, max: 9999 })];
  };

  test('gives the same faker output for the same test and different output for another', () => {
    const caseList = ['accessibility/webapp.a11y.spec.ts', 'webapp unified accessibility audit', 'case list - results'];
    const taskList = ['accessibility/webapp.a11y.spec.ts', 'webapp unified accessibility audit', 'task list - results'];
    const first = sample(caseList);
    const again = sample(caseList);
    const other = sample(taskList);
    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
  });

  test('gives faker a random seed again when released', () => {
    const title = ['a.spec.ts', 'seeded'];
    const seeded = sample(title);
    releaseAccessibilityTestDataSeed();
    const released = [faker.person.fullName(), faker.lorem.word(), faker.number.int({ min: 1000, max: 9999 })];
    releaseAccessibilityTestDataSeed();
    const releasedAgain = [faker.person.fullName(), faker.lorem.word(), faker.number.int({ min: 1000, max: 9999 })];
    expect([released, releasedAgain].some((value) => JSON.stringify(value) !== JSON.stringify(seeded))).toBe(true);
  });
});

test.describe('evidence index with a baseline', { tag: '@svc-internal' }, () => {
  test('adopting this run as the baseline makes the next run report only what changed', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    // The baseline is read once per path per process, so the adopted copy gets a path of its own.
    const firstBaseline = path.join(await tempDir(), 'none.json');
    const adoptedBaseline = path.join(await tempDir(), 'baseline.json');
    const publish = (prefix: string, entry: Parameters<typeof publishAccessibilityEvidence>[1]['entry']) =>
      publishAccessibilityEvidence(testInfo, { attachmentPrefix: prefix, entry, html: '<p>x</p>', json: {} });
    const summary = { engine: 'summary' as const, feature: 'F', pageState: 'S', violationCount: 0, rules: [], targets: [] };

    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: firstBaseline }, async () => {
      await publish('summary', { ...summary, engines: ['axe'], accessibilityTree: '- heading "S"' });
      await publish('axe', {
        engine: 'axe',
        feature: 'F',
        pageState: 'S',
        violationCount: 1,
        rules: ['label'],
        targets: ['#name'],
        findings: [{ rule: 'label', targets: ['#name'] }],
      });
      const firstIndex = await fs.readFile(path.join(evidenceDir, 'index.html'), 'utf8');
      expect(firstIndex).toContain('No baseline found');
      expect(await fs.readFile(path.join(evidenceDir, FINDINGS_CSV_FILE), 'utf8')).toContain('"label"');

      await fs.copyFile(path.join(evidenceDir, FINDINGS_FINGERPRINTS_FILE), adoptedBaseline);
    });

    const secondDir = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: secondDir, PW_A11Y_BASELINE_FILE: adoptedBaseline }, async () => {
      await publish('summary', { ...summary, engines: ['axe'], accessibilityTree: '- heading "S changed"' });
      await publish('axe', {
        engine: 'axe',
        feature: 'F',
        pageState: 'S',
        violationCount: 2,
        rules: ['label', 'image-alt'],
        targets: ['#name', 'img'],
        findings: [
          { rule: 'label', targets: ['#name'] },
          { rule: 'image-alt', targets: ['img.logo'] },
        ],
      });
      const index = await fs.readFile(path.join(secondDir, 'index.html'), 'utf8');
      expect(index).toContain('New since baseline (1)');
      expect(index).toContain('axe: image-alt');
      expect(index).toContain('Accessibility tree changed (1)');
      expect(index).toContain('Gone since baseline (0)');
    });
  });
});

test.describe('adoptable fingerprints file', { tag: '@svc-internal' }, () => {
  test('is written as the repository Prettier config formats it at the baseline path', async () => {
    const testInfo = test.info();
    const evidenceDir = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, async () => {
      await publishAccessibilityEvidence(testInfo, {
        attachmentPrefix: 'summary',
        entry: {
          engine: 'summary',
          feature: 'F',
          pageState: 'S',
          violationCount: 0,
          rules: [],
          targets: [],
          engines: ['axe', 'keyboard'],
          accessibilityTree: '- heading "S"',
          context: { dataMode: 'mocked-backend' },
        },
        html: '<p>x</p>',
        json: {},
      });
      await publishAccessibilityEvidence(testInfo, {
        attachmentPrefix: 'axe',
        entry: {
          engine: 'axe',
          feature: 'F',
          pageState: 'S',
          violationCount: 1,
          rules: ['label'],
          targets: ['#name'],
          findings: [{ rule: 'label', targets: ['#name'] }],
          context: { dataMode: 'mocked-backend' },
        },
        html: '<p>x</p>',
        json: {},
      });
    });

    const written = await fs.readFile(path.join(evidenceDir, FINDINGS_FINGERPRINTS_FILE), 'utf8');
    const target = path.resolve(DEFAULT_BASELINE_FILE);
    const options = (await prettier.resolveConfig(target)) ?? {};
    expect(await prettier.check(written, { ...options, filepath: target })).toBe(true);
    expect(JSON.parse(written).scopes).toEqual({ 'F / S (dataMode=mocked-backend)': ['axe', 'keyboard'] });
  });

  test('names the adoption target relative to the repository', async () => {
    const testInfo = test.info();
    expect(displayBaselinePath(path.resolve(DEFAULT_BASELINE_FILE))).toBe(DEFAULT_BASELINE_FILE);
    expect(displayBaselinePath('/elsewhere/baseline.json', '/repo')).toBe('/elsewhere/baseline.json');

    const evidenceDir = await tempDir();
    const relativeMissing = 'playwright_tests_new/E2E/testData/accessibility/missing-for-unit-test.json';
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: relativeMissing }, () =>
      publishAccessibilityEvidence(testInfo, {
        attachmentPrefix: 'axe',
        entry: { engine: 'axe', feature: 'F', pageState: 'S', violationCount: 0, rules: [], targets: [] },
        html: '<p>x</p>',
        json: {},
      })
    );
    const index = await fs.readFile(path.join(evidenceDir, 'index.html'), 'utf8');
    expect(index).toContain(`<code>${relativeMissing}</code>`);
    expect(index).not.toContain(process.cwd());
    const comparison = JSON.parse(await fs.readFile(path.join(evidenceDir, FINDINGS_COMPARISON_FILE), 'utf8'));
    expect(comparison.baselinePath).toBe(relativeMissing);
  });
});

test.describe('evidence index robustness', { tag: '@svc-internal' }, () => {
  test('a broken baseline file leaves publishing working', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    const baselinePath = path.join(await tempDir(), 'broken.json');
    await fs.writeFile(baselinePath, JSON.stringify({ version: 1, generatedAt: 'x', scopes: {}, findings: [], trees: null }));

    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: baselinePath }, () =>
      publishAccessibilityEvidence(testInfo, {
        attachmentPrefix: 'axe',
        entry: { engine: 'axe', feature: 'F', pageState: 'S', violationCount: 0, rules: [], targets: [] },
        html: '<p>x</p>',
        json: {},
      })
    );

    expect(await fs.readFile(path.join(evidenceDir, 'index.html'), 'utf8')).toContain('No baseline found');
  });

  test('concurrent publishes leave a complete fingerprints file and no temporary files', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, () =>
      Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          publishAccessibilityEvidence(testInfo, {
            attachmentPrefix: `axe-${index}`,
            entry: {
              engine: 'axe',
              feature: 'F',
              pageState: `S${index}`,
              violationCount: 1,
              rules: ['label'],
              targets: [`#field-${index}`],
              findings: [{ rule: 'label', targets: [`#field-${index}`] }],
            },
            html: '<p>x</p>',
            json: {},
          })
        )
      )
    );

    const fingerprints = JSON.parse(await fs.readFile(path.join(evidenceDir, FINDINGS_FINGERPRINTS_FILE), 'utf8'));
    expect(fingerprints.findings).toHaveLength(8);
    expect((await fs.readdir(evidenceDir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  test('finalization uses only the current run in a reused evidence directory', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    const publish = (pageState: string, runId: string) =>
      withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_EVIDENCE_RUN_ID: runId }, () =>
        publishAccessibilityEvidence(testInfo, {
          attachmentPrefix: pageState,
          entry: { engine: 'summary', pageState, engines: ['axe'], violationCount: 0, rules: [], targets: [] },
          html: '',
          json: {},
        })
      );
    await publish('old', 'previous-run');
    await publish('current', 'current-run');
    const manifestPath = path.join(evidenceDir, 'manifest.json');
    await expect(fs.access(manifestPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_EVIDENCE_RUN_ID: 'current-run' }, finalizeAccessibilityEvidence);
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as PublishedAccessibilityEvidenceEntry[];
    expect(manifest.map(({ pageState }) => pageState)).toEqual(['current']);
  });

  test('publishes a page-level interaction finding with no targets', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, () =>
      attachInteractionEvidence(testInfo, {
        engine: 'keyboard',
        attachmentPrefix: 'kbd',
        feature: 'F',
        pageState: 'S',
        url: 'http://localhost/',
        findings: [{ rule: 'skip-link-not-working', message: 'Private Person' }],
        details: {},
      })
    );
    const manifest = JSON.parse(
      await fs.readFile(path.join(evidenceDir, 'manifest.json'), 'utf8')
    ) as PublishedAccessibilityEvidenceEntry[];
    expect(manifest[0].findings).toEqual([
      {
        rule: 'skip-link-not-working',
        targets: [],
        summary: 'Finding details withheld for this data mode.',
        anchor: 'finding-1',
      },
    ]);
    expect(await fs.readFile(path.join(evidenceDir, FINDINGS_CSV_FILE), 'utf8')).toContain('"(page)"');
  });
});

test.describe('page summary handover', { tag: '@svc-internal' }, () => {
  test('withholds a readable tree from live summary artifacts', async ({ page }, testInfo) => {
    const evidenceDir = await tempDir();
    await page.setContent(shell('<h1>Public heading</h1>'));
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir }, () =>
      attachAccessibilityPageSummaryEvidence(page, testInfo, {
        feature: 'F',
        pageState: 'S',
        strict: false,
        url: page.url(),
        context: { dataMode: 'live' },
        outcomes: [],
        handover: { manualChecks: [], accessibilityTree: '- heading "Private Person"' },
      })
    );
    const files = (await fs.readdir(evidenceDir)).filter((name) => name.includes('page-summary') && /\.(html|json)$/.test(name));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const name of files) expect(await fs.readFile(path.join(evidenceDir, name), 'utf8')).not.toContain('Private Person');
  });

  test('publishes the checklist, the tree and only the engines that completed', async ({ page }, testInfo) => {
    const evidenceDir = await tempDir();
    await page.setContent(shell('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Logo" width="5" height="5">'));
    const handover = await collectReviewHandover(page, true);

    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, () =>
      attachAccessibilityPageSummaryEvidence(page, testInfo, {
        feature: 'F',
        pageState: 'S',
        strict: false,
        url: page.url(),
        outcomes: [
          { engine: 'axe', status: 'passed', issueCount: 0, rules: [] },
          { engine: 'keyboard', status: 'error', issueCount: 1, rules: ['engine-execution'] },
        ],
        handover,
        context: { dataMode: 'synthetic' },
        auditStartedAt: '2026-12-05T10:00:00.000Z',
      })
    );

    const manifest = JSON.parse(
      await fs.readFile(path.join(evidenceDir, 'manifest.json'), 'utf8')
    ) as PublishedAccessibilityEvidenceEntry[];
    const entry = manifest.find((item) => item.engine === 'summary');
    expect(entry?.engines).toEqual(['axe']);
    expect(entry?.auditStartedAt).toBe('2026-12-05T10:00:00.000Z');
    expect(entry?.testId).toBe(testInfo.testId);
    expect(entry?.manualChecks?.some((check) => check.criterion === '1.1.1')).toBe(true);
    expect(entry?.accessibilityTree).toContain('img "Logo"');
    const html = await fs.readFile(path.join(evidenceDir, entry!.htmlFileName), 'utf8');
    expect(html).toContain('Still needs a person');
    expect(html).toContain('1.1.1 Text alternatives');
  });
});

test.describe('audit to page summary', { tag: '@svc-internal' }, () => {
  test('publishes the handover and the audit start time with the page summary', async ({ page }, testInfo) => {
    const evidenceDir = await tempDir();
    await page.setContent(shell('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Logo" width="5" height="5">'));
    const previousEngines = {
      A11Y_ENGINES: process.env.A11Y_ENGINES,
      PLAYWRIGHT_A11Y_ENGINES: process.env.PLAYWRIGHT_A11Y_ENGINES,
    };
    delete process.env.A11Y_ENGINES;
    delete process.env.PLAYWRIGHT_A11Y_ENGINES;
    const before = new Date().toISOString();
    try {
      await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, () =>
        auditAccessibilityPage(page, testInfo, {
          defaultEngines: ['wave-like'],
          feature: 'Audit',
          pageState: 'Handover',
          context: { dataMode: 'mocked-backend' },
        })
      );
    } finally {
      for (const [key, value] of Object.entries(previousEngines)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    const manifest = JSON.parse(
      await fs.readFile(path.join(evidenceDir, 'manifest.json'), 'utf8')
    ) as PublishedAccessibilityEvidenceEntry[];
    const entry = manifest.find((item) => item.engine === 'summary');
    expect(entry?.context).toEqual({ dataMode: 'mocked-backend' });
    expect(entry?.engines).toEqual(['wave-like']);
    expect(entry?.auditStartedAt).toBeDefined();
    expect(entry!.auditStartedAt! >= before).toBe(true);
    expect(entry?.manualChecks?.some((check) => check.criterion === '1.1.1')).toBe(true);
    expect(entry?.accessibilityTree).toContain('img "Logo"');
  });
});
