import { AfterViewInit, Component, OnInit } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, Validators } from '@angular/forms';
import { AppUtils } from '../../../../app/app-utils';
import { AbstractFieldWriteComponent } from '../abstract-field-write.component';

@Component({
  standalone: false,
  selector: 'exui-noc-time-field',
  templateUrl: './noc-time-field.component.html',
})
export class NocTimeFieldComponent extends AbstractFieldWriteComponent implements OnInit, AfterViewInit {
  public timeControl: FormControl;
  public timeGroup: FormGroup;

  constructor(private readonly formBuilder: FormBuilder) {
    super();
  }

  public ngOnInit() {
    this.setAnswer();
    this.timeControl = this.registerControl(new FormControl(this.answerValue));
    this.timeGroup = this.formBuilder.group({
      hour: [null, Validators.required],
      minute: [null, Validators.required],
      second: [null, Validators.required],
    });
    if (this.timeControl.value) {
      const timeParts = this.timeControl.value.split(':');
      this.timeGroup.controls.hour.setValue(timeParts[0] || '');
      this.timeGroup.controls.minute.setValue(timeParts[1] || '');
      this.timeGroup.controls.second.setValue(timeParts[2] || '');
    }
  }

  public ngAfterViewInit(): void {
    this.timeGroup.valueChanges.subscribe(() => {
      const val = [
        this.padPart(this.timeGroup.value.hour),
        this.padPart(this.timeGroup.value.minute),
        this.padPart(this.timeGroup.value.second),
      ].join(':');
      this.timeControl.setValue(val);
    });
  }

  // A cleared text input yields '', which must stay empty rather than be padded to '00'.
  private padPart(value: string | null): string {
    return value === null || value === undefined || value === '' ? '' : AppUtils.pad(value);
  }

  public hourId() {
    return `${this.id}-hour`;
  }

  public minuteId() {
    return `${this.id}-minute`;
  }

  public secondId() {
    return `${this.id}-second`;
  }
}
