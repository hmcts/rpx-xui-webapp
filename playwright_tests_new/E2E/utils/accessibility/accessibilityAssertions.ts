import { expect, type Locator, type Page } from '@playwright/test';
import {
  AccessibilityCheckProblemsError,
  expectPrecondition,
  type AccessibilityBehaviourCheck,
  type AccessibilityCheckProblem,
  type AccessibilityCheckReport,
} from './accessibilityChecks';
import { SKIP_LINK_SELECTOR } from './keyboardAccessibility';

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
  { timeout, requireSummaryFocus = false }: AssertionOptions & { requireSummaryFocus?: boolean } = {}
): Promise<void> {
  const errorSummary = page.locator(summarySelector).first();
  await expectPrecondition(expect(errorSummary, 'Expected an error summary for the invalid form.').toBeVisible({ timeout }));

  if (requireSummaryFocus) {
    await expect(errorSummary, 'ATCE-3: invalid submission should focus the visible error summary').toBeFocused({ timeout });
  }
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

  if (requireSummaryFocus) {
    await page.keyboard.press('Tab');
    await expect(firstErrorLink, 'ATCE-3: Tab reaches the summary link').toBeFocused({ timeout });
  } else {
    await firstErrorLink.focus();
  }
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
  /**
   * Where focus is once the new view is ready: on the new view's main heading, main region or skip-link target
   * (`destination`), still on the link or button that started the navigation (`trigger`), dropped to the body, or
   * somewhere else.
   */
  focus: 'destination' | 'trigger' | 'body' | 'other';
  focusDescription: string;
};

/** Review-only: where focus lands after a route change is guidance, not a WCAG success criterion. */
export const ROUTE_CHANGE_FOCUS_RULE = 'route-change-focus';

/**
 * Behavioural check for in-app (single-page) navigation. `navigate` performs the user action, such as clicking a
 * menu link; `ready` proves the destination view is usable. Without a page load, screen reader users only learn
 * the page changed if focus moves to the new content and the title updates.
 *
 * One check, because the navigation leaves the audited URL and the runner skips every check after that. A stale or
 * empty title fails 2.4.2 (Page Titled): the title no longer describes the page. No success criterion says where
 * focus must go after a route change, so once the title passes, focus that stays on the trigger, drops to the body
 * or lands elsewhere is a review item (2.4.3 Focus Order is the consideration; GOV.UK guidance for single-page apps
 * moves focus to the new page's heading or main content).
 */
export function routeChangeChecks(
  page: Page,
  options: { navigate: () => Promise<void>; ready: () => Promise<void> }
): AccessibilityBehaviourCheck[] {
  return [
    {
      name: 'After in-app navigation, the page title describes the new page (2.4.2) and focus moves to the new content (review: 2.4.3, GOV.UK single-page app guidance)',
      run: async (): Promise<void | AccessibilityCheckReport> => {
        const result = await observeRouteChange(page, options.navigate, options.ready);
        expect(result.titleAfter.trim(), 'The new page should have a title.').not.toBe('');
        expect(result.titleAfter, `The title stayed "${result.titleBefore}" after navigating to a different page.`).not.toBe(
          result.titleBefore
        );
        if (result.fullReload || result.focus === 'destination') return;
        return {
          status: 'needs-review',
          message: `Focus after navigation is on ${result.focusDescription}. Screen reader users may not learn the page changed; consider moving focus to the main heading or main content (tabindex="-1") when the route changes.`,
          rules: [ROUTE_CHANGE_FOCUS_RULE],
        };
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
  return page.evaluate(
    ({ before, skipLinkSelector }) => {
      const marked = window as unknown as { __a11yRouteMarker?: boolean; __a11yRouteTrigger?: Element | null };
      const fullReload = !marked.__a11yRouteMarker;
      const trigger = marked.__a11yRouteTrigger;
      let active: Element | null = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      const main = document.querySelector('main, [role="main"]');
      const mainHeading = main?.querySelector('h1, [role="heading"][aria-level="1"]');
      const skipHash = document.querySelector<HTMLAnchorElement>(skipLinkSelector)?.hash ?? '';
      const skipTarget = skipHash ? document.getElementById(decodeURIComponent(skipHash.slice(1))) : null;
      const describe = (element: Element | null): string => {
        if (!element) return 'nothing';
        const name = (element.getAttribute('aria-label') || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
        return `<${element.tagName.toLowerCase()}>${name ? ` "${name}"` : ''}`;
      };
      let focus: RouteChangeObservation['focus'] = 'other';
      if (!active || active === document.body || active === document.documentElement) focus = 'body';
      // A trigger that survives the navigation (a tab or pager link inside main) is checked before the destination.
      else if (trigger?.isConnected && (active === trigger || trigger.contains(active))) focus = 'trigger';
      else if ([main, mainHeading, skipTarget].includes(active)) focus = 'destination';
      delete marked.__a11yRouteMarker;
      delete marked.__a11yRouteTrigger;
      const inMain = main && active && main.contains(active) ? ' inside the main content' : '';
      return {
        fullReload,
        titleBefore: before,
        titleAfter: document.title,
        focus,
        focusDescription:
          focus === 'body'
            ? 'the document body (focus was dropped)'
            : focus === 'trigger'
              ? `the link or button that was activated, ${describe(active)} (focus stayed on the trigger)`
              : `${describe(active)}${inMain}`,
      };
    },
    { before: titleBefore, skipLinkSelector: SKIP_LINK_SELECTOR }
  );
}

export async function expectSkipLinkBypassesToMain(page: Page): Promise<void> {
  const skipLink = page.locator('a.govuk-skip-link').first();
  await expect(skipLink, 'A keyboard-operable skip link should be available.').toBeAttached();
  const href = await skipLink.getAttribute('href');
  expect(href, 'The skip link should include a fragment target.').not.toBeNull();
  const currentUrl = new URL(page.url());
  const targetUrl = new URL(href!, currentUrl);
  expect(targetUrl.origin, 'The skip link should stay on the current origin.').toBe(currentUrl.origin);
  expect(`${targetUrl.pathname}${targetUrl.search}`, 'The skip link should target the current page.').toBe(
    `${currentUrl.pathname}${currentUrl.search}`
  );
  expect(targetUrl.hash, 'The skip link should target a fragment on the current page.').toMatch(/^#[^#]+$/);
  const targetId = decodeURIComponent(targetUrl.hash.slice(1));
  const target = page.locator(`#${targetId}`).first();
  await expect(target, 'The skip link target should exist.').toBeAttached();
  const pointsToMain = await target.evaluate(
    (element) => element.matches('main, [role="main"]') || Boolean(element.querySelector('main, [role="main"]'))
  );
  expect(pointsToMain, 'The skip link should bypass repeated content to the main landmark.').toBe(true);

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  const focusableCount = await page
    .locator(
      'a[href]:visible, button:visible, input:not([type="hidden"]):visible, select:visible, textarea:visible, [tabindex]:not([tabindex="-1"]):visible'
    )
    .count();
  let skipLinkReached = false;
  for (let index = 0; index < focusableCount + 1; index += 1) {
    await page.keyboard.press('Tab');
    skipLinkReached = await skipLink.evaluate((element) => document.activeElement === element);
    if (skipLinkReached) break;
  }
  expect(skipLinkReached, 'Keyboard Tab navigation should reach the skip link.').toBe(true);
  await page.keyboard.press('Enter');
  expect(new URL(page.url()).hash, 'Keyboard activation should follow the skip link to main content.').toBe(targetUrl.hash);
  const focusReachedMain = async () =>
    page.evaluate(() => {
      const main = document.querySelector('main, [role="main"]');
      return main instanceof HTMLElement && (document.activeElement === main || main.contains(document.activeElement));
    });
  if (!(await focusReachedMain())) {
    await page.keyboard.press('Tab');
    expect(
      await focusReachedMain(),
      'After activating the skip link, focus or the next Tab stop should be in main content.'
    ).toBe(true);
  }
}

/** A radio group whose radios have no `name`, so the browser does not treat it as a separate group. */
export const RADIO_GROUP_NAME_RULE = 'radio-group-name';
/** One `name` reused by radios in different questions, so they form one group across those questions. */
export const RADIO_GROUP_SHARED_NAME_RULE = 'radio-group-shared-name';

export type RadioGroupFinding = {
  rule: typeof RADIO_GROUP_NAME_RULE | typeof RADIO_GROUP_SHARED_NAME_RULE;
  level: 'error';
  message: string;
  selector: string;
  html: string;
  codeLocation: { tag: string; id?: string; accessibleName?: string };
};

/**
 * Browsers and screen readers group radios by `name` and form owner, not by fieldset. Radios with no `name` are each
 * a separate Tab stop and Chrome announces them as one set ("2 of 10") across every question on the page; a `name`
 * reused across questions joins those questions into one group. Both fail 1.3.1 (A) and 4.1.2 (A).
 *
 * Angular's radio form directive has its own `name` input, so `[name]="..."` on an input with `formControl` or
 * `formControlName` never reaches the DOM; the template also needs `[attr.name]` (or a static `name="..."`).
 */
export async function collectRadioGroupFindings(page: Page): Promise<RadioGroupFinding[]> {
  return page.evaluate(() => {
    const visible = (element: Element): boolean => {
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const legendText = (group: Element): string =>
      (
        group.querySelector(':scope > legend')?.textContent ??
        group.getAttribute('aria-label') ??
        (group.getAttribute('aria-labelledby') ?? '')
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
      )
        .replace(/\s+/g, ' ')
        .trim();
    const selectorFor = (element: Element): string => {
      if (element.id) return `#${CSS.escape(element.id)}`;
      const parts: string[] = [];
      let current: Element | null = element;
      while (current && current !== document.body && parts.length < 4) {
        const parent: Element | null = current.parentElement;
        const sameTag = parent ? Array.from(parent.children).filter((child) => child.tagName === current!.tagName) : [];
        const nth = sameTag.length > 1 ? `:nth-of-type(${sameTag.indexOf(current) + 1})` : '';
        parts.unshift(current.id ? `#${CSS.escape(current.id)}` : `${current.tagName.toLowerCase()}${nth}`);
        if (current.id) break;
        current = parent;
      }
      return parts.join(' > ');
    };
    const groupOf = (radio: Element): Element =>
      radio.closest('fieldset, [role="radiogroup"]') ?? radio.closest('.govuk-radios') ?? radio.parentElement ?? radio;
    const finding = (
      rule: 'radio-group-name' | 'radio-group-shared-name',
      group: Element,
      message: string
    ): {
      rule: 'radio-group-name' | 'radio-group-shared-name';
      level: 'error';
      message: string;
      selector: string;
      html: string;
      codeLocation: { tag: string; id?: string; accessibleName?: string };
    } => {
      const question = legendText(group);
      return {
        rule,
        level: 'error',
        message,
        selector: selectorFor(group),
        html: group.outerHTML.replace(/\s+/g, ' ').slice(0, 500),
        codeLocation: {
          tag: group.tagName.toLowerCase(),
          ...(group.id ? { id: group.id } : {}),
          ...(question ? { accessibleName: question.slice(0, 160) } : {}),
        },
      };
    };

    const radios = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(visible);
    const groups = new Map<Element, HTMLInputElement[]>();
    radios.forEach((radio) => groups.set(groupOf(radio), [...(groups.get(groupOf(radio)) ?? []), radio]));

    const findings: ReturnType<typeof finding>[] = [];
    groups.forEach((members, group) => {
      const unnamed = members.filter((radio) => !radio.getAttribute('name')?.trim());
      if (unnamed.length > 0) {
        const question = legendText(group);
        findings.push(
          finding(
            'radio-group-name',
            group,
            `${unnamed.length} of ${members.length} radios in ${question ? `"${question.slice(0, 80)}"` : 'this group'} have no name attribute, so assistive technology does not expose them as a separate group (ids: ${unnamed
              .map((radio) => radio.id || '(none)')
              .slice(0, 4)
              .join(', ')}).`
          )
        );
      }
    });

    // The same name in the same form owner across different questions. Only explicit question groups (fieldset or
    // radiogroup) count: one radio per table row sharing a name is a single group laid out across rows.
    const byName = new Map<string, Set<Element>>();
    radios.forEach((radio) => {
      const name = radio.getAttribute('name')?.trim();
      const question = radio.closest('fieldset, [role="radiogroup"]');
      if (!name || !question) return;
      const key = `${name}\u0000${radio.form ? Array.from(document.forms).indexOf(radio.form) : 'none'}`;
      byName.set(key, (byName.get(key) ?? new Set()).add(question));
    });
    byName.forEach((groupSet, key) => {
      if (groupSet.size < 2) return;
      const name = key.split('\u0000')[0];
      const questions = Array.from(groupSet)
        .map((group) => legendText(group) || '(no legend)')
        .map((text) => `"${text.slice(0, 60)}"`)
        .join(', ');
      findings.push(
        finding(
          'radio-group-shared-name',
          Array.from(groupSet)[1],
          `Radios named "${name}" appear in ${groupSet.size} separate questions (${questions}), so they behave as one group.`
        )
      );
    });
    return findings;
  });
}

export async function expectRadioGroupsToHaveDistinctNames(page: Page): Promise<void> {
  const findings = await collectRadioGroupFindings(page);
  if (findings.length > 0) {
    throw new AccessibilityCheckProblemsError(
      ['Each radio question should be its own named group (1.3.1, 4.1.2).', `Current URL: ${page.url()}`].join('\n'),
      findings.map(({ rule, message, html }) => ({ rule, message, html }))
    );
  }
}

export async function expectNarrowViewportReflow(page: Page): Promise<void> {
  const originalViewport = page.viewportSize();
  expect(originalViewport, 'A fixed viewport is required for the narrow-layout check.').not.toBeNull();

  await page.setViewportSize({ width: 320, height: originalViewport!.height });
  let hasHorizontalOverflow = false;
  let mainContentRemainsUsable = false;
  try {
    ({ hasHorizontalOverflow, mainContentRemainsUsable } = await page.evaluate(() => {
      const main = document.querySelector('main');
      if (!(main instanceof HTMLElement)) {
        return { hasHorizontalOverflow: false, mainContentRemainsUsable: false };
      }
      const heading = main.querySelector('h1');
      const primaryControl = Array.from(main.querySelectorAll('button, input, select, textarea, a[href]')).find(
        (element) => element instanceof HTMLElement && element.getClientRects().length > 0
      );
      const mainBounds = main.getBoundingClientRect();
      const headingBounds = heading?.getBoundingClientRect();
      const controlBounds = primaryControl?.getBoundingClientRect();
      return {
        hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        mainContentRemainsUsable:
          mainBounds.width > 0 &&
          mainBounds.left >= 0 &&
          mainBounds.right <= window.innerWidth + 1 &&
          main.scrollWidth <= main.clientWidth + 1 &&
          (!headingBounds || (headingBounds.width > 0 && headingBounds.right > 0 && headingBounds.left < window.innerWidth)) &&
          (!primaryControl ||
            Boolean(
              controlBounds && controlBounds.width > 0 && controlBounds.left >= -1 && controlBounds.right <= window.innerWidth + 1
            )),
      };
    }));
  } finally {
    await page.setViewportSize(originalViewport!);
  }

  expect(hasHorizontalOverflow, 'The page should reflow at a 320px viewport without horizontal page overflow.').toBe(false);
  expect(mainContentRemainsUsable, 'Main content and visible controls should remain usable at a 320px viewport.').toBe(true);
}
