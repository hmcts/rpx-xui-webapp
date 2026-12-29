import type { Page } from '@playwright/test';

/**
 * `error` findings fail the WAVE-like engine. `alert` findings are heuristics that need a person to judge
 * context (WAVE reports the same kind of item as an alert), so they are reported for review and do not fail.
 */
export type WaveLikeFindingLevel = 'error' | 'alert';

export type PurposeAndOperationFinding = {
  rule: string;
  level: WaveLikeFindingLevel;
  message: string;
  selector: string;
  html: string;
  codeLocation: { tag: string; id?: string; accessibleName?: string };
};

/**
 * Link purpose, form purpose, dragging and title rules that the base WAVE-like rules do not cover:
 * 2.4.4 / 3.2.5 link purpose and new-window warnings, 3.3.2 / 1.3.1 labels and hints, 1.3.5 input purpose,
 * 2.5.7 dragging alternatives, 2.4.2 title relevance, 3.3.8 paste into credential fields, 2.4.3 focus inside an
 * open modal dialog and 4.1.3 announcement of confirmation banners.
 */
export async function collectPurposeAndOperationFindings(page: Page): Promise<PurposeAndOperationFinding[]> {
  return page.evaluate(() => {
    // Kept inside the browser function so the evaluation takes no arguments.
    const genericLinkText = [
      'click here',
      'here',
      'more',
      'read more',
      'more info',
      'more information',
      'link',
      'this link',
      'learn more',
      'find out more',
      'view',
      'details',
    ];
    const findings: PurposeAndOperationFinding[] = [];
    const visible = (element: Element): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      if (element.hidden || element.closest('[aria-hidden="true"]')) return false;
      if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
      const style = window.getComputedStyle(element);
      return style.visibility !== 'hidden' && style.display !== 'none' && element.getClientRects().length > 0;
    };
    const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const normalise = (value: string): string =>
      value
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const selectorFor = (element: Element): string => {
      if (element.id) return `#${element.id}`;
      const testId = element.getAttribute('data-testid') ?? element.getAttribute('data-test-id');
      if (testId) return `[data-testid="${testId}"]`;
      const name = element.getAttribute('name');
      return name ? `${element.tagName.toLowerCase()}[name="${name}"]` : element.tagName.toLowerCase();
    };
    const referencedText = (element: Element, attribute: string): string =>
      (element.getAttribute(attribute) ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => text(document.getElementById(id)))
        .filter(Boolean)
        .join(' ');
    const labelText = (element: Element): string =>
      element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
        ? Array.from(element.labels ?? [])
            .map(text)
            .filter(Boolean)
            .join(' ')
        : '';
    /** Name from author-provided labelling only: aria-label, aria-labelledby and label elements. */
    const labelledName = (element: Element): string =>
      [element.getAttribute('aria-label')?.trim() ?? '', referencedText(element, 'aria-labelledby'), labelText(element)]
        .filter(Boolean)
        .join(' ')
        .trim();
    const linkName = (link: Element): string =>
      [
        link.getAttribute('aria-label')?.trim() ?? '',
        referencedText(link, 'aria-labelledby'),
        text(link),
        Array.from(link.querySelectorAll('img'))
          .map((image) => image.getAttribute('alt')?.trim() ?? '')
          .join(' '),
        link.getAttribute('title')?.trim() ?? '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
    const add = (rule: string, level: WaveLikeFindingLevel, message: string, element: Element, name?: string) =>
      findings.push({
        rule,
        level,
        message,
        selector: selectorFor(element),
        html: element.outerHTML.slice(0, 500),
        codeLocation: {
          tag: element.tagName.toLowerCase(),
          ...(element.id ? { id: element.id } : {}),
          ...(name ? { accessibleName: name.slice(0, 160) } : {}),
        },
      });
    const describedByIds = (element: Element): string[] =>
      (element.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const formContainer = (element: Element): Element =>
      element.closest('.govuk-form-group, .form-group, fieldset') ?? element.parentElement ?? element;
    const controlsIn = (container: Element): Element[] => [
      ...(container.matches('fieldset') ? [container] : []),
      ...Array.from(container.querySelectorAll('fieldset, input, select, textarea, [contenteditable="true"]')),
    ];
    const isReferenced = (element: Element): boolean =>
      Boolean(element.id) && controlsIn(formContainer(element)).some((control) => describedByIds(control).includes(element.id));

    const formControls = Array.from(document.querySelectorAll('input, select, textarea'))
      .filter(visible)
      .filter(
        (control) =>
          !(control instanceof HTMLInputElement) ||
          !['submit', 'button', 'reset', 'image', 'hidden'].includes(control.type.toLowerCase())
      );

    for (const control of formControls) {
      const placeholder = control.getAttribute('placeholder')?.trim() ?? '';
      if (placeholder && !labelledName(control) && !control.getAttribute('title')?.trim()) {
        add(
          'placeholder-as-label',
          'error',
          'The control is named only by placeholder text, which disappears on input and is not a reliable label.',
          control,
          placeholder
        );
      }
    }

    for (const hint of Array.from(document.querySelectorAll('.govuk-hint, .form-hint')).filter(visible)) {
      if (text(hint) && !isReferenced(hint)) {
        add(
          'hint-not-associated',
          'alert',
          'Review: visible hint text is not referenced by aria-describedby on its control or fieldset, so it may not be announced.',
          hint
        );
      }
    }

    // GOV.UK form groups are checked by the screen-reader-like engine; this covers the legacy CCD markup.
    for (const error of Array.from(document.querySelectorAll('.error-message:not(.govuk-error-message)')).filter(visible)) {
      if (text(error) && !isReferenced(error)) {
        add(
          'error-message-not-associated',
          'error',
          'Visible error text is not referenced by aria-describedby on the invalid control or its fieldset.',
          error
        );
      }
    }

    const purposes: Array<{ token: string; label: RegExp; dateGroup?: boolean }> = [
      { token: 'email', label: /\be-?mail\b/ },
      { token: 'tel', label: /\b(tele)?phone\b|\bmobile\b/ },
      { token: 'postal-code', label: /\bpost ?code\b/ },
      { token: 'given-name', label: /\b(first|given) name\b/ },
      { token: 'family-name', label: /\b(last|family) name\b|\bsurname\b/ },
      { token: 'name', label: /\bfull name\b/ },
      { token: 'bday-day', label: /^day$/, dateGroup: true },
      { token: 'bday-month', label: /^month$/, dateGroup: true },
      { token: 'bday-year', label: /^year$/, dateGroup: true },
    ];
    for (const control of formControls) {
      if (!(control instanceof HTMLInputElement) || !['text', 'email', 'tel', ''].includes(control.type.toLowerCase())) continue;
      const autocomplete = control.getAttribute('autocomplete')?.trim().toLowerCase() ?? '';
      if (autocomplete && autocomplete !== 'on' && autocomplete !== 'off') continue;
      const name = normalise(labelledName(control) || control.getAttribute('title') || '');
      const legend = normalise(text(control.closest('fieldset')?.querySelector('legend') ?? null));
      const purpose = purposes.find((candidate) =>
        candidate.dateGroup ? /\bdate of birth\b/.test(legend) && candidate.label.test(name) : candidate.label.test(name)
      );
      if (purpose) {
        add(
          'input-purpose-missing',
          'alert',
          `Review: this field looks like it collects "${purpose.token}" but has no matching autocomplete value. WCAG 1.3.5 applies when it asks for the signed-in user's own information.`,
          control,
          name
        );
      }
    }

    const links = Array.from(document.querySelectorAll('a[href]')).filter(visible);
    for (const link of links) {
      const name = linkName(link);
      if (genericLinkText.includes(normalise(name)) && !referencedText(link, 'aria-describedby')) {
        add(
          'link-generic-text',
          'alert',
          `Review: link text "${name}" does not describe its destination out of context.`,
          link,
          name
        );
      }
      if (
        link.getAttribute('target')?.toLowerCase() === '_blank' &&
        !/new (tab|window)/i.test(`${name} ${referencedText(link, 'aria-describedby')}`)
      ) {
        add(
          'link-new-window-unannounced',
          'alert',
          'Review: the link opens a new tab or window without saying so in its text.',
          link,
          name
        );
      }
    }

    const destinationsByName = new Map<string, { link: Element; hrefs: Set<string> }>();
    for (const link of links) {
      const name = normalise(linkName(link));
      if (!name) continue;
      let destination = link.getAttribute('href') ?? '';
      try {
        const url = new URL(destination, document.baseURI);
        url.hash = '';
        destination = url.href;
      } catch {
        // Keep the raw href when it cannot be resolved.
      }
      const entry = destinationsByName.get(name) ?? { link, hrefs: new Set<string>() };
      entry.hrefs.add(destination);
      destinationsByName.set(name, entry);
    }
    for (const [name, entry] of destinationsByName) {
      if (entry.hrefs.size > 1) {
        add(
          'link-ambiguous',
          'alert',
          `Review: ${entry.hrefs.size} links share the text "${name}" but go to different destinations.`,
          entry.link,
          name
        );
      }
    }

    const draggables = Array.from(
      document.querySelectorAll('[draggable="true"], .cdk-drag, [cdkdrag], [class*="dropzone"], [class*="drop-zone"]')
    ).filter(visible);
    for (const draggable of draggables) {
      const region = draggable.closest('.govuk-form-group, .form-group, fieldset, section, form') ?? draggable.parentElement;
      const hasAlternative = Boolean(
        region?.querySelector('input[type="file"], button, [role="button"], input[type="button"], input[type="submit"]')
      );
      if (!hasAlternative) {
        add(
          'drag-without-alternative',
          'alert',
          'Review: a drag or drop target has no nearby button or file input that does the same thing with a single pointer or keyboard.',
          draggable
        );
      }
    }

    const h1s = Array.from(document.querySelectorAll('h1')).filter(visible);
    const normaliseTitle = (value: string) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const headingText = normaliseTitle(text(h1s[0] ?? null));
    const titleWithoutError = normaliseTitle(document.title).replace(/^error:\s*/, '');
    // Titles are kept in browser history, so the app deliberately leaves out headings that contain a case reference.
    const hasCaseReference = /(?<!\d)\d{4}(?:[\s-]?\d{4}){3}(?!\d)/.test(headingText);
    if (h1s.length === 1 && headingText && !hasCaseReference && titleWithoutError && !/^untitled$/i.test(titleWithoutError)) {
      const suffix = titleWithoutError.slice(headingText.length);
      if (!titleWithoutError.startsWith(headingText) || (suffix && /^[\p{L}\p{N}]/u.test(suffix))) {
        add(
          'document-title-h1',
          'error',
          'Start the browser title with the page heading, after an optional error prefix (ATCE-16).',
          h1s[0]
        );
      }
    }

    // 3.3.8: password and one-time-code fields must accept pasting from a password manager.
    const credentialFields = Array.from(
      document.querySelectorAll(
        'input[type="password"], input[autocomplete~="one-time-code"], input[autocomplete~="current-password"], input[autocomplete~="new-password"]'
      )
    ).filter(visible);
    for (const field of credentialFields) {
      const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
      // Some fields cancel paste only to insert cleaned text themselves, so this is a review item.
      if (!field.dispatchEvent(paste)) {
        add(
          'paste-blocked',
          'alert',
          'Review: the field cancels the paste event, so a password manager or copied one-time code may not work. Paste into it to confirm.',
          field,
          labelledName(field)
        );
      }
    }

    let active: Element | null = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const modalDialogs = Array.from(
      document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')
    )
      .filter(visible)
      .filter(
        (dialog) =>
          !(dialog instanceof HTMLDialogElement) || dialog.matches(':modal') || dialog.getAttribute('aria-modal') === 'true'
      );
    for (const dialog of modalDialogs) {
      if (!active || !dialog.contains(active)) {
        add(
          'dialog-focus-outside',
          'error',
          'A modal dialog is open but keyboard focus is outside it, so keyboard and screen reader users stay on the page behind.',
          dialog,
          labelledName(dialog)
        );
      }
    }

    // 4.1.3: a confirmation shown after an action must be announced without moving focus, or receive focus.
    const statusMessages = Array.from(
      document.querySelectorAll('.hmcts-banner--success, .govuk-notification-banner--success, [class*="alert--success"]')
    ).filter(visible);
    for (const message of statusMessages) {
      const announced = Boolean(
        message.closest('[role="alert"], [role="status"], [role="log"], [aria-live="polite"], [aria-live="assertive"]') ||
        message.querySelector('[role="alert"], [role="status"], [role="log"], [aria-live="polite"], [aria-live="assertive"]') ||
        (active && message.contains(active))
      );
      if (!announced) {
        add(
          'status-message-not-announced',
          'alert',
          'Review: this confirmation is not in a live region and does not receive focus, so screen reader users may not hear it.',
          message
        );
      }
    }

    return findings;
  });
}
