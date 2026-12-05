import { expect, test, type Page } from '@playwright/test';
import { observeRouteChange, routeChangeChecks } from '../../E2E/utils/accessibility/accessibilityAssertions';
import { findingsOutcome } from '../../E2E/utils/accessibility/accessibilityAudit';
import {
  groupFindingsByComponent,
  resolveFindingComponents,
  type PublishedAccessibilityEvidenceEntry,
} from '../../E2E/utils/accessibility/accessibilityEvidencePublisher';
import { collectKeyboardAccessibilityFindings, KEYBOARD_REVIEW_RULES } from '../../E2E/utils/accessibility/keyboardAccessibility';
import { collectPurposeAndOperationFindings } from '../../E2E/utils/accessibility/purposeAndOperationRules';
import { collectVisualStateFindings, VISUAL_STATE_REVIEW_RULES } from '../../E2E/utils/accessibility/visualStatesAccessibility';

// GOV.UK focus: transparent outline (visible in forced colours), yellow background and a dark underline.
const GOVUK_FOCUS = `
  a:focus, button:focus, input:focus { outline: 3px solid transparent; background-color: #fd0; color: #0b0c0c; box-shadow: 0 -2px #fd0, 0 4px #0b0c0c; }
`;

function page(body: string, style = ''): string {
  return `<!doctype html><html lang="en"><head><title>Fixture</title><style>
      body { font-family: Arial, sans-serif; background: #fff; color: #0b0c0c; }
      a { color: #1d70b8; }
      button { color: #fff; background: #00703c; border: 0; padding: 8px; }
      ${GOVUK_FOCUS}
      ${style}
    </style></head>
    <body><main id="main-content"><h1>Fixture</h1>${body}</main></body></html>`;
}

const rules = (findings: Array<{ rule: string; selector?: string }>) =>
  findings.map((finding) => [finding.rule, finding.selector]);

test.describe('focus contrast in the keyboard engine', { tag: '@svc-internal' }, () => {
  test('passes the GOV.UK focus style', async ({ page: browserPage }) => {
    await browserPage.setContent(page('<a href="/one" id="one">First link</a><button type="button" id="save">Save</button>'));

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('reports focused text whose contrast drops below 4.5:1', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<a href="/one" id="faint">First link</a>',
        '#faint:focus { background-color: #fff; color: #bbb; box-shadow: 0 4px #0b0c0c; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['focus-text-low-contrast', '#faint']]);
  });

  test('reports for review a focus indicator built only from a pale colour', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="pale">Save</button>',
        '#pale:focus { outline: none; background-color: #00703c; color: #fff; box-shadow: 0 0 0 3px #ffdd00; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['focus-indicator-low-contrast', '#pale']]);
    expect(findingsOutcome('keyboard', evidence.findings, KEYBOARD_REVIEW_RULES)).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
    });
  });

  test('does not count an outline colour change without an outline style as visible focus', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="ghost">Save</button>',
        '#ghost:focus { outline: none; outline-color: #d4351c; box-shadow: none; background-color: #00703c; color: #fff; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['focus-not-visible', '#ghost']]);
  });
});

test.describe('visual states engine', { tag: '@svc-internal' }, () => {
  test('reports focus that disappears with forced colours and passes a transparent outline', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="shadow-only">Shadow only</button><button type="button" id="outlined">Outlined</button>',
        '#shadow-only:focus { outline: none; box-shadow: 0 0 0 4px #0b0c0c; background-color: #00703c; color: #fff; }'
      )
    );

    const evidence = await collectVisualStateFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['forced-colors-focus-not-visible', '#shadow-only']]);
    expect(evidence.forcedColoursTabStops).toBe(2);
    expect(await browserPage.evaluate(() => window.matchMedia('(forced-colors: active)').matches)).toBe(false);
  });

  test('reports text whose contrast drops while hovered and passes an underline-only hover', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<a href="/fade" id="fade">Fading link</a>
         <a href="/underline" id="underline" style="text-decoration: none">Underlined on hover</a>`,
        '#fade:hover { color: #c0c0c0; } #underline:hover { text-decoration: underline; }'
      )
    );
    await browserPage.evaluate(() => window.scrollTo(0, 0));

    const evidence = await collectVisualStateFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['hover-text-low-contrast', '#fade']]);
    expect(evidence.hoveredElements).toBe(2);
    expect(await browserPage.locator('[data-a11y-hover]').count()).toBe(0);
  });

  test('counts a forced-colours traversal limit for review', () => {
    expect(
      findingsOutcome('visual-states', [{ rule: 'forced-colors-traversal-limit' }], VISUAL_STATE_REVIEW_RULES)
    ).toMatchObject({
      status: 'needs-review',
      issueCount: 0,
    });
  });
});

test.describe('credential, dialog and status message rules', { tag: '@svc-internal' }, () => {
  test('reports a password field that cancels paste', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<label for="blocked">Password</label><input type="password" id="blocked" onpaste="return false">
         <label for="allowed">Confirm password</label><input type="password" id="allowed">`
      )
    );

    const findings = await collectPurposeAndOperationFindings(browserPage);

    expect(rules(findings)).toEqual([['paste-blocked', '#blocked']]);
  });

  test('reports an open modal dialog that does not hold focus', async ({ page: browserPage }) => {
    const dialog = `<div role="dialog" aria-modal="true" aria-labelledby="dialog-title" id="confirm">
        <h2 id="dialog-title">Are you sure?</h2><button type="button" id="yes">Yes</button></div>`;
    await browserPage.setContent(page(dialog));
    expect(rules(await collectPurposeAndOperationFindings(browserPage))).toEqual([['dialog-focus-outside', '#confirm']]);

    await browserPage.locator('#yes').focus();
    expect(await collectPurposeAndOperationFindings(browserPage)).toEqual([]);
  });

  test('reports for review a success banner that is not announced', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<div class="hmcts-banner hmcts-banner--success" id="silent">Case saved</div>
         <div class="hmcts-banner hmcts-banner--success" role="status" id="announced">Task assigned</div>`
      )
    );

    const findings = await collectPurposeAndOperationFindings(browserPage);

    expect(findings.map((finding) => [finding.rule, finding.level, finding.selector])).toEqual([
      ['status-message-not-announced', 'alert', '#silent'],
    ]);
  });
});

/** A minimal single-page app: the link swaps the main content, optionally retitles the page and moves focus. */
async function singlePageApp(browserPage: Page, behaviour: { retitle: boolean; focusHeading: boolean }): Promise<void> {
  await browserPage.setContent(`<!doctype html><html lang="en"><head><title>Case list - Service</title></head><body>
    <header><nav><a href="#find" id="find-link">Find case</a></nav></header>
    <main id="content"><h1>Case list</h1></main>
    <script>
      document.getElementById('find-link').addEventListener('click', (event) => {
        event.preventDefault();
        history.pushState({}, '', '#find');
        document.getElementById('content').innerHTML = '<h1 tabindex="-1" id="heading">Find case</h1>';
        ${behaviour.retitle ? "document.title = 'Find case - Service';" : ''}
        ${behaviour.focusHeading ? "document.getElementById('heading').focus();" : ''}
      });
    </script>
  </body></html>`);
}

async function runRouteChecks(browserPage: Page): Promise<Array<{ name: string; passed: boolean; message?: string }>> {
  const checks = routeChangeChecks(browserPage, {
    navigate: () => browserPage.locator('#find-link').click(),
    ready: () => expect(browserPage.getByRole('heading', { level: 1, name: 'Find case' })).toBeVisible(),
  });
  const outcomes: Array<{ name: string; passed: boolean; message?: string }> = [];
  for (const check of checks) {
    try {
      await check.run();
      outcomes.push({ name: check.name, passed: true });
    } catch (error) {
      outcomes.push({ name: check.name, passed: false, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return outcomes;
}

test.describe('route change checks', { tag: '@svc-internal' }, () => {
  test('pass when focus moves to the new heading and the title changes', async ({ page: browserPage }) => {
    await singlePageApp(browserPage, { retitle: true, focusHeading: true });
    expect((await runRouteChecks(browserPage)).map((outcome) => outcome.passed)).toEqual([true, true]);
  });

  test('fail focus when it stays on the activated menu link', async ({ page: browserPage }) => {
    await singlePageApp(browserPage, { retitle: true, focusHeading: false });
    const outcomes = await runRouteChecks(browserPage);
    expect(outcomes.map((outcome) => outcome.passed)).toEqual([false, true]);
    expect(outcomes[0].message).toContain('the link or button that was activated');
  });

  test('fail the title check when the title does not change', async ({ page: browserPage }) => {
    await singlePageApp(browserPage, { retitle: false, focusHeading: true });
    expect((await runRouteChecks(browserPage)).map((outcome) => outcome.passed)).toEqual([true, false]);
  });

  test('do not judge focus after a full page load', async ({ page: browserPage }) => {
    await browserPage.setContent(
      '<!doctype html><html lang="en"><head><title>Start</title></head><body><a id="go">Go</a></body></html>'
    );
    const observation = await observeRouteChange(
      browserPage,
      () => browserPage.goto('data:text/html,<title>Next</title><main><h1>Next</h1></main>').then(() => undefined),
      () => expect(browserPage.getByRole('heading', { name: 'Next' })).toBeVisible()
    );
    expect(observation).toMatchObject({ fullReload: true, titleBefore: 'Start', titleAfter: 'Next' });
  });
});

test.describe('findings grouped by component', { tag: '@svc-internal' }, () => {
  test('names the nearest component host, skips the app shell and falls back to a tag signature', async ({
    page: browserPage,
  }) => {
    await browserPage.setContent(`<exui-root>
        <ccd-write-date-field><div class="govuk-date-input"><input id="dob-day"></div></ccd-write-date-field>
        <div class="banner wide ng-star-inserted"><a id="plain" class="govuk-link ng-tns-c1" href="/x">x</a></div>
      </exui-root>`);

    const [resolved] = await resolveFindingComponents(browserPage, [
      { rule: 'label', targets: ['#dob-day', '#plain', '#missing', ':::invalid'] },
    ]);

    expect(resolved.components).toEqual(['ccd-write-date-field', 'a.govuk-link', null, null]);
  });

  test('merges one rule in one component across page states and lists failures before review items', () => {
    const entry = (testTitle: string, findings: PublishedAccessibilityEvidenceEntry['findings']) =>
      ({
        engine: 'axe',
        testTitle,
        attachmentPrefix: testTitle,
        htmlFileName: `${testTitle}.html`,
        jsonFileName: `${testTitle}.json`,
        screenshotFileName: '',
        violationCount: 1,
        rules: [],
        targets: [],
        findings,
      }) as PublishedAccessibilityEvidenceEntry;

    const groups = groupFindingsByComponent([
      entry('case list', [
        { rule: 'heading-order', targets: ['h3'], components: ['exui-case-list'], review: true },
        { rule: 'label', targets: ['#a', '#b'], components: ['ccd-write-date-field', 'ccd-write-date-field'] },
      ]),
      entry('event form', [{ rule: 'label', targets: ['#c'], components: ['ccd-write-date-field'], anchor: 'issue-1' }]),
    ]);

    expect(groups.map((group) => [group.component, group.rule, group.review, group.screens.length, group.occurrences])).toEqual([
      ['ccd-write-date-field', 'label', false, 2, 3],
      ['exui-case-list', 'heading-order', true, 1, 1],
    ]);
  });
});

test.describe('review regressions', { tag: '@svc-internal' }, () => {
  test('reports a link whose focus is only a background and shadow when forced colours are on', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<a href="/one" id="highlight">Highlighted link</a>',
        '#highlight:focus { outline: none; background-color: #fd0; color: #0b0c0c; box-shadow: 0 4px #0b0c0c; }'
      )
    );

    const evidence = await collectVisualStateFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([['forced-colors-focus-not-visible', '#highlight']]);
  });

  test('reads colours written in modern syntax instead of scoring them as 0:1', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="modern">Save</button>',
        '#modern:focus { outline: 3px solid oklch(0.2 0 0); outline-offset: 2px; box-shadow: none; background-color: #00703c; color: #fff; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('measures a focus border against the control it is drawn on', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<button type="button" id="dark">Save</button>',
        '#dark { background-color: #0b0c0c; border: 0 solid transparent; } #dark:focus { outline: none; box-shadow: none; background-color: #0b0c0c; color: #fff; border: 3px solid #fd0; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('does not judge the value of a radio button as text', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        '<input type="radio" name="choice" value="yes" id="yes" aria-label="Yes">',
        '#yes:focus { outline: 3px solid #0b0c0c; }'
      )
    );

    const evidence = await collectKeyboardAccessibilityFindings(browserPage);

    expect(evidence.findings).toEqual([]);
  });

  test('waits for hover transitions and judges styled text inside the control', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page(
        `<a href="/slow" id="slow">Slow fade</a>
         <a href="/nested" id="nested"><span class="label">Nested label</span></a>`,
        `#slow { transition: color 0.6s steps(1, end); } #slow:hover { color: #dddddd; }
         #nested:hover .label { color: #dddddd; }`
      )
    );

    const evidence = await collectVisualStateFindings(browserPage);

    expect(rules(evidence.findings)).toEqual([
      ['hover-text-low-contrast', '#slow'],
      ['hover-text-low-contrast', '#nested'],
    ]);
  });

  test('leaves nothing hovered for the engines that run next', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page('<a href="/corner" id="corner" style="position: fixed; left: 0; top: 0; padding: 12px">Corner</a>')
    );

    await collectVisualStateFindings(browserPage);

    expect(await browserPage.evaluate(() => document.getElementById('corner')!.matches(':hover'))).toBe(false);
  });

  test('accepts a confirmation banner that receives focus', async ({ page: browserPage }) => {
    await browserPage.setContent(
      page('<div class="hmcts-banner hmcts-banner--success" tabindex="-1" id="saved">Case saved</div>')
    );
    await browserPage.locator('#saved').focus();

    expect(await collectPurposeAndOperationFindings(browserPage)).toEqual([]);
  });

  test('passes both route checks after a full page load that retitles the page', async ({ page: browserPage }) => {
    await browserPage.setContent('<!doctype html><html lang="en"><head><title>Start</title></head><body></body></html>');
    const checks = routeChangeChecks(browserPage, {
      navigate: () => browserPage.goto('data:text/html,<title>Next</title><main><h1>Next</h1></main>').then(() => undefined),
      ready: () => expect(browserPage.getByRole('heading', { name: 'Next' })).toBeVisible(),
    });

    for (const check of checks) await check.run();
  });

  test('leaves a finding ungrouped when its selector matches several elements', async ({ page: browserPage }) => {
    await browserPage.setContent('<exui-case-list><a href="/1">One</a><a href="/2">Two</a></exui-case-list>');

    const [resolved] = await resolveFindingComponents(browserPage, [{ rule: 'focus-not-visible', targets: ['a'] }]);

    expect(resolved.components).toEqual([null]);
  });
});
