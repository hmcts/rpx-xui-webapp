import { expect, type Locator, type Page } from '@playwright/test';

export type AccessibilityBehaviourCheck = { name: string; run: () => Promise<void> };

const ERROR_SUMMARY_SELECTOR = '.govuk-error-summary';

/**
 * Behavioural checks for a page state that shows validation errors. They run after the engines have scanned
 * the error state. `submit` re-sends the invalid form; `correct` (optional) fixes the input so the last check
 * can confirm the errors clear on resubmission.
 */
export function errorFlowChecks(
  page: Page,
  options: { submit: Locator; correct?: () => Promise<void>; summarySelector?: string }
): AccessibilityBehaviourCheck[] {
  const summarySelector = options.summarySelector ?? ERROR_SUMMARY_SELECTOR;
  const checks: AccessibilityBehaviourCheck[] = [
    {
      name: 'Submitting the invalid form moves focus to the error summary (3.3.1, GOV.UK error summary)',
      run: () => expectSubmitMovesFocusToErrorSummary(page, options.submit, summarySelector),
    },
    {
      name: 'The first error-summary link moves focus to its invalid field, which references the error text (2.4.3, 3.3.1)',
      run: () => expectFirstErrorSummaryLinkTargetsInvalidControl(page, summarySelector),
    },
  ];
  if (options.correct) {
    const correct = options.correct;
    checks.push({
      name: 'Correcting the input and resubmitting clears the errors (3.3.3)',
      run: async () => {
        await correct();
        await options.submit.click();
        await expect(page.locator(summarySelector), 'The error summary should disappear once the input is valid.').toBeHidden();
        await expect(page, 'The "Error:" title prefix should be removed once the input is valid.').not.toHaveTitle(/^Error:/);
      },
    });
  }
  return checks;
}

export async function expectSubmitMovesFocusToErrorSummary(
  page: Page,
  submit: Locator,
  summarySelector = ERROR_SUMMARY_SELECTOR
): Promise<void> {
  await submit.click();
  const summary = page.locator(summarySelector).first();
  await expect(summary, 'Submitting the invalid form should show an error summary.').toBeVisible();
  await expect
    .poll(() => summary.evaluate((element) => element === document.activeElement || element.contains(document.activeElement)), {
      message: 'Focus should move to the error summary so screen-reader users hear the errors straight away.',
    })
    .toBe(true);
}

export async function expectFirstErrorSummaryLinkTargetsInvalidControl(
  page: Page,
  summarySelector = ERROR_SUMMARY_SELECTOR
): Promise<void> {
  const errorSummary = page.locator(summarySelector).first();
  await expect(errorSummary, 'Expected an error summary for the invalid form.').toBeVisible();

  const firstErrorLink = errorSummary.locator('a').first();
  await expect(firstErrorLink, 'The error summary should include a link to the invalid field.').toBeVisible();

  // GOV.UK links use a fragment href; CCD event forms use script-driven links without one. Either way the
  // contract is the same: Enter on the link puts focus on the invalid field, which describes its error.
  const href = await firstErrorLink.getAttribute('href');
  // `href="#"` is a script-driven link too: it names no target, so only the focus behaviour is judged.
  const fragmentTarget = href && href.trim() !== '#' ? resolveSamePageFragmentTarget(href, page.url()) : undefined;
  if (fragmentTarget) {
    expect(fragmentTarget.error, 'Error summary link target is not a field on this page').toBe('');
    await expect(
      page.locator(`#${cssEscape(fragmentTarget.targetId)}`).first(),
      `Expected error summary target "${fragmentTarget.href}" to exist on the page.`
    ).toBeVisible();
  }

  await firstErrorLink.focus();
  await page.keyboard.press('Enter');
  const focusState = await getFocusState(page, summarySelector, fragmentTarget?.targetId);
  const problems: string[] = [];
  if (!focusState.focusLeftSummary || !focusState.focusOnFormField) {
    problems.push(
      `Activating the first error-summary link with Enter should move focus to the invalid field. Focus state: ${JSON.stringify(focusState)}`
    );
  }
  if (fragmentTarget && !focusState.focusOnTarget) {
    problems.push(
      `Focus should land on "#${fragmentTarget.targetId}" or a control inside it. Focus state: ${JSON.stringify(focusState)}`
    );
  }
  if (focusState.focusOnFormField) {
    const descriptionState = await getTargetDescriptionState(page.locator(':focus'));
    if (!descriptionState.hasVisibleErrorDescription) {
      problems.push(
        `The focused invalid field should reference its visible error message via aria-describedby. Description state: ${JSON.stringify(descriptionState)}`
      );
    }
  }

  expect(problems, ['Invalid-form contract failed.', `Current URL: ${page.url()}`, ...problems].join('\n')).toEqual([]);
}

async function getFocusState(
  page: Page,
  summarySelector: string,
  targetId?: string
): Promise<{
  activeId: string;
  activeTag: string;
  focusLeftSummary: boolean;
  focusOnFormField: boolean;
  focusOnTarget: boolean;
}> {
  return page.evaluate(
    ({ selector, id }) => {
      const activeElement = document.activeElement;
      const summary = document.querySelector(selector);
      const targetElement = id ? document.getElementById(id) : null;
      return {
        activeId: activeElement?.id ?? '',
        activeTag: activeElement?.tagName ?? '',
        focusLeftSummary: Boolean(activeElement && summary && !summary.contains(activeElement)),
        focusOnFormField: Boolean(
          activeElement?.matches(
            'input, select, textarea, fieldset, [contenteditable="true"], [role="textbox"], [role="radiogroup"], [role="group"]'
          )
        ),
        focusOnTarget: Boolean(targetElement && activeElement && targetElement.contains(activeElement)),
      };
    },
    { selector: summarySelector, id: targetId }
  );
}

async function getTargetDescriptionState(target: Locator): Promise<{
  describedBy: string[];
  visibleDescriptions: { id: string; className: string; text: string }[];
  hasVisibleErrorDescription: boolean;
}> {
  return target.evaluate((element) => {
    // The link may target a fieldset or wrapper; the description can sit on it or on a control inside it.
    const candidates = [element, ...Array.from(element.querySelectorAll('input, select, textarea, fieldset'))];
    const describedBy = Array.from(
      new Set(candidates.flatMap((candidate) => (candidate.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)))
    );
    const visibleDescriptions = describedBy
      .map((id) => document.getElementById(id))
      .filter((description): description is HTMLElement => Boolean(description))
      .filter((description) => {
        const style = window.getComputedStyle(description);
        return style.visibility !== 'hidden' && style.display !== 'none' && description.getClientRects().length > 0;
      })
      .map((description) => ({
        id: description.id,
        className: description.className,
        text: description.textContent?.trim() ?? '',
      }));

    return {
      describedBy,
      visibleDescriptions,
      hasVisibleErrorDescription: visibleDescriptions.some(
        (description) => /error/i.test(description.id) || /error/i.test(String(description.className))
      ),
    };
  });
}

function cssEscape(value: string): string {
  return value.replaceAll(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, String.raw`\$1`);
}

export function resolveSamePageFragmentTarget(
  href: string | null,
  currentUrl: string
): { href: string; targetId: string; error: string } {
  if (!href) {
    return {
      href: '',
      targetId: '',
      error: 'Error summary link should target an element id, for example "#reason". Current href is empty.',
    };
  }

  const targetUrl = new URL(href, currentUrl);
  const pageUrl = new URL(currentUrl);
  if (!targetUrl.hash) {
    return {
      href,
      targetId: '',
      error: `Error summary link should include a fragment targeting the invalid control, for example "#reason". Current href: "${href}".`,
    };
  }

  if (targetUrl.origin !== pageUrl.origin || targetUrl.pathname !== pageUrl.pathname || targetUrl.search !== pageUrl.search) {
    return {
      href,
      targetId: '',
      error: `Error summary link should target the current page plus an element fragment. Current href: "${href}", current URL: "${currentUrl}".`,
    };
  }

  const targetId = decodeURIComponent(targetUrl.hash.slice(1));
  if (!/^[A-Za-z][\w:.-]*$/.test(targetId)) {
    return {
      href,
      targetId: '',
      error: `Error summary link fragment should be a valid element id. Current href: "${href}".`,
    };
  }

  return { href, targetId, error: '' };
}
