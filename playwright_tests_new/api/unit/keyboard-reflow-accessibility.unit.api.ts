import { expect, test } from '@playwright/test';
import { collectKeyboardAccessibilityFindings } from '../../E2E/utils/accessibility/keyboardAccessibility';
import { collectReflowAccessibilityFindings } from '../../E2E/utils/accessibility/reflowAccessibility';
import { findingsOutcome, resolveAccessibilityEngines } from '../../E2E/utils/accessibility/accessibilityAudit';
import { KEYBOARD_COVERAGE_RULES } from '../../E2E/utils/accessibility/keyboardAccessibility';

const GOOD_FOCUS_STYLE = `
  a:focus, button:focus, input:focus { outline: 3px solid #fd0; box-shadow: 0 4px #0b0c0c; }
`;

const skipLinkScript = `
  <script>
    document.querySelector('.govuk-skip-link').addEventListener('click', (event) => {
      const target = document.getElementById('main-content');
      if (!target) return;
      event.preventDefault();
      target.setAttribute('tabindex', '-1');
      target.focus();
    });
  </script>
`;

function page(body: string, style = GOOD_FOCUS_STYLE, script = skipLinkScript): string {
  return `<!doctype html><html lang="en"><head><title>Fixture</title><style>${style}</style></head>
    <body>
      <a class="govuk-skip-link" href="#main-content">Skip to main content</a>
      <main id="main-content"><h1>Fixture</h1>${body}</main>
      ${script}
    </body></html>`;
}

test.describe('keyboard accessibility engine', { tag: '@svc-internal' }, () => {
  test('passes a page whose controls are reachable, visibly focused and uncovered', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page('<a href="/one">First link</a><button type="button">Save</button><input aria-label="Name">')
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
    expect(evidence.completedCycle).toBe(true);
    expect(evidence.tabStops.map((stop) => stop.name)).toEqual(['Skip to main content', 'First link', 'Save', 'Name']);
  });

  test('reports a control whose focus looks identical to its unfocused state', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="invisible-focus">Save</button>',
        `${GOOD_FOCUS_STYLE} #invisible-focus:focus { outline: none; box-shadow: none; }`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([expect.objectContaining({ rule: 'focus-not-visible', selector: '#invisible-focus' })]);
  });

  test('reports a focused control that is entirely covered by other content', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<div style="height: 1500px"></div><button type="button" id="covered">Save</button>
         <div style="position: fixed; inset: 0; background: #fff;"></div>`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toContainEqual(['focus-obscured', '#covered']);
  });

  test('reports a tab-order control that Tab never reaches', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<input id="first" aria-label="First">
         <input id="skipped" aria-label="Skipped">
         <input id="third" aria-label="Third">
         <script>
           document.getElementById('first').addEventListener('keydown', (event) => {
             if (event.key === 'Tab' && !event.shiftKey) {
               event.preventDefault();
               document.getElementById('third').focus();
             }
           });
         </script>`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([expect.objectContaining({ rule: 'keyboard-unreachable', selector: '#skipped' })]);
  });

  test('reports a keyboard trap', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<input id="trap" aria-label="Trap"><a href="/after">After the trap</a>
         <script>
           document.getElementById('trap').addEventListener('keydown', (event) => {
             if (event.key === 'Tab') event.preventDefault();
           });
         </script>`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => finding.rule)).toContain('keyboard-trap');
  });

  test('reports a skip link that does not move focus to the main content', async ({ page: browserPage }) => {
    await browserPage.setContent(
      `<!doctype html><html lang="en"><head><title>Fixture</title><style>${GOOD_FOCUS_STYLE}</style></head><body>
        <a class="govuk-skip-link" href="#missing">Skip to main content</a>
        <header><a href="/home">Service home</a></header>
        <main id="main-content"><h1>Fixture</h1><a href="/one">First link</a></main>
      </body></html>`
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([expect.objectContaining({ rule: 'skip-link-not-working' })]);
  });

  test('accepts an absolute-URL skip link whose main region is not focusable', async ({ page: browserPage }) => {
    await browserPage.setContent(
      `<!doctype html><html lang="en"><head><title>Fixture</title><style>${GOOD_FOCUS_STYLE}</style></head><body>
        <a class="govuk-skip-link" id="skip">Skip to main content</a>
        <header><a href="/home">Service home</a></header>
        <main id="content"><h1>Fixture</h1><a href="/one">First link</a></main>
        <script>document.getElementById('skip').href = window.location.href.split('#')[0] + '#content';</script>
      </body></html>`
    );
    const startUrl = browserPage.url();

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
    expect(browserPage.url()).toBe(startUrl);
  });

  test('does not report a trap while Tab moves through an iframe', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<iframe title="Document viewer" srcdoc="<button>One</button><button>Two</button><button>Three</button>"></iframe>
         <a href="/after">After the viewer</a>`
      )
    );
    await browserPage.frameLocator('iframe').getByRole('button', { name: 'Three' }).waitFor();

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => finding.rule)).not.toContain('keyboard-trap');
    expect(evidence.tabStops.map((stop) => stop.name)).toContain('After the viewer');
  });

  test('reports focus lost when the focused element is removed instead of claiming the rest is unreachable', async ({
    page: browserPage,
  }) => {
    await browserPage.setContent(
      page(
        `<input id="vanishing" aria-label="Vanishing">
         <input id="later" aria-label="Later">
         <script>
           document.getElementById('vanishing').addEventListener('keydown', (event) => {
             if (event.key === 'Tab') {
               event.preventDefault();
               event.target.remove();
             }
           });
         </script>`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => finding.rule)).toEqual(['keyboard-focus-lost']);
  });

  test('accepts a radio group reached through one radio', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<fieldset><legend>Choice</legend>
           <input type="radio" name="choice" id="yes" aria-label="Yes">
           <input type="radio" name="choice" id="no" aria-label="No">
         </fieldset>`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('restores focus, scroll position and the DOM after traversal', async ({ page: browserPage }) => {
    await browserPage.setContent(page('<div style="height: 2000px"></div><a href="/end">End</a>'));
    await browserPage.evaluate(() => window.scrollTo(0, 300));

    await collectKeyboardAccessibilityFindings(browserPage);

    expect(await browserPage.evaluate(() => window.scrollY)).toBe(300);
    expect(await browserPage.locator('[data-a11y-keyboard-start]').count()).toBe(0);
    expect(await browserPage.evaluate(() => document.activeElement === document.body)).toBe(true);
  });
});

test.describe('reflow accessibility engine', { tag: '@svc-internal' }, () => {
  test('reports content that forces sideways scrolling at 200% zoom and 320px', async ({ page: browserPage }) => {
    await browserPage.setViewportSize({ width: 1280, height: 800 });
    await browserPage.setContent(page('<div id="fixed-width" style="width: 900px">Fixed width panel</div>'));

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toEqual([
      ['zoom-200-horizontal-scroll', '#fixed-width'],
      ['reflow-320-horizontal-scroll', '#fixed-width'],
    ]);
    expect(browserPage.viewportSize()).toEqual({ width: 1280, height: 800 });
  });

  test('does not report content that reflows', async ({ page: browserPage }) => {
    await browserPage.setContent(page('<div style="max-width: 900px">Responsive panel with plenty of words to wrap.</div>'));

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('treats wide data tables and contained scroll regions as exempt', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<table style="width: 1000px"><tr><th>Case</th><th>Status</th></tr><tr><td>1</td><td>Open</td></tr></table>
         <div style="overflow-x: auto"><div style="width: 1000px">Scrollable timeline</div></div>`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });
});

test.describe('interaction engine selection', { tag: '@svc-internal' }, () => {
  test('selects keyboard and reflow by name and alias', () => {
    const previous = process.env.A11Y_ENGINES;
    try {
      process.env.A11Y_ENGINES = 'kbd,zoom';
      expect(resolveAccessibilityEngines(['axe', 'keyboard', 'reflow'])).toEqual(['keyboard', 'reflow']);
      process.env.A11Y_ENGINES = 'axe';
      expect(resolveAccessibilityEngines(['axe', 'keyboard', 'reflow'])).toEqual(['axe']);
    } finally {
      if (previous === undefined) delete process.env.A11Y_ENGINES;
      else process.env.A11Y_ENGINES = previous;
    }
  });
});

test.describe('interaction engine outcomes', { tag: '@svc-internal' }, () => {
  test('counts a traversal limit for review rather than as a failure', () => {
    expect(findingsOutcome('keyboard', [{ rule: 'keyboard-traversal-limit' }], KEYBOARD_COVERAGE_RULES)).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
      unexpectedIssueCount: 0,
      reviewRules: ['keyboard-traversal-limit'],
    });
    expect(
      findingsOutcome('keyboard', [{ rule: 'keyboard-traversal-limit' }, { rule: 'focus-not-visible' }], KEYBOARD_COVERAGE_RULES)
    ).toMatchObject({ status: 'issues-found', issueCount: 1, rules: ['focus-not-visible'] });
  });
});
