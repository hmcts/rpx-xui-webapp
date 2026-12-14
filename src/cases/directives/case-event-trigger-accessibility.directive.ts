import { AfterViewInit, Directive, ElementRef, OnDestroy, Renderer2 } from '@angular/core';

@Directive({
  standalone: false,
  selector: 'ccd-case-viewer[exuiCaseEventTriggerAccessibility]',
})
export class CaseEventTriggerAccessibilityDirective implements AfterViewInit, OnDestroy {
  private observer: MutationObserver;

  constructor(
    private readonly element: ElementRef<HTMLElement>,
    private readonly renderer: Renderer2
  ) {}

  public ngAfterViewInit(): void {
    this.updateAccessibleNames();
    this.observer = new MutationObserver(() => this.updateAccessibleNames());
    this.observer.observe(this.element.nativeElement, { childList: true, subtree: true, characterData: true });
  }

  public ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  private updateAccessibleNames(): void {
    const eventTriggers = this.element.nativeElement.querySelectorAll('ccd-event-trigger');
    eventTriggers.forEach((eventTrigger) => {
      const label = eventTrigger.querySelector<HTMLLabelElement>('label[for="next-step"]');
      if (label && label.textContent?.trim() !== 'Next action') {
        this.renderer.setProperty(label, 'textContent', 'Next action');
      }
    });
  }
}
