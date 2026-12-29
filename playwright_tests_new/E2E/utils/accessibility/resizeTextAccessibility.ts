import type { Page } from '@playwright/test';

/**
 * 1.4.4 resize text. Browser zoom to 200% on a 1280px screen lays the page out in a 640 CSS px viewport and draws
 * each CSS px twice as large, so text keeps 200% only if its computed CSS font size does not drop at 640px, and
 * every control stays usable only if the narrow layout still shows it. Comparing the default layout with the
 * 640px layout therefore checks what zoom does, without a device-scale emulation the tests cannot apply mid-page.
 */
export type ResizeTextFinding = {
  rule: 'resize-text-shrunk' | 'resize-text-control-missing' | 'resize-text-control-behind-toggle';
  message: string;
  selector?: string;
  html?: string;
};

/**
 * Counted for review rather than as issues. A control that may sit behind a collapsed menu needs a person to open
 * it. Smaller text at 640px is usually a designed responsive type scale (GOV.UK Frontend drops body text from 19px
 * to 16px below 641px), so a person judges whether the zoomed size stays readable.
 */
export const RESIZE_TEXT_REVIEW_RULES: ReadonlySet<string> = new Set(['resize-text-shrunk', 'resize-text-control-behind-toggle']);

export type ResizeTextEvidence = {
  label: string;
  textElements: number;
  controls: number;
  /** Collapsed menu or disclosure toggles the narrow layout shows; never opened by the check. */
  collapsedDisclosures: number;
  /** Of those, the ones the default layout did not show (a menu that appears only when the layout narrows). */
  narrowOnlyDisclosures: number;
};

const MAX_TEXT_ELEMENTS = 300;
const MAX_CONTROLS = 100;
const MAX_NAMED_DISCLOSURES = 3;
const MAX_FINDINGS_PER_RULE = 10;
/** Sub-pixel rounding differs between layouts; a real breakpoint change is far larger. */
const FONT_SIZE_TOLERANCE_PX = 0.5;
const STATE_KEY = '__a11yResizeTextBaseline';
const DISCLOSURE_SELECTOR =
  'button[aria-expanded="false"], [role="button"][aria-expanded="false"], details:not([open]) > summary';

type BrowserState = {
  text: Array<{ element: Element; fontSize: number }>;
  controls: Array<{ element: Element; key: string }>;
  /** Disclosures the default layout already showed; one of these cannot be the menu that replaced a control. */
  disclosures: Element[];
  controlSelector: string;
  usable: (element: Element) => boolean;
  controlKey: (element: Element) => string;
  selectorFor: (element: Element) => string;
};

/** Records the text sizes and the usable controls of the current (default) layout. */
export async function captureResizeTextBaseline(page: Page): Promise<void> {
  await page.evaluate(
    ({ key, maxText, maxControls, disclosureSelector }) => {
      const usable = (element: Element): boolean => {
        if (!(element instanceof HTMLElement) || !element.isConnected) return false;
        if (element.closest('[aria-hidden="true"], [inert]')) return false;
        if ((element as HTMLButtonElement).disabled) return false;
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0;
      };
      const controlKey = (element: Element): string =>
        [
          element.tagName,
          element.getAttribute('href') ?? '',
          element.getAttribute('aria-label') ?? '',
          element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        ].join('|');
      const selectorFor = (element: Element): string => {
        if (element.id) return `#${CSS.escape(element.id)}`;
        const testId = element.getAttribute('data-testid') ?? element.getAttribute('data-test-id');
        if (testId) return `[data-testid="${testId}"]`;
        const classes = Array.from(element.classList).slice(0, 2);
        return `${element.tagName.toLowerCase()}${classes.map((name) => `.${CSS.escape(name)}`).join('')}`;
      };
      const text = Array.from(document.body.querySelectorAll('*'))
        .filter((element) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(element.tagName))
        .filter((element) =>
          Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
        )
        .filter(usable)
        .slice(0, maxText)
        .map((element) => ({ element, fontSize: parseFloat(window.getComputedStyle(element).fontSize) }));
      const controlSelector =
        'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"])';
      const controls = Array.from(document.body.querySelectorAll(controlSelector))
        .filter(usable)
        .slice(0, maxControls)
        .map((element) => ({ element, key: controlKey(element) }));
      const disclosures = Array.from(document.body.querySelectorAll(disclosureSelector)).filter(usable);
      const state: BrowserState = {
        text,
        controls,
        disclosures,
        controlSelector,
        usable,
        controlKey,
        selectorFor,
      };
      (window as unknown as Record<string, BrowserState>)[key] = state;
    },
    { key: STATE_KEY, maxText: MAX_TEXT_ELEMENTS, maxControls: MAX_CONTROLS, disclosureSelector: DISCLOSURE_SELECTOR }
  );
}

/**
 * Compares the current (enlarged) layout with the baseline. It only reads the page: nothing is clicked or hovered,
 * so later engines see the page as the user left it. A control the narrow layout no longer shows is counted for
 * review only when a collapsed disclosure could plausibly hold it: one that appeared when the layout narrowed (a
 * mobile menu), or one whose `aria-controls` region contains the control. A disclosure the default layout already
 * showed, such as a task row's "Manage" button or a help `<details>`, does not excuse a lost control.
 */
export async function compareResizeTextWithBaseline(
  page: Page,
  label: string
): Promise<{ findings: ResizeTextFinding[]; evidence: ResizeTextEvidence }> {
  const comparison = await page.evaluate(
    ({ key, tolerance, maxDisclosures, disclosureSelector }) => {
      const state = (window as unknown as Record<string, BrowserState>)[key];
      const shrunk = state.text
        .filter(({ element }) => state.usable(element))
        .map(({ element, fontSize }) => ({
          element,
          before: fontSize,
          after: parseFloat(window.getComputedStyle(element).fontSize),
        }))
        .filter(({ before, after }) => after < before - tolerance)
        .map(({ element, before, after }) => ({
          selector: state.selectorFor(element),
          html: element.outerHTML.slice(0, 400),
          before,
          after,
        }));
      const originals = new Set(state.controls.map(({ element }) => element));
      const replacements = new Map<string, number>();
      for (const element of document.body.querySelectorAll(state.controlSelector)) {
        if (originals.has(element) || !state.usable(element)) continue;
        const key = state.controlKey(element);
        replacements.set(key, (replacements.get(key) ?? 0) + 1);
      }
      const nameOf = (element: Element): string =>
        element.getAttribute('aria-label') || element.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80) || element.tagName;
      const disclosures = Array.from(document.body.querySelectorAll(disclosureSelector)).filter((element) =>
        state.usable(element)
      );
      const narrowOnly = disclosures.filter((element) => !state.disclosures.includes(element));
      const controlling = (target: Element): Element[] =>
        disclosures.filter((disclosure) =>
          (disclosure.getAttribute('aria-controls') ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .some((id) => document.getElementById(id)?.contains(target))
        );
      const missing = state.controls
        .filter(({ element, key }) => {
          if (state.usable(element)) return false;
          const remaining = replacements.get(key) ?? 0;
          if (remaining === 0) return true;
          replacements.set(key, remaining - 1);
          return false;
        })
        .map(({ element }) => {
          const holders = [...narrowOnly, ...controlling(element).filter((disclosure) => !narrowOnly.includes(disclosure))];
          return {
            selector: state.selectorFor(element),
            html: element.outerHTML.slice(0, 400),
            holders: holders.slice(0, maxDisclosures).map(nameOf),
          };
        });
      return {
        shrunk,
        missing,
        collapsedDisclosures: disclosures.length,
        narrowOnlyDisclosures: narrowOnly.length,
        textElements: state.text.length,
        controls: state.controls.length,
      };
    },
    {
      key: STATE_KEY,
      tolerance: FONT_SIZE_TOLERANCE_PX,
      maxDisclosures: MAX_NAMED_DISCLOSURES,
      disclosureSelector: DISCLOSURE_SELECTOR,
    }
  );

  const missingFinding = ({ selector, html, holders }: (typeof comparison.missing)[number]): ResizeTextFinding =>
    holders.length > 0
      ? {
          rule: 'resize-text-control-behind-toggle',
          message: `Review: at ${label} this control is not shown, and a collapsed menu or disclosure (${holders.map((name) => `"${name}"`).join(', ')}) may reveal it. Check the control can be reached through a toggle that is easy to find and works with a keyboard.`,
          selector,
          html,
        }
      : {
          rule: 'resize-text-control-missing',
          message: `At ${label} this control is no longer shown or enabled, and no collapsed menu or disclosure that appeared at this width, or that controls its region, could reveal it.`,
          selector,
          html,
        };

  const findings: ResizeTextFinding[] = [
    ...comparison.shrunk.slice(0, MAX_FINDINGS_PER_RULE).map(({ selector, html, before, after }): ResizeTextFinding => ({
      rule: 'resize-text-shrunk',
      message: `Review: at ${label} this text is ${after}px, smaller than ${before}px in the default layout, so it reaches ${Math.round(((2 * after) / before) * 100)}% of default size at 200% zoom rather than 200%. A responsive type scale (such as GOV.UK Frontend's) does this by design; check the text stays readable.`,
      selector,
      html,
    })),
    ...(['resize-text-control-behind-toggle', 'resize-text-control-missing'] as const).flatMap((rule) =>
      comparison.missing
        .map(missingFinding)
        .filter((finding) => finding.rule === rule)
        .slice(0, MAX_FINDINGS_PER_RULE)
    ),
  ];
  return {
    findings,
    evidence: {
      label,
      textElements: comparison.textElements,
      controls: comparison.controls,
      collapsedDisclosures: comparison.collapsedDisclosures,
      narrowOnlyDisclosures: comparison.narrowOnlyDisclosures,
    },
  };
}

export async function clearResizeTextBaseline(page: Page): Promise<void> {
  await page.evaluate((key) => {
    delete (window as unknown as Record<string, unknown>)[key];
  }, STATE_KEY);
}
