import { AfterViewInit, Component, OnInit } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, Validators } from '@angular/forms';
import { AppUtils } from '../../../../app/app-utils';
import { AbstractFieldWriteComponent } from '../abstract-field-write.component';

@Component({
  standalone: false,
  selector: 'exui-noc-date-field',
  templateUrl: './noc-date-field.component.html',
})
export class NocDateFieldComponent extends AbstractFieldWriteComponent implements OnInit, AfterViewInit {
  public dateControl: FormControl;
  public dateGroup: FormGroup;

  constructor(private readonly formBuilder: FormBuilder) {
    super();
  }

  public ngOnInit() {
    this.setAnswer();
    this.dateControl = this.registerControl(new FormControl(this.answerValue));
    this.dateGroup = this.formBuilder.group({
      year: [null, Validators.required],
      month: [null, Validators.required],
      day: [null, Validators.required],
    });
    if (this.dateControl.value) {
      const dateValues = this.dateControl.value.split('-');
      this.dateGroup.controls.year.setValue(dateValues[0] || '');
      this.dateGroup.controls.month.setValue(dateValues[1] || '');
      this.dateGroup.controls.day.setValue(dateValues[2] || '');
    }
  }

  public ngAfterViewInit(): void {
    this.dateGroup.valueChanges.subscribe(() => {
      const val = [
        this.dateGroup.value.year !== null ? this.dateGroup.value.year : '',
        this.padPart(this.dateGroup.value.month),
        this.padPart(this.dateGroup.value.day),
      ].join('-');
      this.dateControl.setValue(val);
    });
  }

  // A cleared text input yields '', which must stay empty rather than be padded to '00'.
  private padPart(value: string | null): string {
    return value === null || value === undefined || value === '' ? '' : AppUtils.pad(value);
  }

  public dayId() {
    return `${this.id}-day`;
  }

  public monthId() {
    return `${this.id}-month`;
  }

  public yearId() {
    return `${this.id}-year`;
  }
}
