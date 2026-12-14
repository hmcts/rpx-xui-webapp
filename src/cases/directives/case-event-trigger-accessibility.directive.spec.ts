import { ElementRef, RendererFactory2 } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CaseEventTriggerAccessibilityDirective } from './case-event-trigger-accessibility.directive';

describe('CaseEventTriggerAccessibilityDirective', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('updates the event action label and preserves the toolkit submit button text', async () => {
    const host = document.createElement('ccd-case-viewer');
    const renderer = TestBed.inject(RendererFactory2).createRenderer(host, null);
    const directive = new CaseEventTriggerAccessibilityDirective(new ElementRef(host), renderer);

    directive.ngAfterViewInit();
    host.innerHTML = `
      <ccd-event-trigger>
        <label for="next-step">Next step</label>
        <select id="next-step"></select>
        <button type="submit">Ignore Warning and Continue</button>
      </ccd-event-trigger>
    `;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(host.querySelector('label[for="next-step"]')?.textContent).toBe('Next action');
    expect(host.querySelector('button[type="submit"]')?.textContent).toBe('Ignore Warning and Continue');

    directive.ngOnDestroy();
  });
});
