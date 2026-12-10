import { AfterViewInit, Directive, ElementRef, OnDestroy, Renderer2 } from '@angular/core';

@Directive({
  standalone: false,
  selector: '[exuiCollectionAddButtonAccessibility]',
})
export class CollectionAddButtonAccessibilityDirective implements AfterViewInit, OnDestroy {
  private observer?: MutationObserver;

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
    const collections = this.element.nativeElement.querySelectorAll<HTMLElement>('ccd-write-collection-field');
    collections.forEach((collection) => {
      const label = collection.querySelector<HTMLElement>('.panel.collection-indicator > h2.heading-h2');
      const labelText = label?.textContent?.trim();
      if (!labelText) {
        return;
      }

      const buttons = collection.querySelectorAll<HTMLButtonElement>(
        'button.write-collection-add-item__top, button.write-collection-add-item__bottom'
      );
      buttons.forEach((button) => {
        const buttonText = button.textContent?.trim();
        if (!buttonText) {
          this.renderer.removeAttribute(button, 'aria-label');
          return;
        }

        this.renderer.setAttribute(button, 'aria-label', `${buttonText} ${labelText}`);
      });
    });
  }
}
