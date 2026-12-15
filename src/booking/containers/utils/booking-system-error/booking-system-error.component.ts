import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { SharedModule } from '../../../../app/shared/shared.module';

@Component({
  standalone: true,
  imports: [SharedModule],
  selector: 'exui-booking-system-error',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './booking-system-error.component.html',
})
export class BookingSystemErrorComponent {
  @Input() public error: string;
}
