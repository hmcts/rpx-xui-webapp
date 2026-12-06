import { expect, type Locator, type Page } from '@playwright/test';
import {
  AccessibilityCheckProblemsError,
  expectPrecondition,
  type AccessibilityBehaviourCheck,
  type AccessibilityCheckProblem,
} from './accessibilityChecks';

export type { AccessibilityBehaviourCheck } from './accessibilityChecks';

/** `timeout` overrides the configured expect timeout for the waiting assertions; leave it unset in journeys. */
type AssertionOptions = { timeout?: number };

const ERROR_SUMMARY_SELECTOR = '.govuk-error-summary';

/**
 * Behavioural checks for a page state that shows validation errors. They run after the engines have scanned
 * the error state. `submit` re-sends the invalid form; `correct` (optional) fixes the input so the last check
 * can confirm the errors clear on resubmission.
 */
export function errorFlowChecks(
  page: Page,
  options: { submit: Locator; correct?: () => Promise<void>; summarySelector?: string } & AssertionOptions
): AccessibilityBehaviourCheck[] {
  const summarySelector = options.summarySelector ?? ERROR_SUMMARY_SELECTOR;
  const { timeout } = options;
  const checks: AccessibilityBehaviourCheck[] = [
    {
      name: 'Submitting the invalid form moves focus to the error summary (3.3.1, GOV.UK error summary)',
      run: () => expectSubmitMovesFocusToErrorSummary(page, options.submit, summarySelector, { timeout }),
    },
    {
      name: 'The first error-summary link moves focus to its invalid field, which references the error text (2.4.3, 3.3.1)',
      run: () => expectFirstErrorSummaryLinkTargetsInvalidControl(page, summarySelector, { timeout }),
    },
  ];
  if (options.correct) {
    const correct = options.correct;
    checks.push({
      name: 'Correcting the input and resubmitting clears the errors (3.3.3)',
      run: async () => {
        await correct();
        await options.submit.click();
        await expect(page.locator(summarySelector), 'The error summary should disappear once the input is valid.').toBeHidden({
          timeout,
        });
        await expect(page, 'The "Error:" title prefix should be removed once the input is valid.').not.toHaveTitle(/^Error:/, {
          timeout,
        });
      },
    });
  }
  return checks;
}

export async function expectSubmitMovesFocusToErrorSummary(
  page: Page,
  submit: Locator,
  summarySelector = ERROR_SUMMARY_SELECTOR,
  { timeout }: AssertionOptions = {}
): Promise<void> {
  await submit.click();
  const summary = page.locator(summarySelector).first();
  await expectPrecondition(expect(summary, 'Submitting the invalid form should show an error summary.').toBeVisible({ timeout }));
  await expect
    .poll(() => summary.evaluate((element) => element === document.activeElement || element.contains(document.activeElement)), {
      message: 'Focus should move to the error summary so screen-reader users hear the errors straight away.',
      timeout,
    })
    .toBe(true);
}

export async function expectFirstErrorSummaryLinkTargetsInvalidControl(
  page: Page,
  summarySelector = ERROR_SUMMARY_SELECTOR,
  { timeout }: AssertionOptions = {}
): Promise<void> {
  const errorSummary = page.locator(summarySelector).first();
  await expectPrecondition(expect(errorSummary, 'Expected an error summary for the invalid form.').toBeVisible({ timeout }));

  const firstErrorLink = errorSummary.locator('a').first();
  await expect(firstErrorLink, 'The error summary should include a link to the invalid field.').toBeVisible({ timeout });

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
    ).toBeVisible({ timeout });
  }

  await firstErrorLink.focus();
  await page.keyboard.press('Enter');
  const focusState = await getFocusState(page, summarySelector, fragmentTarget?.targetId);
  const problems: AccessibilityCheckProblem[] = [];
  if (!focusState.focusLeftSummary || !focusState.focusOnFormField) {
    problems.push({
      message: `Activating the first error-summary link with Enter should move focus to the invalid field. Focus state: ${JSON.stringify(focusState)}`,
    });
  }
  if (fragmentTarget && !focusState.focusOnTarget) {
    problems.push({
      message: `Focus should land on "#${fragmentTarget.targetId}" or a control inside it. Focus state: ${JSON.stringify(focusState)}`,
    });
  }
  if (focusState.focusOnFormField) {
    const descriptionState = await getTargetDescriptionState(page.locator(':focus'));
    if (!descriptionState.hasVisibleErrorDescription) {
      problems.push({
        rule: 'error-description-not-associated',
        message: `The focused invalid field should reference its visible error message via aria-describedby. Description state: ${JSON.stringify(descriptionState)}`,
        html: descriptionState.nearbyErrorHtml,
      });
    }
  }

  if (problems.length > 0) {
    throw new AccessibilityCheckProblemsError(
      ['Invalid-form contract failed.', `Current URL: ${page.url()}`].join('\n'),
      problems
    );
  }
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
  nearbyErrorHtml?: string;
}> {
  return target.evaluate((element) => {
    const isVisible = (candidate: Element): boolean => {
      const style = window.getComputedStyle(candidate);
      return style.visibility !== 'hidden' && style.display !== 'none' && candidate.getClientRects().length > 0;
    };
    // The link may target a fieldset or wrapper; the description can sit on it or on a control inside it. GOV.UK
    // date inputs, radios and checkboxes describe the error on the enclosing fieldset or group, while focus lands
    // on the first input inside it.
    const candidates = [
      element,
      ...Array.from(element.querySelectorAll('input, select, textarea, fieldset')),
      element.parentElement?.closest('fieldset'),
      element.parentElement?.closest('[role="group"]'),
    ].filter((candidate): candidate is Element => Boolean(candidate));
    const describedBy = Array.from(
      new Set(candidates.flatMap((candidate) => (candidate.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)))
    );
    const visibleDescriptions = describedBy
      .map((id) => document.getElementById(id))
      .filter((description): description is HTMLElement => Boolean(description))
      .filter(isVisible)
      .map((description) => ({
        id: description.id,
        className: description.className,
        text: description.textContent?.trim() ?? '',
      }));

    // The visible error text beside the field, recorded so a known unassociated-error pattern can be recognised.
    const nearbyError = Array.from(
      (element.closest('.govuk-form-group, .form-group, fieldset') ?? element.parentElement ?? element).querySelectorAll(
        '.govuk-error-message, .error-message'
      )
    ).find(isVisible);

    return {
      describedBy,
      visibleDescriptions,
      hasVisibleErrorDescription: visibleDescriptions.some(
        (description) => /error/i.test(description.id) || /error/i.test(String(description.className))
      ),
      ...(nearbyError ? { nearbyErrorHtml: nearbyError.outerHTML.slice(0, 500) } : {}),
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

export type RouteChangeObservation = {
  /** The navigation reloaded the document, so the browser reset focus and nothing app-specific is judged. */
  fullReload: boolean;
  titleBefore: string;
  titleAfter: string;
  /** Where focus is once the new view is ready. */
  focus: 'main' | 'trigger' | 'body' | 'other';
  focusDescription: string;
};

/**
 * Behavioural checks for in-app (single-page) navigation. `navigate` performs the user action, such as clicking a
 * menu link; `ready` proves the destination view is usable. Without a page load, screen reader users only learn
 * the page changed if focus moves to the new content and the title updates.
 */
export function routeChangeChecks(
  page: Page,
  options: { navigate: () => Promise<void>; ready: () => Promise<void> }
): AccessibilityBehaviourCheck[] {
  let observation: Promise<RouteChangeObservation> | undefined;
  const observe = () => (observation ??= observeRouteChange(page, options.navigate, options.ready));
  return [
    {
      name: 'After in-app navigation, focus moves to the new page content (2.4.3, 4.1.3)',
      run: async () => {
        const result = await observe();
        expect(
          result.fullReload || result.focus === 'main',
          `Focus after navigation is on ${result.focusDescription}. Move focus to the main heading or main content (tabindex="-1") when the route changes.`
        ).toBe(true);
      },
    },
    {
      name: 'After in-app navigation, the page title describes the new page (2.4.2)',
      run: async () => {
        const result = await observe();
        expect(result.titleAfter.trim(), 'The new page should have a title.').not.toBe('');
        expect(result.titleAfter, `The title stayed "${result.titleBefore}" after navigating to a different page.`).not.toBe(
          result.titleBefore
        );
      },
    },
  ];
}

export async function observeRouteChange(
  page: Page,
  navigate: () => Promise<void>,
  ready: () => Promise<void>
): Promise<RouteChangeObservation> {
  const titleBefore = await page.evaluate(() => {
    const marked = window as unknown as { __a11yRouteMarker?: boolean; __a11yRouteTrigger?: Element | null };
    marked.__a11yRouteMarker = true;
    marked.__a11yRouteTrigger = null;
    document.addEventListener(
      'click',
      (event) => {
        marked.__a11yRouteTrigger = event.target instanceof Element ? (event.target.closest('a, button') ?? event.target) : null;
      },
      { capture: true, once: true }
    );
    return document.title;
  });
  await navigate();
  await ready();
  return page.evaluate((before) => {
    const marked = window as unknown as { __a11yRouteMarker?: boolean; __a11yRouteTrigger?: Element | null };
    const fullReload = !marked.__a11yRouteMarker;
    let active: Element | null = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const main = document.querySelector('main, [role="main"]');
    const describe = (element: Element | null): string => {
      if (!element) return 'nothing';
      const name = (element.getAttribute('aria-label') || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      return `<${element.tagName.toLowerCase()}>${name ? ` "${name}"` : ''}`;
    };
    let focus: 'main' | 'trigger' | 'body' | 'other' = 'other';
    if (!active || active === document.body || active === document.documentElement) focus = 'body';
    else if (main && (main === active || main.contains(active))) focus = 'main';
    else if (marked.__a11yRouteTrigger && (active === marked.__a11yRouteTrigger || marked.__a11yRouteTrigger.contains(active)))
      focus = 'trigger';
    delete marked.__a11yRouteMarker;
    delete marked.__a11yRouteTrigger;
    return {
      fullReload,
      titleBefore: before,
      titleAfter: document.title,
      focus,
      focusDescription:
        focus === 'body'
          ? 'the document body (focus was dropped)'
          : focus === 'trigger'
            ? `the link or button that was activated, ${describe(active)}`
            : describe(active),
    };
  }, titleBefore);
}
