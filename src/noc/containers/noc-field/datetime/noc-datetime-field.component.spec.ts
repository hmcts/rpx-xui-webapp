import { CUSTOM_ELEMENTS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { NocValidators } from '../utils/noc-validators';
import { UtilsModule } from '../utils/utils.module';
import { NocDateTimeFieldComponent } from './noc-datetime-field.component';
import { NocQuestion } from 'src/noc/models';

@Pipe({
  standalone: false,
  name: 'rpxTranslate',
})
class RpxTranslateMockPipe implements PipeTransform {
  public transform(value: string): string {
    return value;
  }
}

describe('NocDateTimeFieldComponent', () => {
  const FORM_GROUP: FormGroup = new FormGroup({});
  const REGISTER_CONTROL = (control) => {
    FORM_GROUP.addControl('DateTime', control);
    return control;
  };
  const QUESTION_FIELD: NocQuestion = {
    case_type_id: 'AAT',
    order: '2',
    question_text: 'What is the current date and time?',
    answer_field_type: {
      id: 'DateTime',
      type: 'DateTime',
      min: null,
      max: null,
      regular_expression: null,
      fixed_list_items: [],
      complex_fields: [],
      collection_field_type: null,
    },
    display_context_parameter: '2',
    challenge_question_id: 'NoC',
    answer_field: '',
    question_id: 'question2',
  };
  const ANSWER_VALUE = of('24/12/2019 09:15:00');
  let component: NocDateTimeFieldComponent;
  let fixture: ComponentFixture<NocDateTimeFieldComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      declarations: [NocDateTimeFieldComponent, RpxTranslateMockPipe],
      imports: [ReactiveFormsModule, UtilsModule],
      providers: [provideMockStore()],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(NocDateTimeFieldComponent);
    component = fixture.componentInstance;
    component.formGroup = FORM_GROUP;
    component.registerControl = REGISTER_CONTROL;
    component.answerValue$ = ANSWER_VALUE;
    component.questionField = QUESTION_FIELD;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should keep a cleared time part empty instead of padding it to zero', () => {
    component.datetimeGroup.setValue({ year: '2000', month: '1', day: '15', hour: '0', minute: '', second: '0' });
    expect(component.datetimeControl.value).toBe('2000-01-15T00::00.000');
    expect(NocValidators.dateTimeValidator()(component.datetimeControl)).toBeTruthy();
  });

  it('should keep an explicitly entered zero', () => {
    component.datetimeGroup.setValue({ year: '2000', month: '1', day: '15', hour: '0', minute: '0', second: '0' });
    expect(component.datetimeControl.value).toBe('2000-01-15T00:00:00.000');
  });
});
