import { ElementRef, RendererFactory2 } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CollectionAddButtonAccessibilityDirective } from './collection-add-button-accessibility.directive';

describe('CollectionAddButtonAccessibilityDirective', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('uses the rendered add-button text and field label, including translated text and dynamic fields', async () => {
    const host = document.createElement('ccd-case-edit');
    host.innerHTML = `
      <ccd-write-collection-field>
        <div class="panel collection-indicator">
          <h2 class="heading-h2">Scanned Documents</h2>
          <button class="write-collection-add-item__top" type="button">Add new</button>
          <button class="write-collection-add-item__bottom" type="button">Add new</button>
        </div>
      </ccd-write-collection-field>
    `;
    const renderer = TestBed.inject(RendererFactory2).createRenderer(host, null);
    const directive = new CollectionAddButtonAccessibilityDirective(new ElementRef(host), renderer);

    directive.ngAfterViewInit();
    expect(Array.from(host.querySelectorAll('button'), (button) => button.getAttribute('aria-label'))).toEqual([
      'Add new Scanned Documents',
      'Add new Scanned Documents',
    ]);

    const ocrCollection = document.createElement('ccd-write-collection-field');
    ocrCollection.innerHTML = `
      <div class="panel collection-indicator">
        <h2 class="heading-h2">Form OCR Data</h2>
        <button class="write-collection-add-item__top" type="button">Add new</button>
      </div>
    `;
    host.appendChild(ocrCollection);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(ocrCollection.querySelector('button')?.getAttribute('aria-label')).toBe('Add new Form OCR Data');

    ocrCollection.querySelector('h2')!.textContent = 'Data OCR y ffurflen';
    ocrCollection.querySelector('button')!.textContent = 'Ychwanegu newydd';
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(ocrCollection.querySelector('button')?.getAttribute('aria-label')).toBe('Ychwanegu newydd Data OCR y ffurflen');
    directive.ngOnDestroy();
  });
});
