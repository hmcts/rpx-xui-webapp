import type { Page } from '@playwright/test';
import {
  captureResizeTextBaseline,
  clearResizeTextBaseline,
  compareResizeTextWithBaseline,
  RESIZE_TEXT_REVIEW_RULES,
  type ResizeTextEvidence,
  type ResizeTextFinding,
} from './resizeTextAccessibility';

type OverflowRule = 'viewport-640-horizontal-scroll' | 'reflow-320-horizontal-scroll';

export type ReflowFinding = {
  rule: OverflowRule | ResizeTextFinding['rule'];
  message: string;
  selector?: string;
  html?: string;
};

/** Rules the reflow engine counts for review rather than as issues. */
export const REFLOW_REVIEW_RULES: ReadonlySet<string> = RESIZE_TEXT_REVIEW_RULES;

export type ReflowMeasurement = {
  width: number;
  documentScrollWidth: number;
  offenders: Array<{ selector: string; right: number; width: number; html: string }>;
  /**
   * Set when the page still scrolls sideways with exempt content hidden but no visible element box reaches that far.
   * `selector` names the parent of visible text that overflows (a long filename or URL); without it the cause is not
   * attributed, for example hidden or off-screen content that still widens the page.
   */
  unexplainedOverflow?: { documentScrollWidth: number; selector?: string; html?: string };
};

export type ReflowEvidence = {
  url: string;
  originalViewport: { width: number; height: number } | null;
  measurements: ReflowMeasurement[];
  findings: ReflowFinding[];
  resizeText?: ResizeTextEvidence;
};

/**
 * The 320 CSS px viewport is the 1.4.10 reflow case (400% zoom of 1280px); its overflow probe is partial reflow
 * coverage, because it does not judge content loss or overlap. The 640 CSS px viewport (200% zoom of 1280px)
 * carries the 1.4.4 resize-text comparison; its overflow probe is a plain viewport check, and overflow that 320px
 * also reports is listed once, under 320px.
 */
export const REFLOW_WIDTHS: Array<{ width: number; rule: OverflowRule; label: string; resizeText?: boolean }> = [
  { width: 640, rule: 'viewport-640-horizontal-scroll', label: '640 CSS px viewport (200% zoom)', resizeText: true },
  { width: 320, rule: 'reflow-320-horizontal-scroll', label: '320 CSS px reflow (partial 1.4.10 coverage)' },
];

const REFLOW_HEIGHT = 720;

/**
 * Data tables, preformatted text, media, maps and similar content may need two-dimensional scrolling
 * under 1.4.10. Overflow that comes only from these is not reported: neither the exempt content itself nor an
 * ancestor or neighbour that is only wide because of it.
 */
export const REFLOW_EXEMPT_SELECTOR = [
  'table',
  '[role="table"]',
  '[role="grid"]',
  '[role="treegrid"]',
  'pre',
  'code',
  'video',
  'canvas',
  'iframe',
  'svg',
  'img',
  'math',
  'ccd-media-viewer',
  'mv-media-viewer',
].join(', ');

export async function collectReflowAccessibilityFindings(page: Page): Promise<ReflowEvidence> {
  const originalViewport = page.viewportSize();
  const startScroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
  const measurements: ReflowMeasurement[] = [];
  const findings: ReflowFinding[] = [];
  let resizeText: ResizeTextEvidence | undefined;

  try {
    await captureResizeTextBaseline(page);
    for (const { width, rule, label, resizeText: compareText } of REFLOW_WIDTHS) {
      await page.setViewportSize({ width, height: REFLOW_HEIGHT });
      await waitForLayout(page, width);
      if (compareText) {
        const comparison = await compareResizeTextWithBaseline(page, label);
        findings.push(...comparison.findings);
        resizeText = comparison.evidence;
      }
      const measurement = await measureHorizontalOverflow(page);
      measurements.push(measurement);
      for (const offender of measurement.offenders) {
        findings.push({
          rule,
          message: `At ${label} this element extends to ${Math.round(offender.right)}px, so the page scrolls sideways.`,
          selector: offender.selector,
          html: offender.html,
        });
      }
      if (measurement.unexplainedOverflow) {
        const { documentScrollWidth, selector, html } = measurement.unexplainedOverflow;
        findings.push({
          rule,
          message: selector
            ? `At ${label} the page is ${Math.round(documentScrollWidth)}px wide but no element box reaches that far: this unbroken text overflows its container, so the page scrolls sideways.`
            : `At ${label} the page scrolls sideways (${Math.round(documentScrollWidth)}px wide) but no single visible element explains it; check hidden or off-screen content and long unbroken text.`,
          ...(selector ? { selector, html } : {}),
        });
      }
    }
  } finally {
    await clearResizeTextBaseline(page);
    if (originalViewport) {
      await page.setViewportSize(originalViewport);
      await waitForLayout(page, originalViewport.width);
    }
    await page.evaluate((position) => window.scrollTo(position.x, position.y), startScroll);
  }

  return {
    url: page.url(),
    originalViewport,
    measurements,
    findings: withoutRepeatedOverflow(findings),
    ...(resizeText ? { resizeText } : {}),
  };
}

/** Overflow the 320px probe reports is not reported again for 640px, where it is almost always present too. */
function withoutRepeatedOverflow(findings: ReflowFinding[]): ReflowFinding[] {
  const reflowTargets = new Set(
    findings.filter((finding) => finding.rule === 'reflow-320-horizontal-scroll').map((finding) => finding.selector ?? 'page')
  );
  return findings.filter(
    (finding) => finding.rule !== 'viewport-640-horizontal-scroll' || !reflowTargets.has(finding.selector ?? 'page')
  );
}

async function waitForLayout(page: Page, width: number): Promise<void> {
  await page.waitForFunction((expected) => window.innerWidth === expected, width);
  await settleLayout(page);
}

async function settleLayout(page: Page): Promise<void> {
  // Two animation frames let resize observers and media-query driven re-renders settle.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
}

export async function measureHorizontalOverflow(page: Page): Promise<ReflowMeasurement> {
  return page.evaluate((exemptSelector) => {
    const viewportWidth = document.documentElement.clientWidth;
    const scrollWidth = () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    const documentScrollWidth = scrollWidth();
    if (documentScrollWidth <= viewportWidth + 1) {
      return { width: viewportWidth, documentScrollWidth, offenders: [] };
    }
    const visible = (element: Element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const scrollsInside = (node: Node): boolean => {
      for (let ancestor = node.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
        const overflowX = window.getComputedStyle(ancestor).overflowX;
        if (['auto', 'scroll', 'hidden', 'clip'].includes(overflowX)) {
          // Content clipped or scrolled by a container does not widen the page; the container itself is measured.
          return true;
        }
      }
      return false;
    };
    const selectorFor = (element: Element): string => {
      if (element.id) return `#${CSS.escape(element.id)}`;
      const testId = element.getAttribute('data-testid') ?? element.getAttribute('data-test-id');
      if (testId) return `[data-testid="${testId}"]`;
      const classes = Array.from(element.classList).slice(0, 2);
      return `${element.tagName.toLowerCase()}${classes.map((name) => `.${CSS.escape(name)}`).join('')}`;
    };
    const rightEdge = (element: Element): number => element.getBoundingClientRect().right + window.scrollX;
    const overflowing = (): Element[] =>
      Array.from(document.body.querySelectorAll('*'))
        .filter(visible)
        .filter((element) => !element.closest(exemptSelector))
        .filter((element) => !scrollsInside(element))
        .filter((element) => rightEdge(element) > viewportWidth + 1 && element.getBoundingClientRect().width > 0);
    const overflowingText = (): Text | undefined => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || !node.parentElement || !visible(node.parentElement)) continue;
        if (node.parentElement.closest(exemptSelector) || scrollsInside(node)) continue;
        range.selectNodeContents(node);
        if (range.getBoundingClientRect().right + window.scrollX > viewportWidth + 1) return node as Text;
      }
      return undefined;
    };

    const wideWithExempt = overflowing();
    // Measure again with exempt content hidden. An element that only overflows because it holds or follows a
    // wide table, image or similar (a flex item or inline-block stretched by it) is not reported.
    // A constructed sheet leaves the DOM untouched and is not blocked by a style-src Content Security Policy.
    const hideExempt = new CSSStyleSheet();
    hideExempt.replaceSync(`${exemptSelector} { display: none !important; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hideExempt];
    let wideWithoutExempt: Set<Element>;
    let scrollWidthWithoutExempt: number;
    let furthestElementRight = 0;
    let unexplainedText: Text | undefined;
    try {
      wideWithoutExempt = new Set(overflowing());
      scrollWidthWithoutExempt = scrollWidth();
      furthestElementRight = Math.max(0, ...Array.from(wideWithoutExempt, rightEdge));
      if (scrollWidthWithoutExempt > Math.max(viewportWidth, furthestElementRight) + 1) {
        unexplainedText = overflowingText();
      }
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== hideExempt);
    }

    const wide = wideWithExempt.filter((element) => wideWithoutExempt.has(element));
    // Report the outermost elements only; their descendants overflow because they do.
    const outermost = wide.filter((element) => !wide.some((other) => other !== element && other.contains(element)));
    const unexplainedOverflow =
      scrollWidthWithoutExempt > Math.max(viewportWidth, furthestElementRight) + 1
        ? {
            documentScrollWidth: scrollWidthWithoutExempt,
            ...(unexplainedText?.parentElement
              ? {
                  selector: selectorFor(unexplainedText.parentElement),
                  html: unexplainedText.parentElement.outerHTML.slice(0, 400),
                }
              : {}),
          }
        : undefined;
    return {
      width: viewportWidth,
      documentScrollWidth,
      ...(unexplainedOverflow ? { unexplainedOverflow } : {}),
      offenders: outermost.slice(0, 10).map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          selector: selectorFor(element),
          right: rect.right + window.scrollX,
          width: rect.width,
          html: element.outerHTML.slice(0, 400),
        };
      }),
    };
  }, REFLOW_EXEMPT_SELECTOR);
}
