import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CUSTOM_ELEMENTS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterTestingModule } from '@angular/router/testing';
import { FocusService } from '@hmcts/ccd-case-ui-toolkit/core';
import { Store } from '@ngrx/store';
import { RpxTranslationService } from 'rpx-xui-translation';
import { of } from 'rxjs';
import { HeaderComponent } from './header.component';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

@Pipe({
  standalone: false,
  name: 'rpxTranslate',
})
class RpxTranslateMockPipe implements PipeTransform {
  public transform(value: string): string {
    return value;
  }
}

describe('Header Component', () => {
  let mockStore: any;
  const focusService = jasmine.createSpyObj('FocusService', ['focus']);

  let mockService: any;
  let component: HeaderComponent;
  let fixture: ComponentFixture<HeaderComponent>;

  const rpxTranslationServiceStub = () => ({
    language: 'en',
    translate: () => {},
    getTranslation$: (phrase: string) => of(phrase),
  });

  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [HeaderComponent, RpxTranslateMockPipe],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [RouterTestingModule],
      providers: [
        { provide: Store, useValue: mockStore },
        { provide: FocusService, useValue: focusService },
        {
          provide: RpxTranslationService,
          useFactory: rpxTranslationServiceStub,
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(HeaderComponent);
    mockStore = jasmine.createSpyObj('store', ['pipe']);
    mockService = jasmine.createSpyObj('service', ['get']);
    component = new HeaderComponent(mockStore, focusService);
  });

  it('should render the skip to content link', () => {
    const translatePipeSpy = spyOn(RpxTranslateMockPipe.prototype, 'transform').and.callThrough();
    fixture.componentInstance.currentUrl = 'http://localhost:8080/A/B#C';
    fixture.detectChanges();
    const element = fixture.debugElement.query(By.css('.govuk-skip-link')).nativeElement;
    expect(element.getAttribute('href')).toEqual('http://localhost:8080/A/B#content');
    expect(element.textContent).toEqual('Skip to main content');
    expect(translatePipeSpy).toHaveBeenCalledWith('Skip to main content');
  });

  it('should move focus into the main content when the skip link is used, then drop the temporary tabindex', () => {
    const main = document.createElement('main');
    main.id = 'content';
    document.body.appendChild(main);

    component.focusMainContent();

    expect(document.activeElement).toBe(main);
    expect(main.getAttribute('tabindex')).toBe('-1');
    main.blur();
    expect(main.hasAttribute('tabindex')).toBeFalse();
    main.remove();
  });

  it('should keep an existing tabindex on the main content', () => {
    const main = document.createElement('main');
    main.id = 'content';
    main.setAttribute('tabindex', '-1');
    document.body.appendChild(main);

    component.focusMainContent();
    main.blur();

    expect(main.getAttribute('tabindex')).toBe('-1');
    main.remove();
  });

  it('should point the skip link at the current path when currentUrl is not set', () => {
    fixture.componentInstance.currentUrl = undefined;
    const href = fixture.componentInstance.getSkipToMainContentUrl();
    expect(href).toEqual(`${window.location.pathname}#content`);
    expect(href).not.toContain('undefined');
  });

  it('should call emitNavigate with event and this.navigate', () => {
    const event = {};
    spyOn(component, 'emitNavigate');

    component.onNavigate(event);
    expect(component.emitNavigate).toHaveBeenCalled();
  });

  it('should call emitNavigate with event and this.navigate', () => {
    const event = {};
    spyOn(component, 'emitNavigate');

    component.onNavigate(event);
    expect(component.emitNavigate).toHaveBeenCalled();
  });

  it('should emitNavigate', () => {
    const event = {};
    const emitter = jasmine.createSpyObj('emitter', ['emit']);
    component.emitNavigate(event, emitter);
    expect(emitter.emit).toHaveBeenCalled();
  });

  it('matches the skip to main content URL', () => {
    expect(HeaderComponent.isSkipToMainContent('url')).toBeFalsy();
    expect(HeaderComponent.isSkipToMainContent('#url')).toBeFalsy();
    expect(HeaderComponent.isSkipToMainContent('#content')).toBeTruthy();
  });
});
