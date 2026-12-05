import type { Page } from '@playwright/test';

export type ReflowFinding = {
  rule: 'zoom-200-horizontal-scroll' | 'reflow-320-horizontal-scroll';
  message: string;
  selector?: string;
  html?: string;
};

export type ReflowMeasurement = {
  width: number;
  documentScrollWidth: number;
  offenders: Array<{ selector: string; right: number; width: number; html: string }>;
};

export type ReflowEvidence = {
  url: string;
  originalViewport: { width: number; height: number } | null;
  measurements: ReflowMeasurement[];
  findings: ReflowFinding[];
};

/**
 * 1280px wide at 200% zoom lays out like a 640px viewport (1.4.4); 400% zoom is the 320px reflow case (1.4.10).
 * Both are checked by resizing the viewport, which is how browser zoom changes CSS layout.
 */
export const REFLOW_WIDTHS: Array<{ width: number; rule: ReflowFinding['rule']; label: string }> = [
  { width: 640, rule: 'zoom-200-horizontal-scroll', label: '200% zoom (640 CSS px)' },
  { width: 320, rule: 'reflow-320-horizontal-scroll', label: '320 CSS px reflow' },
];

const REFLOW_HEIGHT = 720;

/**
 * Data tables, preformatted text, media, maps and similar content may need two-dimensional scrolling
 * under 1.4.10. Overflow that comes only from these is not reported.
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

  try {
    for (const { width, rule, label } of REFLOW_WIDTHS) {
      await page.setViewportSize({ width, height: REFLOW_HEIGHT });
      await waitForLayout(page, width);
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
    }
  } finally {
    if (originalViewport) {
      await page.setViewportSize(originalViewport);
      await waitForLayout(page, originalViewport.width);
    }
    await page.evaluate((position) => window.scrollTo(position.x, position.y), startScroll);
  }

  return { url: page.url(), originalViewport, measurements, findings };
}

async function waitForLayout(page: Page, width: number): Promise<void> {
  await page.waitForFunction((expected) => window.innerWidth === expected, width);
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
    const documentScrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
    if (documentScrollWidth <= viewportWidth + 1) {
      return { width: viewportWidth, documentScrollWidth, offenders: [] };
    }
    const visible = (element: Element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const scrollsInside = (element: Element): boolean => {
      for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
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
    const wide = Array.from(document.body.querySelectorAll('*'))
      .filter(visible)
      .filter((element) => !element.closest(exemptSelector))
      .filter((element) => !scrollsInside(element))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.right + window.scrollX > viewportWidth + 1 && rect.width > 0;
      });
    // Report the outermost elements only; their descendants overflow because they do.
    const outermost = wide.filter((element) => !wide.some((other) => other !== element && other.contains(element)));
    return {
      width: viewportWidth,
      documentScrollWidth,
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
