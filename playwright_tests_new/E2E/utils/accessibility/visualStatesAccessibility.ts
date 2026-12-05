import type { Page } from '@playwright/test';
import { installColourHelpers } from './colourContrast';
import { collectKeyboardAccessibilityFindings, KEYBOARD_COVERAGE_RULES } from './keyboardAccessibility';

export type VisualStateFinding = {
  rule: 'forced-colors-focus-not-visible' | 'hover-text-low-contrast' | 'forced-colors-traversal-limit' | 'hover-limit';
  message: string;
  selector?: string;
  html?: string;
};

export type VisualStatesEvidence = {
  url: string;
  findings: VisualStateFinding[];
  forcedColoursTabStops: number;
  hoveredElements: number;
};

/** Coverage gaps, not defects; counted for review. */
export const VISUAL_STATE_REVIEW_RULES: ReadonlySet<string> = new Set(['forced-colors-traversal-limit', 'hover-limit']);

const FORCED_COLOURS_MAX_TAB_STOPS = 80;
const MAX_HOVERED_ELEMENTS = 40;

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
  return { url: page.url(), findings, forcedColoursTabStops: forced.tabStops, hoveredElements: hover.hovered };
}

async function collectForcedColoursFocusFindings(page: Page): Promise<{ findings: VisualStateFinding[]; tabStops: number }> {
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
    return { findings, tabStops: evidence.tabStops.length };
  } finally {
    await page.emulateMedia({ forcedColors: null });
  }
}

async function collectHoverContrastFindings(page: Page): Promise<{ findings: VisualStateFinding[]; hovered: number }> {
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
    const controls = Array.from(
      document.querySelectorAll(
        'a[href], button:not([disabled]), [role="button"]:not([aria-disabled="true"]), input[type="submit"]:not([disabled]), input[type="button"]:not([disabled]), summary'
      )
    ).filter(visible);
    let chosen = 0;
    let eligible = 0;
    for (const element of controls) {
      const text = colour.textContrast(element);
      // Default-state failures are axe's; only controls that pass unhovered can regress on hover.
      if (!text || text.ratio < text.required) continue;
      eligible += 1;
      if (chosen < limit) element.setAttribute('data-a11y-hover', String(chosen++));
    }
    return { chosen, eligible };
  }, MAX_HOVERED_ELEMENTS);

  const findings: VisualStateFinding[] = [];
  if (candidates.eligible > candidates.chosen) {
    findings.push({
      rule: 'hover-limit',
      message: `Hovered the first ${candidates.chosen} of ${candidates.eligible} links and buttons; the rest were not checked.`,
    });
  }
  let hovered = 0;
  try {
    for (let index = 0; index < candidates.chosen; index += 1) {
      const point = await page.evaluate((target) => {
        const element = document.querySelector(`[data-a11y-hover="${target}"]`);
        if (!element) return undefined;
        element.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = element.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }, index);
      if (!point) continue;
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
          const text = window.__a11yColour!.textContrast(element);
          return {
            covered: false as const,
            text,
            selector: element.id
              ? `#${CSS.escape(element.id)}`
              : `${element.tagName.toLowerCase()}${Array.from(element.classList)
                  .slice(0, 2)
                  .map((value) => `.${CSS.escape(value)}`)
                  .join('')}`,
            html: element.outerHTML.replace(/ data-a11y-hover="\d+"/, '').slice(0, 500),
          };
        },
        { target: index, x: point.x, y: point.y }
      );
      if (!result || result.covered) continue;
      hovered += 1;
      if (result.text && result.text.ratio < result.text.required) {
        findings.push({
          rule: 'hover-text-low-contrast',
          message: `While hovered, text contrast drops to ${result.text.ratio.toFixed(2)}:1, below ${result.text.required}:1; the unhovered text meets it.`,
          selector: result.selector,
          html: result.html,
        });
      }
    }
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
  return { findings, hovered };
}
