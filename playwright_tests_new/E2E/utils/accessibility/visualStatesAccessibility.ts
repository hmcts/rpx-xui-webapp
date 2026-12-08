import type { Page } from '@playwright/test';
import { installColourHelpers } from './colourContrast';
import { collectKeyboardAccessibilityFindings, KEYBOARD_COVERAGE_RULES } from './keyboardAccessibility';

export type VisualStateFinding = {
  rule:
    | 'forced-colors-focus-not-visible'
    | 'hover-text-low-contrast'
    | 'forced-colors-traversal-limit'
    | 'hover-limit'
    | 'hover-coverage-partial';
  message: string;
  selector?: string;
  html?: string;
};

/** Controls the hover scan could not judge, with a few selectors each so a person can check them by hand. */
export type HoverCoverage = {
  eligible: number;
  hovered: number;
  /** Another element (for example a sticky header) was under the pointer at the control's centre. */
  covered: { count: number; selectors: string[] };
  /** The control was gone or hidden by the time the pointer reached it. */
  removed: { count: number; selectors: string[] };
  /** The control has text, but its unhovered contrast cannot be computed (background image or partial opacity). */
  unmeasurable: { count: number; selectors: string[] };
};

export type VisualStatesEvidence = {
  url: string;
  findings: VisualStateFinding[];
  forcedColoursTabStops: number;
  hoveredElements: number;
  hoverCoverage: HoverCoverage;
  /** A traversal or scan ran out of time to wait for transitions, so later elements were judged without waiting. */
  settleBudgetSpent: boolean;
};

/** Coverage gaps, not defects; counted for review. */
export const VISUAL_STATE_REVIEW_RULES: ReadonlySet<string> = new Set([
  'forced-colors-traversal-limit',
  'hover-limit',
  'hover-coverage-partial',
]);

const FORCED_COLOURS_MAX_TAB_STOPS = 80;
const MAX_HOVERED_ELEMENTS = 40;
const MAX_LISTED_SELECTORS = 5;

/**
 * Checks states a default-state scan never sees: focus visibility with Windows High Contrast (forced colours),
 * where box-shadows and background colours are dropped, and text contrast while the pointer hovers a control.
 * Restores colour emulation and window scroll, and parks the pointer outside the viewport so no element stays hovered.
 * Nested scroll containers that scrolling a control into view moved are not restored.
 */
export async function collectVisualStateFindings(page: Page): Promise<VisualStatesEvidence> {
  const findings: VisualStateFinding[] = [];
  const forced = await collectForcedColoursFocusFindings(page);
  findings.push(...forced.findings);
  const hover = await collectHoverContrastFindings(page);
  findings.push(...hover.findings);
  return {
    url: page.url(),
    findings,
    forcedColoursTabStops: forced.tabStops,
    hoveredElements: hover.coverage.hovered,
    hoverCoverage: hover.coverage,
    settleBudgetSpent: forced.settleBudgetSpent || hover.settleBudgetSpent,
  };
}

async function collectForcedColoursFocusFindings(
  page: Page
): Promise<{ findings: VisualStateFinding[]; tabStops: number; settleBudgetSpent: boolean }> {
  await page.emulateMedia({ forcedColors: 'active' });
  try {
    const evidence = await collectKeyboardAccessibilityFindings(page, {
      maxTabStops: FORCED_COLOURS_MAX_TAB_STOPS,
      focusOnly: true,
    });
    const findings: VisualStateFinding[] = evidence.findings.flatMap((finding): VisualStateFinding[] => {
      if (finding.rule === 'focus-not-visible') {
        return [
          {
            rule: 'forced-colors-focus-not-visible',
            message:
              'With forced colours (Windows High Contrast) the element looks the same focused and unfocused. Focus styles built only from box-shadow or background colour disappear; add a transparent outline, which forced colours make visible.',
            selector: finding.selector,
            html: finding.html,
          },
        ];
      }
      if (KEYBOARD_COVERAGE_RULES.has(finding.rule)) {
        return [
          {
            rule: 'forced-colors-traversal-limit',
            message: `Stopped after ${FORCED_COLOURS_MAX_TAB_STOPS} Tab presses with forced colours; later elements were not checked.`,
          },
        ];
      }
      // Traps and lost focus are reported by the keyboard engine; colours do not change them.
      return [];
    });
    return { findings, tabStops: evidence.tabStops.length, settleBudgetSpent: evidence.settleBudgetSpent };
  } finally {
    await page.emulateMedia({ forcedColors: null });
  }
}

async function collectHoverContrastFindings(
  page: Page
): Promise<{ findings: VisualStateFinding[]; coverage: HoverCoverage; settleBudgetSpent: boolean }> {
  await installColourHelpers(page);
  const start = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  const candidates = await page.evaluate((limit) => {
    const colour = window.__a11yColour!;
    const visible = (element: Element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      if (element.closest('[aria-hidden="true"], [inert]')) return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const selectorFor = (element: Element): string =>
      element.id
        ? `#${CSS.escape(element.id)}`
        : `${element.tagName.toLowerCase()}${Array.from(element.classList)
            .slice(0, 2)
            .map((value) => `.${CSS.escape(value)}`)
            .join('')}`;
    const controls = Array.from(
      document.querySelectorAll(
        'a[href], button:not([disabled]), [role="button"]:not([aria-disabled="true"]), input[type="submit"]:not([disabled]), input[type="button"]:not([disabled]), summary'
      )
    ).filter(visible);
    const selectors: string[] = [];
    const unmeasurable: string[] = [];
    let eligible = 0;
    for (const element of controls) {
      const text = colour.textContrast(element);
      if (!text) {
        // Controls without text have nothing to judge; text whose background cannot be computed is a coverage gap.
        const label = element instanceof HTMLInputElement ? element.value : element.textContent;
        if (label?.trim()) unmeasurable.push(selectorFor(element));
        continue;
      }
      // Default-state failures are axe's; only controls that pass unhovered can regress on hover.
      if (text.ratio < text.required) continue;
      eligible += 1;
      if (selectors.length < limit) {
        element.setAttribute('data-a11y-hover', String(selectors.length));
        selectors.push(selectorFor(element));
      }
    }
    return { selectors, eligible, unmeasurable };
  }, MAX_HOVERED_ELEMENTS);

  const findings: VisualStateFinding[] = [];
  const chosen = candidates.selectors.length;
  if (candidates.eligible > chosen) {
    findings.push({
      rule: 'hover-limit',
      message: `Hovered the first ${chosen} of ${candidates.eligible} links and buttons; the rest were not checked.`,
    });
  }
  const covered: string[] = [];
  const removed: string[] = [];
  const unmeasurableOnHover: string[] = [];
  let hovered = 0;
  let settleBudgetSpent = false;
  try {
    for (let index = 0; index < chosen; index += 1) {
      const point = await page.evaluate((target) => {
        const element = document.querySelector(`[data-a11y-hover="${target}"]`);
        if (!element) return undefined;
        element.scrollIntoView({ block: 'center', inline: 'center' });
        // The first line box: the centre of a link that wraps can fall between its lines, outside the link.
        const rect = element.getClientRects()[0];
        if (!rect || rect.width === 0 || rect.height === 0) return undefined;
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }, index);
      if (!point) {
        removed.push(candidates.selectors[index]);
        continue;
      }
      // A raw pointer move, not a click: it applies :hover to whatever is actually under the pointer.
      await page.mouse.move(point.x, point.y);
      const result = await page.evaluate(
        async ({ target, x, y }) => {
          const element = document.querySelector(`[data-a11y-hover="${target}"]`);
          if (!element) return undefined;
          // :hover applies to the hit element and its ancestors, so the hit must be the control or inside it.
          const hit = document.elementFromPoint(x, y);
          if (!hit || !element.contains(hit)) return { covered: true as const };
          await window.__a11yColour!.settle(element);
          return {
            covered: false as const,
            text: window.__a11yColour!.textContrast(element),
            html: element.outerHTML.replace(/ data-a11y-hover="\d+"/, '').slice(0, 500),
          };
        },
        { target: index, x: point.x, y: point.y }
      );
      if (!result) {
        removed.push(candidates.selectors[index]);
        continue;
      }
      if (result.covered) {
        covered.push(candidates.selectors[index]);
        continue;
      }
      if (!result.text) {
        unmeasurableOnHover.push(candidates.selectors[index]);
        continue;
      }
      hovered += 1;
      if (result.text.ratio < result.text.required) {
        findings.push({
          rule: 'hover-text-low-contrast',
          message: `While hovered, text contrast drops to ${result.text.ratio.toFixed(2)}:1, below ${result.text.required}:1; the unhovered text meets it.`,
          selector: candidates.selectors[index],
          html: result.html,
        });
      }
    }
    settleBudgetSpent = await page.evaluate(() => window.__a11yColour!.settleBudgetSpent());
  } finally {
    // Outside the viewport nothing matches :hover, so later engines see the unhovered page.
    await page.mouse.move(-1, -1);
    await page
      .evaluate((position) => {
        document.querySelectorAll('[data-a11y-hover]').forEach((element) => element.removeAttribute('data-a11y-hover'));
        delete window.__a11yColour;
        window.scrollTo(position.x, position.y);
      }, start)
      .catch(() => undefined);
  }

  const listed = (selectors: string[]) => ({ count: selectors.length, selectors: selectors.slice(0, MAX_LISTED_SELECTORS) });
  const coverage: HoverCoverage = {
    eligible: candidates.eligible,
    hovered,
    covered: listed(covered),
    removed: listed(removed),
    unmeasurable: listed(candidates.unmeasurable),
  };
  const gaps = [
    [listed(unmeasurableOnHover), 'whose contrast could not be measured while hovered'],
    [coverage.covered, 'covered by other content at their centre'],
    [coverage.removed, 'gone or hidden before the pointer reached them'],
    [coverage.unmeasurable, 'with text whose unhovered contrast cannot be computed (background image or partial opacity)'],
  ] as const;
  const described = gaps
    .filter(([gap]) => gap.count > 0)
    .map(
      ([gap, reason]) => `${gap.count} ${reason} (${gap.selectors.join(', ')}${gap.count > gap.selectors.length ? ', ...' : ''})`
    );
  if (described.length > 0) {
    findings.push({
      rule: 'hover-coverage-partial',
      message: `Hover contrast was not checked for some links and buttons; check them by hand: ${described.join('; ')}.`,
    });
  }
  return { findings, coverage, settleBudgetSpent };
}
