import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, Inject, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild } from '@angular/core';
import { ErrorMessage } from '../../models';

@Component({
  standalone: false,
  selector: 'exui-error-message',
  templateUrl: './error-message.component.html',
})
export class ErrorMessageComponent implements OnChanges, OnDestroy {
  @Input() public error: ErrorMessage;

  @ViewChild('errorSummary') private readonly errorSummary: ElementRef<HTMLElement> | undefined;
  private focusTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(@Inject(DOCUMENT) private readonly document: Document) {}

  /**
   * Moves focus to the summary whenever a new error is shown, once it has rendered, so screen-reader users hear
   * the errors straight away (GOV.UK error summary pattern). Pass a new error object on each invalid submission
   * to move focus again.
   */
  public ngOnChanges(changes: SimpleChanges): void {
    if (changes.error && this.error) {
      clearTimeout(this.focusTimer);
      this.focusTimer = setTimeout(() => {
        this.focusTimer = undefined;
        this.errorSummary?.nativeElement.focus();
      });
    }
  }

  public ngOnDestroy(): void {
    clearTimeout(this.focusTimer);
  }

  public focusField(event: Event, fieldId: string): void {
    event.preventDefault();
    const field = fieldId ? this.document.getElementById(fieldId) : null;
    if (!field) {
      return;
    }
    field.scrollIntoView();
    field.focus();
  }
}
