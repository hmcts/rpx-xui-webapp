import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { Title } from '@angular/platform-browser';

const SERVICE_SUFFIX = ' - HM Courts & Tribunals Service - GOV.UK';
// Titles are kept in browser history, so headings showing case or personal data must not be used.
// Add data-private-heading to any h1 that shows such data.
const PRIVATE_HEADINGS = '[data-private-heading], ccd-case-header, ccd-label-field, ccd-markdown';
const CASE_REFERENCE = /\d{4}[\s-]?\d{4}/;

/**
 * Keeps the document title in the GOV.UK format: "Error: <h1> - <route title> - <service>".
 * It watches the page because headings and error summaries are rendered by many components and libraries.
 */
@Injectable({ providedIn: 'root' })
export class ErrorTitleService implements OnDestroy {
  private observer: MutationObserver;
  private syncPending = false;
  private routeTitle = '';

  constructor(
    private readonly titleService: Title,
    private readonly zone: NgZone
  ) {}

  public start(): void {
    // The observer must be created outside Angular, so that page changes don't trigger extra change detection.
    this.zone.runOutsideAngular(() => {
      const changes = { childList: true, characterData: true, subtree: true };
      this.observer = new MutationObserver(() => this.syncOnNextFrame());
      this.observer.observe(document.body, { ...changes, attributeFilter: ['class', 'hidden', 'style'] });
      this.observer.observe(document.querySelector('title'), changes);
    });
  }

  public ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  public setRouteTitle(title: string): void {
    this.routeTitle = tidy(`${title}${SERVICE_SUFFIX}`);
    this.titleService.setTitle(this.routeTitle);
  }

  public sync(): void {
    const currentTitle = this.titleService.getTitle();
    let title = currentTitle.replace(/^Error: /, '');
    // Other titles, such as the media viewer's document name, are left alone.
    if (this.routeTitle && title.endsWith(SERVICE_SUFFIX)) {
      title = this.headingPrefix() + this.routeTitle;
    }
    if (visibleElements('.govuk-error-summary').length) {
      title = `Error: ${title}`;
    }
    if (title !== currentTitle) {
      this.titleService.setTitle(title);
    }
  }

  private headingPrefix(): string {
    const [h1, ...otherH1s] = visibleElements('h1');
    // With several h1s there is no single heading that identifies the page.
    if (!h1 || otherH1s.length || h1.closest(PRIVATE_HEADINGS)) {
      return '';
    }
    const heading = tidy(h1.textContent);
    const alreadyInTitle = this.routeTitle.toLowerCase().startsWith(`${heading.toLowerCase()} `);
    return !heading || alreadyInTitle || CASE_REFERENCE.test(heading) ? '' : `${heading} - `;
  }

  private syncOnNextFrame(): void {
    if (this.syncPending) {
      return;
    }
    this.syncPending = true;
    requestAnimationFrame(() => {
      this.syncPending = false;
      this.sync();
    });
  }
}

function visibleElements(selector: string): Element[] {
  return Array.from(document.querySelectorAll(selector)).filter((element) => element.getClientRects().length > 0);
}

/** Matches how browsers tidy document.title, so that the title can be compared with it. */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function initializeErrorTitle(errorTitleService: ErrorTitleService): () => void {
  return () => errorTitleService.start();
}
