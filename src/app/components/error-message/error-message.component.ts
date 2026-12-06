import { Component, inject, Input, OnChanges } from '@angular/core';
import { ErrorMessage } from '../../models';
import { toStableCode, XuiTelemetry } from '../../services/telemetry/xui-telemetry.service';

@Component({
  standalone: false,
  selector: 'exui-error-message',
  templateUrl: './error-message.component.html',
})
export class ErrorMessageComponent implements OnChanges {
  @Input() public error: ErrorMessage;
  private readonly telemetry = inject(XuiTelemetry);

  public ngOnChanges(): void {
    if (this.error) {
      this.telemetry.record({ kind: 'error_banner', code: toStableCode(this.error.title) });
    }
  }
}
