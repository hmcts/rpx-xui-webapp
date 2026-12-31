import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class YesNoRadioContextService {
  public observe(root: HTMLElement): () => void {
    this.addQuestionContext(root);
    if (typeof MutationObserver === 'undefined') {
      return () => undefined;
    }

    const observer = new MutationObserver(() => this.addQuestionContext(root));
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }

  private addQuestionContext(root: HTMLElement): void {
    root.querySelectorAll('fieldset').forEach((fieldset: HTMLFieldSetElement) => {
      const legend = Array.from(fieldset.children).find((child) => child.tagName === 'LEGEND');
      const question = legend?.textContent?.trim();
      const radios = Array.from(fieldset.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(
        (radio) => radio.closest('fieldset') === fieldset
      );
      const radioValues = new Set(radios.map((radio) => radio.value.toLowerCase()));

      if (!question || radios.length !== 2 || !radioValues.has('yes') || !radioValues.has('no')) {
        return;
      }

      radios.forEach((radio) => {
        const label = Array.from(fieldset.querySelectorAll('label')).find((candidate) => candidate.htmlFor === radio.id);
        if (!label) {
          return;
        }

        let context = label.querySelector<HTMLElement>('[data-yes-no-question]');
        if (!context && label.textContent?.toLowerCase().includes(question.toLowerCase())) {
          return;
        }
        if (!context) {
          context = root.ownerDocument.createElement('span');
          context.className = 'govuk-visually-hidden';
          context.dataset.yesNoQuestion = '';
          label.append(context);
        }

        const questionContext = `: ${question}`;
        if (context.textContent !== questionContext) {
          context.textContent = questionContext;
        }
      });
    });
  }
}
