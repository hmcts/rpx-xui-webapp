import type { Page } from '@playwright/test';

export type ColourHelpers = {
  /**
   * Lowest contrast of the text an element renders against what is behind it, or undefined when it cannot be
   * judged (no rendered text, a background image, or partial opacity on the way up).
   */
  textContrast: (element: Element) => { ratio: number; required: number } | undefined;
  /** Best 1.4.11 contrast of what changed between two appearances, or undefined when nothing judgeable changed. */
  indicatorContrast: (element: Element, base: IndicatorSnapshot) => number | undefined;
  snapshot: (element: Element) => IndicatorSnapshot;
  /** The background colour actually painted at the element (composited over its ancestors), as a comparable key. */
  paintedBackground: (element: Element) => string;
  /** False for a colour that paints nothing (alpha 0); an unreadable colour counts as painting. */
  paints: (colour: string) => boolean;
  /** The colours named in a computed value such as a box-shadow list. */
  coloursIn: (value: string) => string[];
  /**
   * Resolves when the element's (and its descendants') finite running transitions and animations finish. Waits at
   * most 1s per element and 3s in total for one installation (one traversal or scan), so many animated controls
   * cannot time a test out; infinite animations (spinners) are not waited for.
   */
  settle: (element: Element) => Promise<void>;
  /** True once the total settle budget was spent, so later elements were judged without waiting. */
  settleBudgetSpent: () => boolean;
  /** What settling did since installation: waits actually awaited and infinite animations left unwaited. */
  settleStats: () => SettleStats;
};

export type SettleStats = { waits: number; infiniteAnimationsIgnored: number };

type Rgba = [number, number, number, number];

export type IndicatorSnapshot = Array<{
  node: 'element' | 'label';
  pseudo: '' | '::before' | '::after';
  outline: string;
  outlineColour: string;
  boxShadow: string;
  border: string;
  borderColour: string;
  background: string;
  colour: string;
  decorationLine: string;
  decorationThickness: string;
}>;

declare global {
  interface Window {
    __a11yColour?: ColourHelpers;
  }
}

/**
 * Installs colour helpers on the page. Text contrast follows WCAG 1.4.3 (4.5:1, or 3:1 for large text);
 * indicator contrast follows 1.4.11 (3:1). Backgrounds are composited up the ancestor chain; a background
 * image or partial opacity on that chain makes the result unknown rather than guessed.
 */
export async function installColourHelpers(page: Page): Promise<void> {
  await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const cache = new Map<string, Rgba | undefined>();
    /** Any CSS colour (rgb, hex, oklch, lab, color(), color-mix) via the canvas, which converts to sRGB. */
    const parse = (value: string): Rgba | undefined => {
      const key = value.trim();
      if (cache.has(key)) return cache.get(key);
      let result: Rgba | undefined;
      const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(key);
      if (match) {
        const alphaText = match[4];
        const alpha =
          alphaText === undefined ? 1 : alphaText.endsWith('%') ? Number.parseFloat(alphaText) / 100 : Number(alphaText);
        result = [Number(match[1]), Number(match[2]), Number(match[3]), alpha];
      } else if (context && key && key !== 'currentcolor') {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = '#010203';
        context.fillStyle = key;
        // An unsupported value leaves the sentinel in place; that is "unknown", not black.
        if (context.fillStyle !== '#010203' || key === '#010203') {
          context.fillRect(0, 0, 1, 1);
          const [red, green, blue, alpha] = Array.from(context.getImageData(0, 0, 1, 1).data);
          result = [red, green, blue, alpha / 255];
        }
      }
      cache.set(key, result);
      return result;
    };
    const coloursIn = (value: string): string[] =>
      value.match(/(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|color-mix)\((?:[^()]|\([^()]*\))*\)|#[\da-f]{3,8}\b/gi) ?? [];
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const alpha = top[3] + bottom[3] * (1 - top[3]);
      if (alpha === 0) return [0, 0, 0, 0];
      const mix = (index: number) => (top[index] * top[3] + bottom[index] * bottom[3] * (1 - top[3])) / alpha;
      return [mix(0), mix(1), mix(2), alpha];
    };
    const luminance = ([red, green, blue]: Rgba): number => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
    };
    const ratio = (first: Rgba, second: Rgba): number => {
      const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    };
    const canvas: Rgba = [255, 255, 255, 1];
    /** The colour painted behind (and including) `start`, or undefined when an image is involved. */
    const backgroundOf = (start: Element | null): Rgba | undefined => {
      const layers: Rgba[] = [];
      for (let node = start; node; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (style.backgroundImage !== 'none') return undefined;
        const colour = parse(style.backgroundColor);
        if (colour && colour[3] > 0) {
          layers.push(colour);
          if (colour[3] >= 1) break;
        }
      }
      return layers.reduceRight<Rgba>((below, layer) => over(layer, below), canvas);
    };
    const translucent = (element: Element): boolean => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (Number.parseFloat(window.getComputedStyle(node).opacity) < 1) return true;
      }
      return false;
    };
    const labelFor = (element: Element): Element | null =>
      element instanceof HTMLInputElement && element.labels?.length
        ? element.labels[0]
        : element.nextElementSibling instanceof HTMLLabelElement
          ? element.nextElementSibling
          : null;
    const NON_TEXT_INPUTS = ['checkbox', 'radio', 'hidden', 'file', 'range', 'color', 'image'];

    const contrastOf = (holder: Element): { ratio: number; required: number } | undefined => {
      const style = window.getComputedStyle(holder);
      if (style.visibility === 'hidden') return undefined;
      const background = backgroundOf(holder);
      const colour = parse(style.color);
      if (!background || !colour) return undefined;
      const size = Number.parseFloat(style.fontSize);
      const bold = Number.parseInt(style.fontWeight, 10) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      return { ratio: ratio(over(colour, background), background), required: large ? 3 : 4.5 };
    };

    const textContrast: ColourHelpers['textContrast'] = (element) => {
      if (translucent(element)) return undefined;
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
        if (element instanceof HTMLInputElement && NON_TEXT_INPUTS.includes(element.type.toLowerCase())) return undefined;
        return element.value.trim() ? contrastOf(element) : undefined;
      }
      // Judge every element that directly holds rendered text, so a styled span inside a link counts.
      const holders = new Set<Element>();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node && holders.size < 20; node = walker.nextNode()) {
        if (node.textContent?.trim() && node.parentElement) holders.add(node.parentElement);
      }
      let worst: { ratio: number; required: number } | undefined;
      for (const holder of holders) {
        const result = contrastOf(holder);
        if (result && (!worst || result.ratio / result.required < worst.ratio / worst.required)) worst = result;
      }
      return worst;
    };

    const snapshot: ColourHelpers['snapshot'] = (element) => {
      const label = labelFor(element);
      const parts: IndicatorSnapshot = [];
      for (const [node, target] of [
        ['element', element],
        ['label', label],
      ] as const) {
        if (!target) continue;
        for (const pseudo of ['', '::before', '::after'] as const) {
          const style = window.getComputedStyle(target, pseudo || undefined);
          const sides = ['top', 'right', 'bottom', 'left'] as const;
          parts.push({
            node,
            pseudo,
            outline: style.outlineStyle === 'none' ? 'none' : `${style.outlineStyle} ${style.outlineWidth}`,
            outlineColour: style.outlineColor,
            boxShadow: style.boxShadow,
            border: sides
              .map((side) =>
                style.getPropertyValue(`border-${side}-style`) === 'none' ? '0' : style.getPropertyValue(`border-${side}-width`)
              )
              .join(' '),
            borderColour: sides.map((side) => style.getPropertyValue(`border-${side}-color`)).join(' '),
            background: style.backgroundColor,
            colour: style.color,
            decorationLine: style.textDecorationLine,
            decorationThickness: style.textDecorationThickness,
          });
        }
      }
      return parts;
    };

    const decorationAdded = (before: IndicatorSnapshot[number], now: IndicatorSnapshot[number]): boolean => {
      const lines = (line: string) => line.split(' ').filter((value) => value !== 'none');
      const wasLines = lines(before.decorationLine);
      const nowLines = lines(now.decorationLine);
      if (nowLines.some((line) => !wasLines.includes(line))) return true;
      const was = Number.parseFloat(before.decorationThickness);
      const thickness = Number.parseFloat(now.decorationThickness);
      return nowLines.length > 0 && Number.isFinite(was) && Number.isFinite(thickness) && thickness > was;
    };

    const indicatorContrast: ColourHelpers['indicatorContrast'] = (element, base) => {
      const label = labelFor(element);
      const current = snapshot(element);
      const ratios: number[] = [];
      for (const part of current) {
        const before = base.find((candidate) => candidate.node === part.node && candidate.pseudo === part.pseudo);
        if (!before) continue;
        const host = part.node === 'label' ? label : element;
        // Outlines and shadows paint outside the box, over the parent (or the host, for a pseudo-element).
        // Borders paint over the box's own background.
        const outside = backgroundOf(part.pseudo ? host : (host?.parentElement ?? null));
        const inside = backgroundOf(host);
        const against = (value: string, behind: Rgba | undefined) => {
          const colour = parse(value);
          return colour && behind && colour[3] > 0 ? ratio(over(colour, behind), behind) : undefined;
        };
        const add = (value: number | undefined) => {
          if (value !== undefined) ratios.push(value);
        };
        if (part.outline !== 'none' && (part.outline !== before.outline || part.outlineColour !== before.outlineColour)) {
          add(against(part.outlineColour, outside));
        }
        if (part.boxShadow !== 'none' && part.boxShadow !== before.boxShadow) {
          coloursIn(part.boxShadow).forEach((colour) => add(against(colour, outside)));
        }
        if (
          (part.border !== before.border || part.borderColour !== before.borderColour) &&
          part.border.split(' ').some((width) => Number.parseFloat(width) > 0)
        ) {
          coloursIn(part.borderColour).forEach((colour) => add(against(colour, inside)));
        }
        if (part.background !== before.background && outside) {
          const now = parse(part.background);
          const was = parse(before.background);
          if (now && was) add(ratio(over(now, outside), over(was, outside)));
        }
        if (part.colour !== before.colour && inside) {
          const now = parse(part.colour);
          const was = parse(before.colour);
          if (now && was) add(ratio(over(now, inside), over(was, inside)));
        }
        // A new underline or thicker one is drawn in the text colour, which the text contrast rule already covers.
        // Removing one (GOV.UK link focus does) adds nothing that could indicate focus.
        if (decorationAdded(before, part)) ratios.push(Number.POSITIVE_INFINITY);
      }
      return ratios.length > 0 ? Math.max(...ratios) : undefined;
    };

    const paintedBackground: ColourHelpers['paintedBackground'] = (element) => {
      const painted = backgroundOf(element);
      return painted ? painted.map((channel) => Math.round(channel * 100) / 100).join(',') : 'unknown';
    };

    const paints: ColourHelpers['paints'] = (value) => {
      const colour = parse(value);
      return !colour || colour[3] > 0;
    };

    const elementLimitMs = 1_000;
    const budgetMs = 3 * 1_000;
    let budgetLeft = budgetMs;
    const stats: SettleStats = { waits: 0, infiniteAnimationsIgnored: 0 };
    const settle: ColourHelpers['settle'] = async (element) => {
      const playing = element.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running');
      const finite = playing.filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity));
      stats.infiniteAnimationsIgnored += playing.length - finite.length;
      const running = finite.map((animation) => animation.finished.catch(() => undefined));
      if (running.length === 0 || budgetLeft <= 0) return;
      stats.waits += 1;
      const started = performance.now();
      await Promise.race([
        Promise.all(running),
        new Promise((resolve) => setTimeout(resolve, Math.min(elementLimitMs, budgetLeft))),
      ]);
      budgetLeft -= performance.now() - started;
    };
    const settleBudgetSpent = () => budgetLeft <= 0;
    const settleStats = () => ({ ...stats });

    window.__a11yColour = {
      textContrast,
      indicatorContrast,
      snapshot,
      paintedBackground,
      paints,
      coloursIn,
      settle,
      settleBudgetSpent,
      settleStats,
    };
  });
}
