import type { Page } from '@playwright/test';
import { installColourHelpers, type IndicatorSnapshot, type SettleStats } from './colourContrast';

export type KeyboardFinding = {
  rule:
    | 'keyboard-unreachable'
    | 'keyboard-trap'
    | 'focus-not-visible'
    | 'focus-obscured'
    | 'skip-link-not-working'
    | 'keyboard-focus-lost'
    | 'keyboard-traversal-limit'
    | 'focus-text-low-contrast'
    | 'focus-indicator-low-contrast';
  message: string;
  selector?: string;
  html?: string;
};

export type KeyboardTabStop = { index: number; selector: string; name: string; tag: string };

export type KeyboardEvidence = {
  url: string;
  tabStops: KeyboardTabStop[];
  completedCycle: boolean;
  /** The total wait for focus transitions ran out, so later stops were judged without waiting for them to finish. */
  settleBudgetSpent: boolean;
  /** How many stops waited for focus transitions, and how many infinite animations (spinners) were not waited for. */
  settle: SettleStats;
  findings: KeyboardFinding[];
};

type StopState = KeyboardTabStop & {
  key: string;
  lastStopConnected: boolean;
  isStartSentinel: boolean;
  isBody: boolean;
  focusChanged: boolean;
  obscured: boolean;
  html: string;
  /** Focused text contrast, reported only when the unfocused text met its threshold. */
  focusTextContrast?: { ratio: number; required: number };
  indicatorContrast?: number;
};

declare global {
  interface Window {
    __a11yKeyboard?: {
      keys: WeakMap<Element, string>;
      base: WeakMap<Element, string>;
      indicatorBase: WeakMap<Element, IndicatorSnapshot>;
      textBase: WeakMap<Element, boolean>;
      next: number;
      last?: Element;
    };
  }
}

export const DEFAULT_MAX_TAB_STOPS = 150;

/** Rules that record a gap in what was checked rather than a defect; reported for review, not as failures. */
export const KEYBOARD_COVERAGE_RULES: ReadonlySet<string> = new Set(['keyboard-traversal-limit']);

/** Coverage gaps plus heuristics whose background estimate needs a person to confirm. */
export const KEYBOARD_REVIEW_RULES: ReadonlySet<string> = new Set([...KEYBOARD_COVERAGE_RULES, 'focus-indicator-low-contrast']);

export type KeyboardTraversalOptions = {
  maxTabStops?: number;
  /**
   * Only judge whether focus is visible at each stop. Used for the forced-colours pass, where reachability, traps
   * and the skip link were already checked by the full traversal and colours are replaced by system colours.
   */
  focusOnly?: boolean;
};

/**
 * Presses Tab through the page from the top and records where focus goes. Covers what a DOM-order snapshot
 * cannot: 2.1.1 reachability, 2.1.2 traps, 2.4.7 visible focus, 2.4.11 focus not entirely hidden, and 2.4.1
 * skip-link activation, plus 1.4.3 text contrast and 1.4.11 indicator contrast in the focused state.
 * Restores focus, scroll position and the URL fragment afterwards.
 */
export async function collectKeyboardAccessibilityFindings(
  page: Page,
  options: KeyboardTraversalOptions = {}
): Promise<KeyboardEvidence> {
  const maxTabStops = options.maxTabStops ?? DEFAULT_MAX_TAB_STOPS;
  const focusOnly = options.focusOnly ?? false;
  const start = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY, hash: window.location.hash }));
  await installColourHelpers(page);
  await prepareTraversal(page, focusOnly);

  const findings: KeyboardFinding[] = [];
  const stops: StopState[] = [];
  const seen = new Set<string>();
  let completedCycle = false;
  let settleBudgetSpent = false;
  let settle: SettleStats = { waits: 0, infiniteAnimationsIgnored: 0 };
  let previousKey = '';
  let repeats = 0;

  try {
    for (let press = 0; press < maxTabStops; press += 1) {
      await page.keyboard.press('Tab');
      const stop = await readFocusedStop(page, stops.length, focusOnly);
      if (stop.isBody && !stop.lastStopConnected) {
        // The focused element was removed (for example by a re-render), so focus fell back to the page.
        findings.push({
          rule: 'keyboard-focus-lost',
          message:
            'The focused element was removed from the page during Tab navigation, so focus fell back to the start of the page.',
          selector: stops.at(-1)?.selector,
          html: stops.at(-1)?.html,
        });
        break;
      }
      if (stop.isBody || stop.isStartSentinel) {
        completedCycle = true;
        break;
      }
      if (stops.length > 0 && stop.key === stops[0].key) {
        completedCycle = true;
        break;
      }
      if (stop.key === previousKey) {
        // While focus moves inside an iframe, the top document keeps reporting the iframe itself.
        if (stop.tag === 'iframe') continue;
        repeats += 1;
        if (repeats >= 2) {
          findings.push({
            rule: 'keyboard-trap',
            message: 'Pressing Tab does not move focus away from this element.',
            selector: stop.selector,
            html: stop.html,
          });
          break;
        }
        continue;
      }
      repeats = 0;
      previousKey = stop.key;
      if (seen.has(stop.key)) {
        findings.push({
          rule: 'keyboard-trap',
          message:
            'Tab cycles back to an earlier element without reaching the end of the page, so later content cannot be reached.',
          selector: stop.selector,
          html: stop.html,
        });
        break;
      }
      seen.add(stop.key);
      stops.push(stop);
      if (!stop.focusChanged) {
        findings.push({
          rule: 'focus-not-visible',
          message: 'The element looks the same focused and unfocused, so keyboard users cannot see where focus is.',
          selector: stop.selector,
          html: stop.html,
        });
      }
      if (focusOnly) continue;
      if (stop.focusTextContrast) {
        findings.push({
          rule: 'focus-text-low-contrast',
          message: `Focused text contrast is ${stop.focusTextContrast.ratio.toFixed(2)}:1, below ${stop.focusTextContrast.required}:1; the unfocused text meets it.`,
          selector: stop.selector,
          html: stop.html,
        });
      }
      if (stop.focusChanged && stop.indicatorContrast !== undefined && stop.indicatorContrast < 3) {
        findings.push({
          rule: 'focus-indicator-low-contrast',
          message: `Review: the strongest part of the focus indicator has ${stop.indicatorContrast.toFixed(2)}:1 contrast, below 3:1, against what is behind it or the unfocused state.`,
          selector: stop.selector,
          html: stop.html,
        });
      }
      if (stop.obscured) {
        findings.push({
          rule: 'focus-obscured',
          message: 'The focused element is entirely covered by other content.',
          selector: stop.selector,
          html: stop.html,
        });
      }
    }

    ({ settleBudgetSpent, settle } = await page.evaluate(() => ({
      settleBudgetSpent: window.__a11yColour!.settleBudgetSpent(),
      settle: window.__a11yColour!.settleStats(),
    })));
    const stoppedByFinding = findings.some(
      (finding) => finding.rule === 'keyboard-trap' || finding.rule === 'keyboard-focus-lost'
    );
    if (!completedCycle && !stoppedByFinding) {
      findings.push({
        rule: 'keyboard-traversal-limit',
        message: `Stopped after ${maxTabStops} Tab presses without reaching the end of the page; later elements were not checked.`,
      });
    }

    if (completedCycle && !focusOnly) {
      findings.push(...(await findUnreachableElements(page, seen)));
    }
    if (!focusOnly) findings.push(...(await checkSkipLink(page)));
  } finally {
    await finishTraversal(page, start);
  }

  return {
    url: page.url(),
    tabStops: stops.map(({ index, selector, name, tag }) => ({ index, selector, name, tag })),
    completedCycle,
    settleBudgetSpent,
    settle,
    findings,
  };
}

async function prepareTraversal(page: Page, focusOnly: boolean): Promise<void> {
  await page.evaluate((skipContrast) => {
    const colour = window.__a11yColour!;
    const state = {
      keys: new WeakMap<Element, string>(),
      base: new WeakMap<Element, string>(),
      indicatorBase: new WeakMap<Element, IndicatorSnapshot>(),
      textBase: new WeakMap<Element, boolean>(),
      next: 0,
    };
    window.__a11yKeyboard = state;
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    // Only what paints: an outline colour without an outline style, a border colour on a zero-width border, a
    // fully transparent outline, border or shadow, or a transparent background turning into the same colour as what
    // is behind it changes nothing on screen (forced colours does exactly this to background-only focus styles, and
    // makes a transparent outline opaque, so that one counts there).
    const styleKey = (element: Element | null, pseudo?: string): string => {
      if (!element) return '';
      const style = window.getComputedStyle(element, pseudo);
      const ownBackground = `${colour.paints(style.backgroundColor) ? style.backgroundColor : 'transparent'} ${style.backgroundImage}`;
      const painted = pseudo ? 'unknown' : colour.paintedBackground(element);
      // With a background image on the way up the composited colour is unknown, so compare the element's own layers.
      const background = painted === 'unknown' ? ownBackground : painted;
      const outline =
        style.outlineStyle === 'none' || Number.parseFloat(style.outlineWidth) === 0 || !colour.paints(style.outlineColor)
          ? 'none'
          : [style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset].join(' ');
      const border = (side: 'top' | 'bottom') =>
        style.getPropertyValue(`border-${side}-style`) === 'none' ||
        Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) === 0 ||
        !colour.paints(style.getPropertyValue(`border-${side}-color`))
          ? 'none'
          : `${style.getPropertyValue(`border-${side}-width`)} ${style.getPropertyValue(`border-${side}-color`)}`;
      const shadowColours = colour.coloursIn(style.boxShadow);
      const boxShadow =
        shadowColours.length > 0 && !shadowColours.some((value) => colour.paints(value)) ? 'none' : style.boxShadow;
      return [
        outline,
        boxShadow,
        background,
        style.color,
        border('top'),
        border('bottom'),
        style.textDecorationLine,
        style.textDecorationThickness,
      ].join('|');
    };
    const appearance = (element: Element): string => {
      const label =
        element instanceof HTMLInputElement && element.labels?.length
          ? element.labels[0]
          : element.nextElementSibling instanceof HTMLLabelElement
            ? element.nextElementSibling
            : null;
      return [
        styleKey(element),
        styleKey(element, '::before'),
        styleKey(element, '::after'),
        styleKey(label),
        styleKey(label, '::before'),
        styleKey(label, '::after'),
        styleKey(element.parentElement),
        // Composite widgets such as Material tabs draw focus on their inner text, not on the focused element.
        ...(element.matches('[role="tab"]') ? Array.from(element.querySelectorAll('*'), (child) => styleKey(child)) : []),
      ].join('#');
    };
    for (const element of Array.from(
      document.querySelectorAll(
        'a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable="true"]'
      )
    )) {
      state.base.set(element, appearance(element));
      if (skipContrast) continue;
      state.indicatorBase.set(element, colour.snapshot(element));
      const text = colour.textContrast(element);
      state.textBase.set(element, Boolean(text && text.ratio >= text.required));
    }
    (window as unknown as { __a11yAppearance: (element: Element) => string }).__a11yAppearance = appearance;

    const sentinel = document.createElement('span');
    sentinel.setAttribute('tabindex', '-1');
    sentinel.setAttribute('data-a11y-keyboard-start', 'true');
    sentinel.style.position = 'absolute';
    sentinel.style.top = '0';
    sentinel.style.left = '0';
    document.body.prepend(sentinel);
    window.scrollTo(0, 0);
    sentinel.focus({ preventScroll: true });
  }, focusOnly);
}

async function readFocusedStop(page: Page, index: number, focusOnly: boolean): Promise<StopState> {
  return page.evaluate(
    async ({ stopIndex, skipContrast }) => {
      const state = window.__a11yKeyboard!;
      const appearance = (window as unknown as { __a11yAppearance: (element: Element) => string }).__a11yAppearance;
      let active: Element | null = document.activeElement;
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
      const element = active ?? document.body;
      const isBody = element === document.body || element === document.documentElement;
      const lastStopConnected = state.last ? state.last.isConnected : true;
      if (!isBody) state.last = element;
      // Focus styles that transition are judged at their end state, not mid-animation.
      if (!isBody) await window.__a11yColour!.settle(element);
      let key = state.keys.get(element);
      if (!key) {
        key = `stop-${state.next++}`;
        state.keys.set(element, key);
      }
      const selectorFor = (target: Element): string => {
        if (target.id) return `#${CSS.escape(target.id)}`;
        const testId = target.getAttribute('data-testid') ?? target.getAttribute('data-test-id');
        if (testId) return `[data-testid="${testId}"]`;
        const name = target.getAttribute('name');
        return name ? `${target.tagName.toLowerCase()}[name="${name}"]` : target.tagName.toLowerCase();
      };
      const name =
        element.getAttribute('aria-label') ||
        (element instanceof HTMLInputElement && element.labels?.[0]?.textContent) ||
        element.textContent ||
        element.getAttribute('title') ||
        '';
      const rect = element.getBoundingClientRect();
      const label = element instanceof HTMLInputElement ? element.labels?.[0] : undefined;
      const inSubtree = (hit: Element | null): boolean =>
        Boolean(
          hit && (element.contains(hit) || hit.contains(element) || (label && (label.contains(hit) || hit.contains(label))))
        );
      const probeRect = rect.width * rect.height < 4 && label ? label.getBoundingClientRect() : rect;
      const points = [
        [probeRect.left + probeRect.width / 2, probeRect.top + probeRect.height / 2],
        [probeRect.left + 2, probeRect.top + 2],
        [probeRect.right - 2, probeRect.top + 2],
        [probeRect.left + 2, probeRect.bottom - 2],
        [probeRect.right - 2, probeRect.bottom - 2],
      ].filter(([x, y]) => x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight);
      const isIframe = element.tagName === 'IFRAME';
      const obscured =
        !isIframe && probeRect.width * probeRect.height >= 4
          ? points.length === 0 || points.every(([x, y]) => !inSubtree(document.elementFromPoint(x, y)))
          : false;
      const base = state.base.get(element);
      const colour = window.__a11yColour!;
      const indicatorBase = state.indicatorBase.get(element);
      const focusedText = !skipContrast && state.textBase.get(element) ? colour.textContrast(element) : undefined;
      return {
        index: stopIndex,
        key,
        selector: selectorFor(element),
        name: name.replace(/\s+/g, ' ').trim().slice(0, 160),
        tag: element.tagName.toLowerCase(),
        isStartSentinel: element.hasAttribute('data-a11y-keyboard-start'),
        isBody,
        lastStopConnected,
        // An element with no recorded base appearance appeared during traversal; it is not judged.
        focusChanged: isIframe || base === undefined || base !== appearance(element),
        obscured,
        html: element.outerHTML.slice(0, 500),
        ...(focusedText && focusedText.ratio < focusedText.required ? { focusTextContrast: focusedText } : {}),
        ...(indicatorBase && !isIframe ? { indicatorContrast: colour.indicatorContrast(element, indicatorBase) } : {}),
      };
    },
    { stopIndex: index, skipContrast: focusOnly }
  );
}

async function findUnreachableElements(page: Page, seenKeys: Set<string>): Promise<KeyboardFinding[]> {
  return page.evaluate((seen) => {
    const state = window.__a11yKeyboard!;
    // Content of a closed <details> keeps layout boxes in Chromium (it is hidden with content-visibility), so
    // getClientRects() alone counts it as visible although it is neither shown nor in the tab order.
    const inClosedDetails = (element: Element): boolean => {
      for (let details = element.closest('details:not([open])'); details; ) {
        const summary = details.querySelector(':scope > summary');
        if (!summary?.contains(element)) return true;
        details = details.parentElement?.closest('details:not([open])') ?? null;
      }
      return false;
    };
    const visible = (element: Element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      if (element.hidden || element.closest('[aria-hidden="true"], [inert]')) return false;
      if (inClosedDetails(element)) return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const tabbable = (element: HTMLElement): boolean => {
      if (element.tabIndex < 0) return false;
      if ('disabled' in element && (element as HTMLButtonElement).disabled) return false;
      if (element.closest('fieldset[disabled]')) return false;
      if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
      if (element.hasAttribute('data-a11y-keyboard-start')) return false;
      return true;
    };
    const selectorFor = (element: Element): string => {
      if (element.id) return `#${CSS.escape(element.id)}`;
      const testId = element.getAttribute('data-testid') ?? element.getAttribute('data-test-id');
      if (testId) return `[data-testid="${testId}"]`;
      const name = element.getAttribute('name');
      if (name) return `${element.tagName.toLowerCase()}[name="${name}"]`;
      const href = element.getAttribute('href');
      if (href) return `${element.tagName.toLowerCase()}[href="${href}"]`;
      const classes = Array.from(element.classList).slice(0, 2);
      return `${element.tagName.toLowerCase()}${classes.map((value) => `.${CSS.escape(value)}`).join('')}`;
    };
    const reachedRadioGroups = new Set<string>();
    const candidates = Array.from(
      document.querySelectorAll(
        'a[href], area[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]'
      )
    )
      .filter(visible)
      .filter(tabbable);
    for (const element of candidates) {
      if (element instanceof HTMLInputElement && element.type === 'radio' && seen.includes(state.keys.get(element) ?? '')) {
        reachedRadioGroups.add(`${element.form?.id ?? ''}|${element.name}`);
      }
    }
    return candidates
      .filter((element) => !seen.includes(state.keys.get(element) ?? ''))
      .filter(
        (element) =>
          !(
            element instanceof HTMLInputElement &&
            element.type === 'radio' &&
            reachedRadioGroups.has(`${element.form?.id ?? ''}|${element.name}`)
          )
      )
      .slice(0, 25)
      .map((element) => ({
        rule: 'keyboard-unreachable' as const,
        message: 'This visible control is in the tab order but Tab never reached it.',
        selector: selectorFor(element),
        html: element.outerHTML.slice(0, 500),
      }));
  }, Array.from(seenKeys));
}

export const SKIP_LINK_SELECTOR = 'a.govuk-skip-link, a[href$="#content"], a[href$="#main-content"]';

/**
 * Activates the skip link with Enter. It works when focus lands in main, or when focus stays on the link but
 * the next Tab press continues inside main: browsers move the sequential focus starting point to a fragment
 * target that is not itself focusable.
 */
async function checkSkipLink(page: Page): Promise<KeyboardFinding[]> {
  const skipLink = page.locator(SKIP_LINK_SELECTOR).first();
  if ((await skipLink.count()) === 0) {
    // A missing skip link is reported by the screen-reader-like engine.
    return [];
  }
  const startUrl = new URL(page.url());
  const leftPage = (url: URL) =>
    url.origin !== startUrl.origin || url.pathname !== startUrl.pathname || url.search !== startUrl.search;
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  const focusableCount = await page
    .locator(
      'a[href]:visible, area[href]:visible, button:visible, input:not([type="hidden"]):visible, select:visible, textarea:visible, summary:visible, [tabindex]:not([tabindex="-1"]):visible, [contenteditable="true"]:visible'
    )
    .count();
  let reachedByTab = false;
  for (let index = 0; index <= focusableCount; index += 1) {
    await page.keyboard.press('Tab');
    reachedByTab = await skipLink.evaluate((element) => document.activeElement === element);
    if (reachedByTab) break;
  }
  if (!reachedByTab) {
    return [
      {
        rule: 'skip-link-not-working',
        message: 'Sequential Tab navigation could not reach the skip link.',
        html: await skipLink.evaluate((element) => element.outerHTML.slice(0, 300)),
      },
    ];
  }
  await page.keyboard.press('Enter');
  const afterEnter = await readSkipLinkFocus(page).catch(async (error: unknown) => {
    if (!(error instanceof Error) || !error.message.includes('Execution context was destroyed')) throw error;
    await page.waitForURL(leftPage, { waitUntil: 'commit', timeout: 2_000 }).catch(() => {
      throw error;
    });
    return null;
  });
  if (!afterEnter || leftPage(new URL(page.url()))) {
    await page.goto(startUrl.href);
    await page.waitForURL((url) => !leftPage(url));
    await page.locator('main, [role="main"]').first().waitFor({ state: 'visible' });
    return [{ rule: 'skip-link-not-working', message: 'Activating the skip link navigated to a different page.' }];
  }
  if (afterEnter.focusInMain) {
    return [];
  }
  await page.keyboard.press('Tab');
  const afterTab = await readSkipLinkFocus(page);
  if (afterTab.focusInMain) {
    return [];
  }
  return [
    {
      rule: 'skip-link-not-working',
      message: 'After activating the skip link with Enter, neither focus nor the next Tab stop was in the main content.',
      html: afterTab.activeHtml,
    },
  ];
}

async function readSkipLinkFocus(page: Page): Promise<{ focusInMain: boolean; activeHtml: string }> {
  return page.evaluate((selector) => {
    const active = document.activeElement;
    const main = document.querySelector('main, [role="main"]');
    let target: Element | null = null;
    try {
      const href = document.querySelector(selector)?.getAttribute('href') ?? '';
      const hash = new URL(href, window.location.href).hash.slice(1);
      target = hash ? document.getElementById(decodeURIComponent(hash)) : null;
    } catch {
      target = null;
    }
    const within = (container: Element | null) =>
      Boolean(container && active && (container === active || container.contains(active)));
    return {
      focusInMain: within(main) || within(target),
      activeHtml: active instanceof HTMLElement ? active.outerHTML.slice(0, 300) : String(active?.nodeName ?? ''),
    };
  }, SKIP_LINK_SELECTOR);
}

async function finishTraversal(page: Page, start: { x: number; y: number; hash: string }): Promise<void> {
  // The page may have navigated if the skip link misbehaved; there is then nothing left to restore.
  await page
    .evaluate((position) => {
      document.querySelector('[data-a11y-keyboard-start]')?.remove();
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      delete window.__a11yKeyboard;
      delete window.__a11yColour;
      delete (window as unknown as { __a11yAppearance?: unknown }).__a11yAppearance;
      if (window.location.hash !== position.hash) {
        // Drop the fragment the skip link added without notifying the router, so later checks see the same state.
        const url = new URL(window.location.href);
        url.hash = position.hash;
        try {
          history.replaceState(history.state, '', url.href);
        } catch {
          // Some documents (for example opaque origins) refuse URL rewrites; scroll is still restored below.
        }
      }
      window.scrollTo(position.x, position.y);
    }, start)
    .catch(() => undefined);
}
