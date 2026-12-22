import * as fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { buildAtceCoverage } from '../../E2E/utils/accessibility/atceCoverage';

import {
  auditAccessibilityPage,
  isAccessibilityStrictMode,
  resolveAccessibilityEngines,
  type AccessibilityEngine,
} from '../../E2E/utils/accessibility/accessibilityAudit';

import {
  attachAccessibilityPageSummaryEvidence,
  collectScreenReaderLikeAccessibilityViolations,
} from '../../E2E/utils/accessibility/screenReaderLikeAccessibility';

const defaultEngines: AccessibilityEngine[] = ['axe', 'wave-like', 'screen-reader', 'lighthouse'];

test.describe('Unified accessibility audit contract', { tag: '@svc-internal' }, () => {
  test('keeps checks with their own ATCE criterion', () => {
    const cases = buildAtceCoverage(
      [],
      [
        { criterion: 2, name: 'Date of birth hint', status: 'passed' },
        { criterion: 3, name: 'Validation error', status: 'passed' },
      ]
    );
    expect(cases.find((item) => item.criterion === 'ATCE-2')?.checks.map(({ name }) => name)).toEqual(['Date of birth hint']);
  });
  test('marks a title and heading mismatch as an ATCE-16 failure', () => {
    const cases = buildAtceCoverage([{ engine: 'wave-like', status: 'issues-found', rules: ['document-title-h1'] }], []);
    expect(cases.find((item) => item.criterion === 'ATCE-16')).toMatchObject({
      status: 'failed',
      checks: expect.arrayContaining([expect.objectContaining({ status: 'failed', rules: ['document-title-h1'] })]),
    });
  });
  test('marks a missing error title prefix as an ATCE-16 failure from the screen-reader scanner', () => {
    const cases = buildAtceCoverage([{ engine: 'screen-reader', status: 'issues-found', rules: ['error-title-prefix'] }], []);
    expect(cases.find((item) => item.criterion === 'ATCE-16')).toMatchObject({
      status: 'failed',
      checks: expect.arrayContaining([expect.objectContaining({ status: 'failed', rules: ['error-title-prefix'] })]),
    });
  });

  const previousEngines = process.env.A11Y_ENGINES;
  const previousPlaywrightEngines = process.env.PLAYWRIGHT_A11Y_ENGINES;
  const previousExcludedEngines = process.env.A11Y_EXCLUDE_ENGINES;
  const previousStrict = process.env.A11Y_STRICT;

  test.afterEach(() => {
    restoreEnv('A11Y_ENGINES', previousEngines);
    restoreEnv('PLAYWRIGHT_A11Y_ENGINES', previousPlaywrightEngines);
    restoreEnv('A11Y_EXCLUDE_ENGINES', previousExcludedEngines);
    restoreEnv('A11Y_STRICT', previousStrict);
  });

  test('skips an unselected engine lane without publishing clean coverage', async () => {
    process.env.A11Y_ENGINES = 'lighthouse';
    let reason = '';
    const info = {
      skip: (_condition: boolean, description: string) => {
        reason = description;
        throw new Error('skipped');
      },
      attach: async () => {
        throw new Error('must not publish');
      },
    } as unknown as TestInfo;
    await expect(
      auditAccessibilityPage({} as Page, info, {
        defaultEngines: ['axe'],
        feature: 'query',
        pageState: 'form',
      })
    ).rejects.toThrow('skipped');
    expect(reason).toContain('No accessibility engines selected');
  });

  test('records error-summary focus before the keyboard engine changes focus', async ({ page }, testInfo) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-summary-focus-'));
    const previousDirectory = process.env.PW_A11Y_EVIDENCE_DIR;
    const previousRunId = process.env.PW_A11Y_EVIDENCE_RUN_ID;
    process.env.PW_A11Y_EVIDENCE_DIR = directory;
    delete process.env.PW_A11Y_EVIDENCE_RUN_ID;
    process.env.A11Y_ENGINES = 'keyboard';
    delete process.env.PLAYWRIGHT_A11Y_ENGINES;
    await page.setContent(
      '<!doctype html><html lang="en"><head><title>Error: Create case</title><style>a:focus,input:focus,button:focus{outline:3px solid #0b0c0c}</style></head><body><main><div class="govuk-error-summary" tabindex="-1"><h2>There is a problem</h2><a href="#field">Enter a value</a></div><label for="field">Name</label><input id="field" aria-invalid="true" aria-describedby="error"><span id="error">Enter a value</span><button type="button">Continue</button></main></body></html>'
    );
    await page.locator('.govuk-error-summary').focus();

    try {
      await auditAccessibilityPage(page, testInfo, {
        defaultEngines: ['keyboard'],
        requiredEngines: [],
        checkErrorSummary: true,
        feature: 'create case',
        pageState: 'required-field errors',
        continueAfterFindings: true,
      });
      const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
      const summary = manifest.find((entry: { engine: string }) => entry.engine === 'summary');
      expect(summary.checks).toContainEqual(
        expect.objectContaining({ name: 'ATCE-3: keyboard error summary to invalid field', status: 'passed' })
      );
    } finally {
      restoreEnv('PW_A11Y_EVIDENCE_DIR', previousDirectory);
      restoreEnv('PW_A11Y_EVIDENCE_RUN_ID', previousRunId);
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  for (const [engineSelection, excludedEngines, expectReflow] of [
    [undefined, undefined, false],
    ['all', undefined, false],
    ['axe', undefined, false],
    ['all,reflow', undefined, true],
    ['all,reflow', 'zoom', false],
  ] as const) {
    test(`reports reflow only when requested (${engineSelection ?? 'default'}, excluding ${excludedEngines ?? 'none'})`, async ({
      page,
    }, testInfo) => {
      restoreEnv('A11Y_ENGINES', engineSelection);
      restoreEnv('A11Y_EXCLUDE_ENGINES', excludedEngines);
      delete process.env.PLAYWRIGHT_A11Y_ENGINES;
      const previousDirectory = process.env.PW_A11Y_EVIDENCE_DIR;
      process.env.PW_A11Y_EVIDENCE_DIR = testInfo.outputPath('accessibility-evidence');

      try {
        await page.setContent(
          `<!doctype html><html lang="en"><head><title>Fixture</title><style>
             #wide { width: 480px; font-size: 19px; }
             @media (max-width: 700px) { #wide { font-size: 12px; } #save { display: none; } }
           </style></head><body><main><h1>Fixture</h1><p id="wide">Wide content</p>
             <button id="save" type="button">Save</button></main></body></html>`
        );
        const audit = auditAccessibilityPage(page, testInfo, {
          defaultEngines: ['axe', 'reflow'],
          checkNarrowViewport: true,
          feature: 'fixture',
          pageState: 'wide content',
        });
        if (expectReflow) await expect(audit).rejects.toThrow(/Accessibility issue\(s\) found/);
        else await audit;

        const attachment = testInfo.attachments.find(({ name }) => name === 'accessibility-audit-summary.json');
        expect(attachment?.body).toBeDefined();
        const summary = JSON.parse(attachment!.body!.toString());
        expect(summary.outcomes).toEqual([
          expect.objectContaining({ engine: 'axe', unexpectedIssueCount: 0 }),
          ...(expectReflow
            ? [
                expect.objectContaining({
                  engine: 'reflow',
                  status: 'issues-found',
                  rules: expect.arrayContaining(['reflow-320-horizontal-scroll', 'resize-text-control-missing']),
                  reviewRules: ['resize-text-shrunk'],
                }),
              ]
            : []),
        ]);
        expect(summary.checks).toEqual(
          expectReflow ? [expect.objectContaining({ name: '320px reflow preserves usable main content', status: 'failed' })] : []
        );
      } finally {
        restoreEnv('PW_A11Y_EVIDENCE_DIR', previousDirectory);
      }
    });
  }

  test('recognises Welsh skip links and rejects missing or unrelated targets', async () => {
    for (const [link, target, expected] of [
      ['<a class="govuk-skip-link" href="#main">Neidio i’r prif gynnwys</a>', '<main id="main"><h1>Hafan</h1></main>', []],
      [
        '<a class="govuk-skip-link" href="#missing">Neidio i’r prif gynnwys</a>',
        '<main><h1>Hafan</h1></main>',
        ['skip-link-target'],
      ],
      [
        '<a class="govuk-skip-link" href="http://localhost/#main">Neidio i’r prif gynnwys</a>',
        '<main id="main"><h1>Hafan</h1></main>',
        [],
      ],
      ['<a href="#aside">Help</a>', '<main><h1>Hafan</h1></main><aside id="aside">Help</aside>', ['skip-link']],
      ['<a href="#%">Help</a><a href="#main">Neidio i’r prif gynnwys</a>', '<main id="main"><h1>Hafan</h1></main>', []],
      ['<a class="govuk-skip-link" href="#%">Neidio i’r prif gynnwys</a>', '<main><h1>Hafan</h1></main>', ['skip-link-target']],
    ] as const) {
      const dom = new JSDOM(
        `<html lang="cy"><head><title>Hafan</title></head><body class="govuk-template__body">${link}${target}</body></html>`,
        { runScripts: 'outside-only', url: 'http://localhost/' }
      );
      dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 100, height: 20 }] as unknown as DOMRectList;
      const page = {
        url: () => 'http://localhost/',
        evaluate: async (callback: () => unknown) => dom.window.eval(`(${callback.toString()})()`),
      } as unknown as Page;
      try {
        const evidence = await collectScreenReaderLikeAccessibilityViolations(page);
        expect(evidence.violations.filter((item) => item.rule.startsWith('skip-link')).map((item) => item.rule)).toEqual(
          expected
        );
      } finally {
        dom.window.close();
      }
    }
  });

  test('does not report an idle empty live region as an accessibility defect', async () => {
    const dom = new JSDOM(
      '<html lang="en"><head><title>Page</title></head><body class="govuk-template__body"><a href="#main">Skip to main content</a><main id="main"><div role="status" aria-live="polite"></div></main></body></html>',
      { runScripts: 'outside-only', url: 'http://localhost/' }
    );
    dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 100, height: 20 }] as unknown as DOMRectList;
    const page = {
      url: () => 'http://localhost/',
      evaluate: async (callback: () => unknown) => dom.window.eval(`(${callback.toString()})()`),
    } as unknown as Page;
    try {
      const evidence = await collectScreenReaderLikeAccessibilityViolations(page);
      expect(evidence.violations.some((item) => item.rule === 'live-region-empty')).toBe(false);
    } finally {
      dom.window.close();
    }
  });

  test('does not treat a different query-string route as the current skip-link target', async () => {
    const dom = new JSDOM(
      '<html lang="en"><head><title>Page</title></head><body class="govuk-template__body"><a class="govuk-skip-link" href="http://localhost/page?other#main">Skip to main content</a><main id="main"><h1>Page</h1></main></body></html>',
      { runScripts: 'outside-only', url: 'http://localhost/page?current' }
    );
    dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 100, height: 20 }] as unknown as DOMRectList;
    const page = {
      url: () => 'http://localhost/page?current',
      evaluate: async (callback: () => unknown) => dom.window.eval(`(${callback.toString()})()`),
    } as unknown as Page;
    try {
      const evidence = await collectScreenReaderLikeAccessibilityViolations(page);
      expect(evidence.violations.some((item) => item.rule === 'skip-link-target')).toBe(true);
    } finally {
      dom.window.close();
    }
  });

  test('publishes known findings separately from a clean page', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-known-'));
    const previousDir = process.env.PW_A11Y_EVIDENCE_DIR;
    process.env.PW_A11Y_EVIDENCE_DIR = dir;
    const attachments = new Map<string, string>();
    const info = {
      title: 'known page',
      attach: async (name: string, attachment: { body: string | Buffer }) => {
        attachments.set(name, String(attachment.body));
      },
    } as unknown as TestInfo;
    const page = {
      url: () => 'http://localhost/state',
      evaluate: async () => {
        throw new Error('no DOM');
      },
      screenshot: async () => Buffer.from('png'),
    } as unknown as Page;
    try {
      await attachAccessibilityPageSummaryEvidence(page, info, {
        feature: 'header',
        pageState: 'known',
        strict: false,
        url: page.url(),
        context: { scenarioId: 'header', language: 'cy' },
        outcomes: [
          {
            engine: 'axe',
            status: 'known-findings',
            issueCount: 2,
            knownIssueCount: 2,
            unexpectedIssueCount: 0,
            rules: ['label'],
          },
        ],
      });
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      expect(manifest[0]).toMatchObject({ status: 'known-findings', violationCount: 2 });
      expect(manifest[0].summary).toContain('2 known issue(s), 0 unexpected issue(s)');
      const summaryHtml = [...attachments.entries()].find(([name]) => name.endsWith('.html'))?.[1];
      expect(summaryHtml).toBeTruthy();
      const document = new JSDOM(summaryHtml).window.document;
      expect(document.documentElement.lang).toBe('en');
      expect(document.querySelector('meta[name="viewport"]')).not.toBeNull();
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(document.querySelector('main')?.id).toBe('evidence-content');
      const reportIndexFilename = process.env.PLAYWRIGHT_REPORT_INDEX_FILENAME || 'xui-playwright-a11y.html';
      expect(document.querySelector(`a[href="../${reportIndexFilename}"]`)).not.toBeNull();
      expect(document.querySelector('.panel details[open]')).toBeNull();
      await attachAccessibilityPageSummaryEvidence(page, info, {
        feature: 'header',
        pageState: 'failed-focus',
        strict: false,
        url: page.url(),
        outcomes: [{ engine: 'axe', status: 'passed', issueCount: 0, rules: [] }],
        checks: [{ name: 'focus restoration', status: 'failed', message: 'Focus lost' }],
      });
      const updatedManifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      expect(updatedManifest.find((entry: { pageState: string }) => entry.pageState === 'failed-focus')).toMatchObject({
        status: 'issues-found',
        rules: ['behavior:focus restoration'],
      });
    } finally {
      restoreEnv('PW_A11Y_EVIDENCE_DIR', previousDir);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('publishes engine errors and behavioral failures before rejecting the audit', async () => {
    delete process.env.A11Y_ENGINES;
    delete process.env.PLAYWRIGHT_A11Y_ENGINES;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'a11y-audit-'));
    const previousDir = process.env.PW_A11Y_EVIDENCE_DIR;
    process.env.PW_A11Y_EVIDENCE_DIR = dir;
    const attachments = new Map<string, string>();
    const info = {
      title: 'broken audit',
      attach: async (name: string, attachment: { body: string | Buffer }) => {
        attachments.set(name, String(attachment.body));
      },
    } as unknown as TestInfo;
    const page = {
      url: () => 'http://localhost/state',
      evaluate: async () => {
        throw new Error('scanner unavailable');
      },
      screenshot: async () => Buffer.from('png'),
    } as unknown as Page;
    try {
      await expect(
        auditAccessibilityPage(page, info, {
          defaultEngines: ['wave-like', 'lighthouse'],
          requiredEngines: [],
          feature: 'header',
          pageState: 'dialog',
          context: { scenarioId: 'dialog', language: 'cy' },
          checks: [
            {
              name: 'focus returns',
              run: async () => {
                throw new Error('focus stayed in dialog');
              },
            },
          ],
        })
      ).rejects.toThrow();
      const summary = JSON.parse(attachments.get('accessibility-audit-summary.json')!);
      expect(summary.outcomes).toHaveLength(2);
      expect(summary.outcomes.every((outcome: { status: string }) => outcome.status === 'error')).toBe(true);
      expect(summary.checks).toContainEqual({ name: 'focus returns', status: 'failed', message: 'focus stayed in dialog' });
      expect(summary.context).toEqual({ scenarioId: 'dialog', language: 'cy' });
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      expect(manifest[0]).toMatchObject({ status: 'error', context: summary.context });
      await expect(
        auditAccessibilityPage(page, info, {
          defaultEngines: ['lighthouse'],
          requiredEngines: [],
          feature: 'header',
          pageState: 'dialog',
          runLighthouse: async () => {
            throw new Error('Lighthouse unavailable');
          },
        })
      ).rejects.toThrow();
      expect(JSON.parse(attachments.get('accessibility-audit-summary.json')!).outcomes[0]).toMatchObject({
        engine: 'lighthouse',
        status: 'error',
        rules: ['engine-execution'],
        message: 'Lighthouse unavailable',
      });
    } finally {
      restoreEnv('PW_A11Y_EVIDENCE_DIR', previousDir);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('uses all default engines when no override is provided', () => {
    delete process.env.A11Y_ENGINES;
    delete process.env.PLAYWRIGHT_A11Y_ENGINES;

    expect(resolveAccessibilityEngines(defaultEngines)).toEqual(defaultEngines);
  });

  test('supports all, aliases, and duplicate engine requests', () => {
    process.env.A11Y_ENGINES = 'wave,axe,wave-like';

    expect(resolveAccessibilityEngines(defaultEngines)).toEqual(['wave-like', 'axe']);

    process.env.A11Y_ENGINES = 'all';
    expect(resolveAccessibilityEngines(defaultEngines)).toEqual(defaultEngines);

    process.env.A11Y_ENGINES = 'jaws,nvda,screenreader';
    expect(resolveAccessibilityEngines(defaultEngines)).toEqual(['screen-reader']);
  });

  test('filters requested engines to the page-state engines', () => {
    process.env.A11Y_ENGINES = 'axe,wave-like,screen-reader';
    expect(resolveAccessibilityEngines(['lighthouse'])).toEqual([]);

    process.env.A11Y_ENGINES = 'lighthouse';
    expect(resolveAccessibilityEngines(['axe', 'wave-like', 'screen-reader'])).toEqual([]);
    expect(resolveAccessibilityEngines(['lighthouse'])).toEqual(['lighthouse']);
  });

  test('rejects unknown engine names instead of silently running no audits', () => {
    process.env.A11Y_ENGINES = 'all,unknown-engine';

    expect(() => resolveAccessibilityEngines(defaultEngines)).toThrow(/Unsupported accessibility engine\(s\): unknown-engine/);

    process.env.A11Y_ENGINES = 'all';
    process.env.A11Y_EXCLUDE_ENGINES = 'unknown-engine';
    expect(() => resolveAccessibilityEngines(defaultEngines)).toThrow(/Unsupported accessibility engine\(s\): unknown-engine/);
  });

  test('applies explicit exclusions to both selected and required engines', () => {
    process.env.A11Y_ENGINES = 'axe,reflow';
    process.env.A11Y_EXCLUDE_ENGINES = 'wave,zoom';

    expect(resolveAccessibilityEngines(['axe', 'reflow'], ['wave-like'])).toEqual(['axe']);
  });

  test('uses report-only mode unless strict mode is explicitly enabled', () => {
    process.env.A11Y_STRICT = 'false';
    expect(isAccessibilityStrictMode()).toBe(false);

    process.env.A11Y_STRICT = 'true';
    expect(isAccessibilityStrictMode()).toBe(true);
  });
});

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
    return;
  }

  process.env[key] = value;
}
