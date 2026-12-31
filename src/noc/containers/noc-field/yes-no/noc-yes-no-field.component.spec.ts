import { CUSTOM_ELEMENTS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { UtilsModule } from '../utils/utils.module';
import { NocYesNoFieldComponent } from './noc-yes-no-field.component';
import { YesNoService } from './yes-no.service';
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

describe('NocYesNoFieldComponent', () => {
  const FORM_GROUP: FormGroup = new FormGroup({});
  const REGISTER_CONTROL = (control) => {
    FORM_GROUP.addControl('Email', control);
    return control;
  };
  const QUESTION_FIELD: NocQuestion = {
    case_type_id: 'AAT',
    order: '6',
    question_text: 'Did you enter your number, yes or no',
    answer_field_type: {
      id: 'YesOrNo',
      type: 'YesOrNo',
      min: null,
      max: null,
      regular_expression: null,
      fixed_list_items: [],
      complex_fields: [],
      collection_field_type: null,
    },
    display_context_parameter: '6',
    challenge_question_id: 'NoC',
    answer_field: '',
    question_id: 'question6',
  };
  const ANSWER_VALUE = of('Yes');
  let component: NocYesNoFieldComponent;
  let fixture: ComponentFixture<NocYesNoFieldComponent>;

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      declarations: [NocYesNoFieldComponent, RpxTranslateMockPipe],
      imports: [ReactiveFormsModule, UtilsModule],
      providers: [provideMockStore(), YesNoService],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(NocYesNoFieldComponent);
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

  it('includes the question in each Yes/No label for assistive technology', () => {
    const yesLabel = fixture.nativeElement.querySelector('label[for="question6-Yes"]');
    const noLabel = fixture.nativeElement.querySelector('label[for="question6-No"]');

    expect(yesLabel.querySelector('.govuk-visually-hidden').textContent.trim()).toBe(': Did you enter your number, yes or no');
    expect(noLabel.querySelector('.govuk-visually-hidden').textContent.trim()).toBe(': Did you enter your number, yes or no');
  });
});
