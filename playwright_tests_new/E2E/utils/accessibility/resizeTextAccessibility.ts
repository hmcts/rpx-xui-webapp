import type { ElementHandle, Page } from '@playwright/test';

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

/** A control that one menu or disclosure toggle reveals is usable, but whether that is obvious needs a person. */
export const RESIZE_TEXT_REVIEW_RULES: ReadonlySet<string> = new Set(['resize-text-control-behind-toggle']);

export type ResizeTextEvidence = {
  label: string;
  textElements: number;
  controls: number;
  togglesTried: number;
  toggleRestoreFailed: boolean;
};

const MAX_TEXT_ELEMENTS = 300;
const MAX_CONTROLS = 100;
const MAX_TOGGLES = 3;
const MAX_FINDINGS_PER_RULE = 10;
const TOGGLE_CLICK_TIMEOUT_MS = 2_000;
/** Sub-pixel rounding differs between layouts; a real breakpoint change is far larger. */
const FONT_SIZE_TOLERANCE_PX = 0.5;
const STATE_KEY = '__a11yResizeTextBaseline';

type BrowserState = {
  text: Array<{ element: Element; fontSize: number }>;
  controls: Array<{ element: Element; key: string }>;
  missing: number[];
  revealedBy: Map<number, string>;
  toggles: Element[];
  controlSelector: string;
  usable: (element: Element) => boolean;
  controlKey: (element: Element) => string;
  selectorFor: (element: Element) => string;
};

/** Records the text sizes and the usable controls of the current (default) layout. */
export async function captureResizeTextBaseline(page: Page): Promise<void> {
  await page.evaluate(
    ({ key, maxText, maxControls }) => {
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
      const state: BrowserState = {
        text,
        controls,
        missing: [],
        revealedBy: new Map(),
        toggles: [],
        controlSelector,
        usable,
        controlKey,
        selectorFor,
      };
      (window as unknown as Record<string, BrowserState>)[key] = state;
    },
    { key: STATE_KEY, maxText: MAX_TEXT_ELEMENTS, maxControls: MAX_CONTROLS }
  );
}

/**
 * Compares the current (enlarged) layout with the baseline. A control that is no longer usable is opened up with
 * at most `MAX_TOGGLES` collapsed menu or disclosure toggles, each clicked once and closed again.
 */
export async function compareResizeTextWithBaseline(
  page: Page,
  label: string,
  settleLayout: () => Promise<void>
): Promise<{ findings: ResizeTextFinding[]; evidence: ResizeTextEvidence }> {
  const comparison = await page.evaluate(
    ({ key, tolerance, maxToggles }) => {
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
      const availableKeys = new Set(
        Array.from(document.body.querySelectorAll(state.controlSelector))
          .filter((element) => state.usable(element))
          .map((element) => state.controlKey(element))
      );
      const isAvailable = (index: number): boolean =>
        state.usable(state.controls[index].element) || availableKeys.has(state.controls[index].key);
      state.missing = state.controls.map((_, index) => index).filter((index) => !isAvailable(index));
      state.toggles =
        state.missing.length > 0
          ? Array.from(
              document.body.querySelectorAll(
                'button[aria-expanded="false"], [role="button"][aria-expanded="false"], details:not([open]) > summary'
              )
            )
              .filter((element) => state.usable(element))
              .slice(0, maxToggles)
          : [];
      return { shrunk, textElements: state.text.length, controls: state.controls.length, toggles: state.toggles.length };
    },
    { key: STATE_KEY, tolerance: FONT_SIZE_TOLERANCE_PX, maxToggles: MAX_TOGGLES }
  );

  let toggleRestoreFailed = false;
  if (comparison.toggles > 0) {
    const toggleList = await page.evaluateHandle(
      (key) => (window as unknown as Record<string, BrowserState>)[key].toggles,
      STATE_KEY
    );
    const toggles = Array.from((await toggleList.getProperties()).values())
      .map((handle) => handle.asElement())
      .filter((handle): handle is ElementHandle<Element> => Boolean(handle));
    for (const toggle of toggles) {
      toggleRestoreFailed = (await tryToggle(toggle, settleLayout)) || toggleRestoreFailed;
    }
    await toggleList.dispose();
  }

  const missing = await page.evaluate((key) => {
    const state = (window as unknown as Record<string, BrowserState>)[key];
    return state.missing.map((index) => {
      const { element } = state.controls[index];
      return {
        selector: state.selectorFor(element),
        html: element.outerHTML.slice(0, 400),
        revealedBy: state.revealedBy.get(index),
      };
    });
  }, STATE_KEY);

  const findings: ResizeTextFinding[] = [
    ...comparison.shrunk.slice(0, MAX_FINDINGS_PER_RULE).map(({ selector, html, before, after }): ResizeTextFinding => ({
      rule: 'resize-text-shrunk',
      message: `At ${label} this text is ${after}px, smaller than ${before}px in the default layout, so it does not reach 200% with browser zoom.`,
      selector,
      html,
    })),
    ...missing
      .filter((control) => !control.revealedBy)
      .slice(0, MAX_FINDINGS_PER_RULE)
      .map(({ selector, html }): ResizeTextFinding => ({
        rule: 'resize-text-control-missing',
        message: `At ${label} this control is no longer shown or enabled, and no single menu or disclosure toggle reveals it.`,
        selector,
        html,
      })),
    ...missing
      .filter((control) => control.revealedBy)
      .slice(0, MAX_FINDINGS_PER_RULE)
      .map(({ selector, html, revealedBy }): ResizeTextFinding => ({
        rule: 'resize-text-control-behind-toggle',
        message: `Review: at ${label} this control is only shown after opening "${revealedBy}". Check the toggle is easy to find and works with a keyboard.`,
        selector,
        html,
      })),
  ];
  return {
    findings,
    evidence: {
      label,
      textElements: comparison.textElements,
      controls: comparison.controls,
      togglesTried: comparison.toggles,
      toggleRestoreFailed,
    },
  };
}

export async function clearResizeTextBaseline(page: Page): Promise<void> {
  await page.evaluate((key) => {
    delete (window as unknown as Record<string, unknown>)[key];
  }, STATE_KEY);
}

/** Opens one toggle, records which missing controls it reveals, and closes it again. Returns true if closing failed. */
async function tryToggle(toggle: ElementHandle<Element>, settleLayout: () => Promise<void>): Promise<boolean> {
  try {
    await toggle.click({ timeout: TOGGLE_CLICK_TIMEOUT_MS });
  } catch {
    // A toggle that cannot be clicked reveals nothing; the controls stay missing.
    return false;
  }
  await settleLayout();
  await toggle.evaluate((element, key) => {
    const state = (window as unknown as Record<string, BrowserState>)[key];
    const name = element.getAttribute('aria-label') || element.textContent?.replace(/\s+/g, ' ').trim() || element.tagName;
    const availableKeys = new Set(
      Array.from(document.body.querySelectorAll(state.controlSelector))
        .filter((candidate) => state.usable(candidate))
        .map((candidate) => state.controlKey(candidate))
    );
    for (const index of state.missing) {
      const control = state.controls[index];
      if (!state.revealedBy.has(index) && (state.usable(control.element) || availableKeys.has(control.key))) {
        state.revealedBy.set(index, name.slice(0, 80));
      }
    }
  }, STATE_KEY);
  const isOpen = () =>
    toggle.evaluate(
      (element) => element.getAttribute('aria-expanded') === 'true' || Boolean(element.parentElement?.matches('details[open]'))
    );
  if (!(await isOpen())) return false;
  try {
    await toggle.click({ timeout: TOGGLE_CLICK_TIMEOUT_MS });
    await settleLayout();
    return await isOpen();
  } catch {
    return true;
  }
}
