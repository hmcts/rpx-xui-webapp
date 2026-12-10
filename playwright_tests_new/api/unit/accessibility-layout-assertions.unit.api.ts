import { expect, test, type Page } from '@playwright/test';
import {
  collectRadioGroupFindings,
  expectFirstErrorSummaryLinkTargetsInvalidControl,
  expectNarrowViewportReflow,
  expectRadioGroupsToHaveDistinctNames,
  expectSkipLinkBypassesToMain,
  RADIO_GROUP_NAME_RULE,
  RADIO_GROUP_SHARED_NAME_RULE,
} from '../../E2E/utils/accessibility/accessibilityAssertions';
import { collectWaveLikeAccessibilityViolations } from '../../E2E/utils/accessibility/waveLikeAccessibility';

/** A GOV.UK radios question; `name: null` renders the radios without a name attribute. */
const radioQuestion = (id: string, legend: string, options: string[], name: string | null, extra = ''): string =>
  `<fieldset class="govuk-fieldset" id="${id}"><legend class="govuk-fieldset__legend">${legend}</legend><div class="govuk-radios">${options
    .map(
      (option) =>
        `<div class="govuk-radios__item"><input class="govuk-radios__input" type="radio" id="${id}-${option}" value="${option}"${
          name === null ? '' : ` name="${name}"`
        }><label class="govuk-label govuk-radios__label" for="${id}-${option}">${option}</label></div>`
    )
    .join('')}${extra}</div></fieldset>`;

test.describe('accessibility interaction assertions', { tag: '@svc-internal' }, () => {
  test('checks narrow viewport usability and restores the original viewport', async () => {
    const viewportWidths: number[] = [];
    const page = {
      viewportSize: () => ({ width: 1280, height: 800 }),
      setViewportSize: async ({ width }: { width: number }) => viewportWidths.push(width),
      evaluate: async () => ({ hasHorizontalOverflow: false, mainContentRemainsUsable: true }),
    } as unknown as Page;

    await expectNarrowViewportReflow(page);

    expect(viewportWidths).toEqual([320, 1280]);
  });

  test('restores the original viewport when narrow layout overflows', async () => {
    const viewportWidths: number[] = [];
    const page = {
      viewportSize: () => ({ width: 1280, height: 800 }),
      setViewportSize: async ({ width }: { width: number }) => viewportWidths.push(width),
      evaluate: async () => ({ hasHorizontalOverflow: true, mainContentRemainsUsable: false }),
    } as unknown as Page;

    await expect(expectNarrowViewportReflow(page)).rejects.toThrow(/horizontal page overflow/i);
    expect(viewportWidths).toEqual([320, 1280]);
  });

  test('allows narrow read-only pages without controls', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.setContent('<main><h1>Service unavailable</h1><p>Try again later.</p></main>');

    await expectNarrowViewportReflow(page);
  });

  test('rejects a primary control clipped by the narrow viewport', async ({ page }) => {
    await page.setContent('<main><h1>Form</h1><button style="position:relative;left:-10px;width:100px">Continue</button></main>');

    await expect(expectNarrowViewportReflow(page)).rejects.toThrow(/controls should remain usable/i);
  });

  test('requires keyboard skip-link activation to move focus to main content', async ({ page }) => {
    await page.setContent(
      '<a class="govuk-skip-link" href="#main" onclick="event.preventDefault(); location.hash = \'main\'">Neidio i’r prif gynnwys</a><main id="main"><h1>Heading</h1></main><footer><a href="#footer">Footer</a></footer>'
    );

    await expect(expectSkipLinkBypassesToMain(page)).rejects.toThrow(/focus or the next Tab stop should be in main content/i);
  });

  test('accepts a keyboard skip link that moves focus into main content', async ({ page }) => {
    await page.setContent(
      '<a class="govuk-skip-link" href="#main">Neidio i’r prif gynnwys</a><header><a href="#header">Header</a></header><main id="main" tabindex="-1"><button>Continue</button></main>'
    );

    await expectSkipLinkBypassesToMain(page);
  });

  test('checks summary focus before reporting a missing error-summary link', async ({ page }) => {
    await page.setContent(
      '<title>Error: Create a case</title><div class="govuk-error-summary" tabindex="-1">There is a problem</div>'
    );

    await expect(
      expectFirstErrorSummaryLinkTargetsInvalidControl(page, undefined, { requireSummaryFocus: true, timeout: 250 })
    ).rejects.toThrow(/ATCE-3: invalid submission should focus the visible error summary/i);
  });
});

test.describe('radio group names', { tag: '@svc-internal' }, () => {
  test('reports a CCD-style radio list whose radios render without a name', async ({ page }) => {
    // Mirrors a CCD event page: the yes/no field sets [attr.name]; the fixed radio list only binds [name] to the
    // Angular radio directive, so its inputs reach the DOM without a name.
    await page.setContent(
      `<main><form>${radioQuestion('OrderMade', 'Is this order made following a hearing?', ['Yes', 'No'], 'OrderMade')}${radioQuestion(
        'JudgeHeardFrom',
        'Judge heard from',
        ['CLAIMANT_AND_DEFENDANT', 'OTHER_REPRESENTATION'],
        null
      )}</form></main>`
    );

    const findings = await collectRadioGroupFindings(page);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      rule: RADIO_GROUP_NAME_RULE,
      level: 'error',
      selector: '#JudgeHeardFrom',
      codeLocation: { tag: 'fieldset', id: 'JudgeHeardFrom', accessibleName: 'Judge heard from' },
    });
    expect(findings[0].message).toContain('2 of 2 radios in "Judge heard from" have no name attribute');
    await expect(expectRadioGroupsToHaveDistinctNames(page)).rejects.toThrow(/Judge heard from/);
  });

  test('accepts separately named questions, including a nested conditional question', async ({ page }) => {
    const nested = `<div class="govuk-radios__conditional">${radioQuestion('Contact', 'How should we contact you?', ['Email', 'Phone'], 'contact')}</div>`;
    await page.setContent(
      `<main><form>${radioQuestion('Hearing', 'Is a hearing needed?', ['Yes', 'No'], 'hearing', nested)}${radioQuestion(
        'Welsh',
        'Is Welsh needed?',
        ['Yes', 'No'],
        'welsh'
      )}</form></main>`
    );

    expect(await collectRadioGroupFindings(page)).toEqual([]);
    await expectRadioGroupsToHaveDistinctNames(page);
  });

  test('reports one name reused across separate questions in the same form', async ({ page }) => {
    await page.setContent(
      `<main><form>${radioQuestion('First', 'First question', ['Yes', 'No'], 'answer')}${radioQuestion(
        'Second',
        'Second question',
        ['Yes', 'No'],
        'answer'
      )}</form></main>`
    );

    const findings = await collectRadioGroupFindings(page);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: RADIO_GROUP_SHARED_NAME_RULE, selector: '#Second' });
    expect(findings[0].message).toContain('Radios named "answer" appear in 2 separate questions');
  });

  test('allows the same name in different forms, which browsers keep as separate groups', async ({ page }) => {
    await page.setContent(
      `<main><form>${radioQuestion('First', 'First question', ['Yes', 'No'], 'answer')}</form><form>${radioQuestion(
        'Second',
        'Second question',
        ['Yes', 'No'],
        'answer'
      )}</form></main>`
    );

    expect(await collectRadioGroupFindings(page)).toEqual([]);
  });

  test('allows one named group laid out one radio per table row', async ({ page }) => {
    // Linked hearings: each row offers one hearing of the same case, and the case's rows share one name.
    const row = (hearing: string) =>
      `<tr><td>${hearing}</td><td><div class="govuk-radios"><div class="govuk-radios__item"><input class="govuk-radios__input" type="radio" id="h-${hearing}" name="linked-case-0-hearing"><label class="govuk-label govuk-radios__label" for="h-${hearing}">Select hearing ${hearing}</label></div></div></td></tr>`;
    await page.setContent(`<main><form><table><tbody>${row('1')}${row('2')}</tbody></table></form></main>`);

    expect(await collectRadioGroupFindings(page)).toEqual([]);
  });

  test('ignores radios that are not rendered', async ({ page }) => {
    await page.setContent(
      `<main><form><div hidden>${radioQuestion('Hidden', 'Hidden question', ['Yes', 'No'], null)}</div></form></main>`
    );

    expect(await collectRadioGroupFindings(page)).toEqual([]);
  });

  test('the WAVE-like engine reports unnamed radio groups', async ({ page }) => {
    await page.setContent(
      `<html lang="en"><head><title>Order</title></head><body><main><h1>Order</h1><form>${radioQuestion(
        'JudgeHeardFrom',
        'Judge heard from',
        ['Claimants', 'Other'],
        null
      )}</form></main></body></html>`
    );

    const violations = await collectWaveLikeAccessibilityViolations(page);

    expect(violations.map((violation) => violation.rule)).toContain(RADIO_GROUP_NAME_RULE);
  });
});
