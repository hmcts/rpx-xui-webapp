import { Component, Input, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ErrorMessage } from '../../models';
import { MockRpxTranslatePipe } from '../../shared/test/mock-rpx-translate.pipe';
import { XuiTelemetry } from '../../services/telemetry/xui-telemetry.service';
import { ErrorMessageComponent } from './error-message.component';

@Component({
  standalone: false,
  template: '<exui-error-message [title]="title" [error]="error"></exui-error-message>',
})
class WrapperComponent {
  @ViewChild(ErrorMessageComponent, { static: true }) public appComponentRef: ErrorMessageComponent;
  @Input() public error: ErrorMessage;
}

describe('ErrorMessageComponent', () => {
  let component: ErrorMessageComponent;
  let wrapper: WrapperComponent;
  let fixture: ComponentFixture<WrapperComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [WrapperComponent, ErrorMessageComponent, MockRpxTranslatePipe],
      imports: [RouterTestingModule],
    }).compileComponents();
    fixture = TestBed.createComponent(WrapperComponent);
    wrapper = fixture.componentInstance;
    component = wrapper.appComponentRef;
    fixture.detectChanges();
  });

  it('records the banner with a stable code when telemetry is enabled', () => {
    const telemetry = TestBed.inject(XuiTelemetry);
    telemetry.enable();
    component.error = { title: 'There is a problem', description: 'Case 1234567890123456 not found' };
    component.ngOnChanges();
    expect(telemetry.snapshot()).toEqual([jasmine.objectContaining({ kind: 'error_banner', code: 'there_is_a_problem' })]);
    expect(JSON.stringify(telemetry.snapshot())).not.toContain('1234567890123456');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should display the correct title', () => {
    const title: string = 'This is an example title';

    // Add the title and it should now be available
    wrapper.error = { title, description: '' };
    fixture.detectChanges();
    expect(fixture.debugElement.nativeElement.innerText).toBe(title);
  });

  it('should display the correct error description', () => {
    const description: string = 'This is an example description';

    // Add the error description and it should now be available
    wrapper.error = { title: '', description };
    fixture.detectChanges();
    expect(fixture.debugElement.nativeElement.innerText).toBe(description);
  });
});
