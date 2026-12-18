import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { collectKeyboardAccessibilityFindings } from '../../E2E/utils/accessibility/keyboardAccessibility';
import { collectReflowAccessibilityFindings, REFLOW_REVIEW_RULES } from '../../E2E/utils/accessibility/reflowAccessibility';
import {
  findingsOutcome,
  INTERACTIVE_ACCESSIBILITY_ENGINES,
  resolveAccessibilityEngines,
} from '../../E2E/utils/accessibility/accessibilityAudit';
import { KEYBOARD_COVERAGE_RULES } from '../../E2E/utils/accessibility/keyboardAccessibility';

const GOVUK_FRONTEND_CSS = createRequire(import.meta.url).resolve('govuk-frontend/dist/govuk/govuk-frontend.min.css');
const STATE_FIXTURE_URL = 'http://a11y-fixture.test/reflow-state';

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

  test('accepts a tab that shows focus on its inner label and reports one that does not', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<div role="tablist"><div role="tab" id="visible-tab" tabindex="0"><span>Tasks</span></div><div role="tab" id="invisible-tab" tabindex="0"><span>Hearings</span></div></div>',
        `${GOOD_FOCUS_STYLE} [role="tab"] { outline: none; } #visible-tab:focus span { background: #fd0; }`
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings.filter((finding) => finding.rule === 'focus-not-visible')).toEqual([
      expect.objectContaining({ selector: '#invisible-tab' }),
    ]);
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
  test('reports content that forces sideways scrolling once, under the 320px reflow probe', async ({ page: browserPage }) => {
    await browserPage.setViewportSize({ width: 1280, height: 800 });
    await browserPage.setContent(page('<div id="fixed-width" style="width: 900px">Fixed width panel</div>'));

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toEqual([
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

  test('reports unbroken text that widens the page without widening any element box', async ({ page: browserPage }) => {
    await browserPage.setContent(page(`<p id="long-name">Uploaded ${'a'.repeat(200)}.pdf</p><p>Ordinary wrapping text.</p>`));

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toEqual([
      ['reflow-320-horizontal-scroll', '#long-name'],
    ]);
    expect(evidence.findings[0].message).toContain('no element box reaches that far');
  });

  test('words page-wide overflow it cannot attribute neutrally, without blaming unbroken text', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<div id="drawer" style="position: absolute; top: 0; left: 100%; width: 300px; visibility: hidden">
           <a href="/settings">Settings</a>
         </div>`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      {
        rule: 'reflow-320-horizontal-scroll',
        message: expect.stringContaining('no single visible element explains it; check hidden or off-screen content'),
      },
    ]);
    expect(evidence.findings[0].message).not.toContain('this unbroken text');
  });

  test('does not report a flex item or inline-block that is only wide because it holds a wide table', async ({
    page: browserPage,
  }) => {
    const wideTable =
      '<table style="width: 1000px"><tr><th>Case</th><th>Status</th></tr><tr><td>1</td><td>Open</td></tr></table>';
    await browserPage.setContent(
      page(
        `<div id="flex-row" style="display: flex"><div id="flex-item">${wideTable}</div></div>
         <div id="inline-block" style="display: inline-block; padding: 8px">${wideTable}</div>`
      )
    );

    expect((await collectReflowAccessibilityFindings(browserPage)).findings).toEqual([]);

    await browserPage.setContent(
      page(
        `<div id="flex-row" style="display: flex">
           <div id="flex-item">${wideTable}</div>
           <div id="wide-sibling" style="flex: none; width: 900px">Fixed width panel</div>
         </div>`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toEqual([
      ['reflow-320-horizontal-scroll', '#wide-sibling'],
    ]);
  });

  test('leaves the page without the measuring style it adds', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page('<div style="display: flex"><div><table style="width: 1000px"><tr><td>1</td></tr></table></div></div>')
    );

    await collectReflowAccessibilityFindings(browserPage);

    expect(await browserPage.evaluate(() => document.adoptedStyleSheets.length)).toBe(0);
    expect(await browserPage.locator('table').isVisible()).toBe(true);
  });
});

test.describe('640px viewport and 1.4.4 resize text', { tag: '@svc-internal' }, () => {
  test('detects a lost action when another row has an identical button', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button id="first">Manage</button><button id="second">Manage</button>',
        '@media (max-width: 640px) { #second { display: none; } }'
      )
    );
    const evidence = await collectReflowAccessibilityFindings(browserPage);
    expect(evidence.findings).toContainEqual(
      expect.objectContaining({
        rule: 'resize-text-control-missing',
        selector: '#second',
      })
    );
  });

  test('reports overflow at 640px that the 320px layout does not repeat', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<div id="mid-width">Panel</div>',
        `${GOOD_FOCUS_STYLE} #mid-width { width: 900px; } @media (max-width: 400px) { #mid-width { width: auto; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings.map((finding) => [finding.rule, finding.selector])).toEqual([
      ['viewport-640-horizontal-scroll', '#mid-width'],
    ]);
  });

  test('reports text that a narrow-width breakpoint makes smaller', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<p id="case-notes" style="font-size: 19px">Case notes</p>',
        `${GOOD_FOCUS_STYLE} @media (max-width: 700px) { #case-notes { font-size: 12px !important; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({
        rule: 'resize-text-shrunk',
        selector: '#case-notes',
        message: expect.stringContaining('12px, smaller than 19px'),
      }),
    ]);
    expect(evidence.findings[0].message).toContain('126% of default size at 200% zoom');
    expect(findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES)).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
      reviewRules: ['resize-text-shrunk'],
    });
  });

  test("counts GOV.UK Frontend's responsive type scale for review, not as an issue", async ({ page: browserPage }) => {
    await browserPage.setViewportSize({ width: 1280, height: 800 });
    await browserPage.setContent(
      `<!doctype html><html lang="en" class="govuk-template"><head><title>Fixture</title></head>
       <body class="govuk-template__body">
         <main class="govuk-main-wrapper" id="main-content">
           <h1 class="govuk-heading-l" id="page-heading">Case details</h1>
           <p class="govuk-body" id="case-summary">The case is waiting for a hearing date.</p>
         </main>
       </body></html>`
    );
    await browserPage.addStyleTag({ path: GOVUK_FRONTEND_CSS });

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    // GOV.UK v5.13 scales headings from 36px to 24px and body text from 19px to 16px.
    expect(evidence.findings).toEqual([
      expect.objectContaining({
        rule: 'resize-text-shrunk',
        selector: '#page-heading',
        message: expect.stringContaining('150% of default size at 200% zoom'),
      }),
    ]);
    expect(findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES)).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
    });
  });

  test('reports a control that a narrow-width breakpoint hides with no toggle to reveal it', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="apply-filter">Apply filter</button>',
        `${GOOD_FOCUS_STYLE} @media (max-width: 700px) { #apply-filter { display: none; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({ rule: 'resize-text-control-missing', selector: '#apply-filter' }),
    ]);
    expect(findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES)).toMatchObject({ status: 'issues-found' });
  });

  test('still reports a lost control when the only collapsed disclosures were already shown and do not hold it', async ({
    page: browserPage,
  }) => {
    await browserPage.setContent(
      page(
        `<details><summary>Help with this page</summary><p>Some help.</p></details>
         <button type="button" id="manage" aria-expanded="false" aria-controls="row-actions">Manage</button>
         <ul id="row-actions" hidden><li><a href="/reassign">Reassign</a></li></ul>
         <button type="button" id="apply-filter">Apply filter</button>`,
        `${GOOD_FOCUS_STYLE} @media (max-width: 700px) { #apply-filter { display: none; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({ rule: 'resize-text-control-missing', selector: '#apply-filter' }),
    ]);
    expect(evidence.resizeText).toMatchObject({ collapsedDisclosures: 2, narrowOnlyDisclosures: 0 });
    expect(findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES)).toMatchObject({ status: 'issues-found' });
  });

  test('counts a lost control for review when an always-shown disclosure controls the region holding it', async ({
    page: browserPage,
  }) => {
    await browserPage.setContent(
      page(
        `<button type="button" id="filters-toggle" aria-expanded="false" aria-controls="filters">Show filters</button>
         <div id="filters"><button type="button" id="apply-filter">Apply filter</button></div>`,
        `${GOOD_FOCUS_STYLE} @media (max-width: 700px) { #filters { display: none; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({
        rule: 'resize-text-control-behind-toggle',
        selector: '#apply-filter',
        message: expect.stringContaining('("Show filters")'),
      }),
    ]);
    expect(evidence.resizeText).toMatchObject({ collapsedDisclosures: 1, narrowOnlyDisclosures: 0 });
  });

  test('counts a control hidden while a collapsed menu toggle is shown for review, without opening the menu', async ({
    page: browserPage,
  }) => {
    await browserPage.setContent(
      page(
        `<nav>
           <button type="button" id="menu-toggle" aria-expanded="false" aria-controls="nav-list">Menu</button>
           <ul id="nav-list"><li><a id="nav-cases" href="/cases">Cases</a></li></ul>
         </nav>
         <script>
           document.getElementById('menu-toggle').addEventListener('click', (event) => {
             const open = event.currentTarget.getAttribute('aria-expanded') !== 'true';
             event.currentTarget.setAttribute('aria-expanded', String(open));
             document.getElementById('nav-list').classList.toggle('open', open);
           });
         </script>`,
        `${GOOD_FOCUS_STYLE}
         #menu-toggle { display: none; }
         @media (max-width: 700px) { #menu-toggle { display: inline-block; } #nav-list:not(.open) { display: none; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({
        rule: 'resize-text-control-behind-toggle',
        selector: '#nav-cases',
        message: expect.stringContaining('collapsed menu or disclosure ("Menu")'),
      }),
    ]);
    expect(findingsOutcome('reflow', evidence.findings, REFLOW_REVIEW_RULES)).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
      reviewRules: ['resize-text-control-behind-toggle'],
    });
    expect(evidence.resizeText).toMatchObject({ collapsedDisclosures: 1, narrowOnlyDisclosures: 1 });
    await expect(browserPage.locator('#menu-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(browserPage.locator('#nav-list')).not.toHaveClass(/open/);
  });

  test('passes a responsive page that keeps its text size and controls', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<div style="display: flex; flex-wrap: wrap; gap: 16px">
           <p style="flex: 1 1 300px">A paragraph of ordinary text that wraps onto more lines in a narrow viewport.</p>
           <a href="/cases" style="flex: 1 1 200px">View all cases</a>
           <button type="button">Continue</button>
         </div>`,
        `${GOOD_FOCUS_STYLE} @media (max-width: 700px) { p { font-size: 20px; } }`
      )
    );

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
    expect(evidence.resizeText).toMatchObject({ controls: 3, collapsedDisclosures: 0 });
  });

  test('leaves the DOM, URL, session storage, focus and pointer untouched', async ({ page: browserPage }) => {
    await browserPage.route(STATE_FIXTURE_URL, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: page(
          `<div class="govuk-accordion">
             <button type="button" id="accordion-toggle" aria-expanded="false">Show all sections</button>
           </div>
           <nav>
             <button type="button" id="menu-toggle" aria-expanded="false">Menu</button>
             <ul id="nav-list"><li><a id="nav-cases" href="/cases">Cases</a></li></ul>
           </nav>
           <label for="search">Search</label><input id="search">
           <script>
             window.__pointerEvents = [];
             for (const type of ['pointerover', 'pointermove', 'pointerdown', 'click']) {
               document.addEventListener(type, () => window.__pointerEvents.push(type), true);
             }
             document.getElementById('accordion-toggle').addEventListener('click', (event) => {
               event.currentTarget.setAttribute('aria-expanded', 'true');
               sessionStorage.setItem('accordion-open', 'true');
             });
             document.getElementById('menu-toggle').addEventListener('click', (event) => {
               event.currentTarget.setAttribute('aria-expanded', 'true');
               document.getElementById('nav-list').classList.add('open');
               location.hash = 'menu-open';
             });
           </script>`,
          `${GOOD_FOCUS_STYLE}
           #menu-toggle { display: none; }
           @media (max-width: 700px) { #menu-toggle { display: inline-block; } #nav-list:not(.open) { display: none; } }`
        ),
      })
    );
    await browserPage.goto(STATE_FIXTURE_URL);
    await browserPage.locator('#search').focus();
    const snapshot = () =>
      browserPage.evaluate(() => ({
        html: document.documentElement.outerHTML,
        url: location.href,
        storage: JSON.stringify({ ...sessionStorage }),
        focused: document.activeElement?.id,
        pointerEvents: (window as unknown as { __pointerEvents: string[] }).__pointerEvents.length,
      }));
    const before = await snapshot();

    const evidence = await collectReflowAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([
      expect.objectContaining({ rule: 'resize-text-control-behind-toggle', selector: '#nav-cases' }),
    ]);
    expect(await snapshot()).toEqual(before);
    expect(before).toMatchObject({ focused: 'search', storage: '{}', pointerEvents: 0 });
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

  test('returns a copy of the defaults, so ordering the engines leaves the shared list alone', () => {
    const previous = process.env.A11Y_ENGINES;
    const defaults = [...INTERACTIVE_ACCESSIBILITY_ENGINES];
    try {
      for (const requested of [undefined, 'all']) {
        if (requested === undefined) delete process.env.A11Y_ENGINES;
        else process.env.A11Y_ENGINES = requested;
        const resolved = resolveAccessibilityEngines(INTERACTIVE_ACCESSIBILITY_ENGINES);
        expect(resolved).not.toBe(INTERACTIVE_ACCESSIBILITY_ENGINES);
        resolved.sort().reverse();
        expect(INTERACTIVE_ACCESSIBILITY_ENGINES).toEqual(defaults);
      }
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
