import { expect, test } from '@playwright/test';
import type { AxeResults, Result } from 'axe-core';
import { ESLint } from 'eslint';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { summarizeAxeOutcome } from '../../E2E/utils/accessibility/accessibilityAudit';
import {
  buildBaselineSectionHtml,
  FINDINGS_CSV_FILE,
  FINDINGS_FINGERPRINTS_FILE,
  groupManualChecks,
  publishAccessibilityEvidence,
  type PublishedAccessibilityEvidenceEntry,
} from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';
import {
  buildBaseline,
  collectFingerprints,
  compareWithBaseline,
  currentEntries,
  diffLines,
  isFindingsBaseline,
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
import { attachAccessibilityPageSummaryEvidence } from '../../E2E/utils/accessibility/screenReaderLikeAccessibility';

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

const tempDir = () => fs.mkdtemp(path.join(os.tmpdir(), 'a11y-triage-'));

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

    const handover = await collectReviewHandover(page);

    expect(handover.manualChecks.find((check) => check.criterion === '1.1.1')).toMatchObject({ count: 1 });
    expect(handover.manualChecks.find((check) => check.criterion.startsWith('3.3.2'))).toMatchObject({ count: 1 });
    expect(handover.accessibilityTree).toContain('heading "Case #" [level=1]');
    expect(handover.accessibilityTree).toContain('textbox "Name"');
    expect(handover.accessibilityTree).not.toContain('Menu outside main');
  });

  test('falls back to the body when there is no main landmark', async ({ page }) => {
    await page.setContent('<!doctype html><html lang="en"><head><title>T</title></head><body><h1>No main</h1></body></html>');
    const handover = await collectReviewHandover(page);
    expect(handover.accessibilityTree).toContain('heading "No main"');
  });

  test('truncates a very long tree', () => {
    const tree = Array.from({ length: 450 }, (_, index) => `- listitem: row ${index}`).join('\n');
    const lines = normaliseAccessibilityTree(tree).split('\n');
    expect(lines).toHaveLength(401);
    expect(lines.at(-1)).toBe('# 50 more lines not shown');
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
  test('keys a finding by the masked selector and keeps the component for display', () => {
    const fingerprints = collectFingerprints([
      engineEntry('axe', 'Results', [
        { rule: 'label', targets: ['#mat-input-3', '#mat-input-7'], components: [null, null] },
        {
          rule: 'color-contrast',
          targets: ['tr:nth-child(2) > td', 'tr:nth-child(5) > td'],
          components: ['ccd-search-result', null],
        },
      ]),
      engineEntry('keyboard', 'Results', [{ rule: 'skip-link-not-working', targets: [] }]),
    ]);

    expect(fingerprints.map((finding) => [finding.rule, finding.where, finding.component, finding.count])).toEqual([
      ['color-contrast', 'tr:nth-child(#) > td', 'ccd-search-result', 2],
      ['label', '#mat-input-#', undefined, 2],
      ['skip-link-not-working', '(page)', undefined, 1],
    ]);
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

  test('writes a CSV that a spreadsheet cannot run as a formula', () => {
    const csv = toFindingsCsv(
      collectFingerprints([engineEntry('axe', 'Results', [{ rule: 'label', targets: ['=HYPERLINK("x")'] }])]),
      new Set()
    );
    const [header, row] = csv.trim().split('\n');
    expect(header).toContain('"New since baseline"');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row.endsWith('"no"')).toBe(true);
    const padded = toFindingsCsv(collectFingerprints([engineEntry('axe', 'Results', [{ rule: 'label', targets: [' =1+1'] }])]));
    expect(padded).toContain(`"' =#+#"`);
  });

  test('escapes finding text in the index section', () => {
    const html = buildBaselineSectionHtml({
      baselineFound: true,
      baselinePath: '/b.json',
      generatedAt: 'then',
      newFindings: collectFingerprints([engineEntry('axe', '<script>', [{ rule: 'label', targets: ['<b>'] }])]),
      resolvedFindings: [],
      treeChanges: [],
      notInBaseline: [],
    });
    expect(html).toContain('New since baseline (1)');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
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

  test('publishes a page-level interaction finding with no targets', async ({}, testInfo) => {
    const evidenceDir = await tempDir();
    await withEnv({ PW_A11Y_EVIDENCE_DIR: evidenceDir, PW_A11Y_BASELINE_FILE: path.join(evidenceDir, 'none.json') }, () =>
      attachInteractionEvidence(testInfo, {
        engine: 'keyboard',
        attachmentPrefix: 'kbd',
        feature: 'F',
        pageState: 'S',
        url: 'http://localhost/',
        findings: [{ rule: 'skip-link-not-working', message: 'Skip link did not move focus.' }],
        details: {},
      })
    );
    const manifest = JSON.parse(
      await fs.readFile(path.join(evidenceDir, 'manifest.json'), 'utf8')
    ) as PublishedAccessibilityEvidenceEntry[];
    expect(manifest[0].findings).toEqual([
      { rule: 'skip-link-not-working', targets: [], summary: 'Skip link did not move focus.', anchor: 'finding-1' },
    ]);
    expect(await fs.readFile(path.join(evidenceDir, FINDINGS_CSV_FILE), 'utf8')).toContain('"(page)"');
  });
});

test.describe('page summary handover', { tag: '@svc-internal' }, () => {
  test('publishes the checklist, the tree and only the engines that completed', async ({ page }, testInfo) => {
    const evidenceDir = await tempDir();
    await page.setContent(shell('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Logo" width="5" height="5">'));
    const handover = await collectReviewHandover(page);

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

test.describe('template accessibility lint config', { tag: '@svc-internal' }, () => {
  const lint = async (code: string, filePath: string) => {
    const eslint = new ESLint({ overrideConfigFile: 'eslint.templates-a11y.config.mjs' });
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages.map((message) => [message.ruleId, message.severity]);
  };

  test('warns on template accessibility problems without failing', async () => {
    expect(await lint('<img src="a.png"><div (click)="go()">Go</div>', 'src/app/probe/probe.component.html')).toEqual([
      ['@angular-eslint/template/alt-text', 1],
      ['@angular-eslint/template/click-events-have-key-events', 1],
      ['@angular-eslint/template/interactive-supports-focus', 1],
    ]);
  });

  test('lints inline component templates', async () => {
    const component =
      "import { Component } from '@angular/core';\n@Component({ selector: 'x-p', template: `<img src=\"a.png\">` })\nexport class P {}\n";
    expect(await lint(component, 'src/app/probe/probe.component.ts')).toEqual([['@angular-eslint/template/alt-text', 1]]);
  });

  test('accepts an accessible template', async () => {
    expect(
      await lint(
        '<label for="n">Name</label><input id="n" type="text"><button type="button" (click)="go()">Go</button>',
        'src/app/ok.component.html'
      )
    ).toEqual([]);
  });
});
