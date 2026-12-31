import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { Component, DebugElement, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatTabsModule } from '@angular/material/tabs';
import { By } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { CaseField, CaseTab, CaseView } from '@hmcts/ccd-case-ui-toolkit';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FeatureToggleService, FeatureUser } from '@hmcts/rpx-xui-common-lib';
import { StoreModule } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Observable, of, Subject } from 'rxjs';

import { AppTestConstants } from '../../../app/app.test-constants.spec';
import { LoggerService } from '../../../app/services/logger/logger.service';
import { State, reducers } from '../../../app/store';
import * as fromRoot from '../../../app/store';
import { AllocateRoleService } from '../../../role-access/services';
import { WASupportedJurisdictionsService } from '../../../work-allocation/services';
import { CaseViewerContainerComponent } from './case-viewer-container.component';
@Component({
  standalone: false,
  selector: 'ccd-case-viewer',
  template: `
    <mat-tab-group>
      <mat-tab *ngFor="let tab of prependedTabs" [id]="tab.id" [label]="tab.label"> </mat-tab>
    </mat-tab-group>
  `,
})
class CaseViewerComponent {
  @Input() public caseDetails: CaseView;
  @Input() public prependedTabs: CaseTab[] = [];
  @Input() public appendedTabs: CaseTab[] = [];
}
const dummyWindowAat = { location: new URL('https://manage-case.aat.platform.hmcts.net') };

const CASE_VIEW: CaseView = {
  events: [],
  triggers: [],
  case_id: '1234567890123456',
  case_type: {
    id: 'Benefit',
    name: 'Test Address Book Case',
    jurisdiction: {
      id: 'SSCS',
      name: 'SSCS',
    },
    printEnabled: true,
  },
  channels: [],
  state: {
    id: 'CaseCreated',
    name: 'Case created',
  },
  tabs: [
    {
      id: 'NameTab',
      label: 'Name',
      order: 2,
      fields: [
        Object.assign(new CaseField(), {
          id: 'PersonFirstName',
          label: 'First name',
          display_context: 'OPTIONAL',
          field_type: {
            id: 'Text',
            type: 'Text',
          },
          order: 2,
          value: 'Janet',
          show_condition: '',
          hint_text: '',
        }),
        Object.assign(new CaseField(), {
          id: 'PersonLastName',
          label: 'Last name',
          display_context: 'OPTIONAL',
          field_type: {
            id: 'Text',
            type: 'Text',
          },
          order: 1,
          value: 'Parker',
          show_condition: 'PersonFirstName="Jane*"',
          hint_text: '',
        }),
        Object.assign(new CaseField(), {
          id: 'PersonComplex',
          label: 'Complex field',
          display_context: 'OPTIONAL',
          field_type: {
            id: 'Complex',
            type: 'Complex',
            complex_fields: [],
          },
          order: 3,
          show_condition: 'PersonFirstName="Park"',
          hint_text: '',
        }),
      ],
      show_condition: 'PersonFirstName="Janet"',
    },
    {
      id: 'HistoryTab',
      label: 'History',
      order: 1,
      fields: [
        Object.assign(new CaseField(), {
          id: 'CaseHistory',
          label: 'Case History',
          display_context: 'OPTIONAL',
          field_type: {
            id: 'CaseHistoryViewer',
            type: 'CaseHistoryViewer',
          },
          order: 1,
          value: null,
          show_condition: '',
          hint_text: '',
        }),
      ],
      show_condition: '',
    },
    {
      id: 'SomeTab',
      label: 'Some Tab',
      order: 3,
      fields: [],
      show_condition: '',
    },
  ],
};

const mockSupportedJurisdictionsService = jasmine.createSpyObj('WASupportedJurisdictionsService', [
  'getWASupportedJurisdictions',
]);

class MockFeatureToggleService implements FeatureToggleService {
  public getValue<R>(_key: string, _defaultValue: R): Observable<R> {
    const value = [];
    if (_key === 'wa-service-config') {
      value.push({ configurations: [{ serviceName: 'SSCS', caseTypes: ['Benefit'], releaseVersion: '3.0' }] });
    }

    // @ts-expect-error - mocked type is generic but returning a specific form
    return of(value);
  }

  public getValueOnce<R>(_key: string, _defaultValue: R): Observable<R> {
    return of([
      {
        jurisdiction: 'SSCS',
        caseType: 'Benefit',
        roles: ['caseworker-sscs-judge', 'caseworker-sscs'],
      },
    ] as unknown as R);
  }

  public getValueSync<R>(_key: string, _defaultValue: R): R {
    return {
      jurisdiction: 'SSCS',
      caseType: 'Benefit',
      roles: ['caseworker-sscs-judge', 'caseworker-sscs'],
    } as unknown as R;
  }

  public initialize(_user: FeatureUser, _clientId: string): void {}

  public isEnabled(_feature: string): Observable<boolean> {
    return undefined;
  }
}

class MockAllocateRoleService {
  public manageLabellingRoleAssignment(caseId: string): Observable<string[]> {
    return of([]);
  }
}
const loggerServiceMock = jasmine.createSpyObj('loggerService', ['log']);

const TABS: CaseTab[] = [
  {
    id: 'tasks',
    label: 'Tasks',
    fields: [],
    show_condition: null,
  },
  {
    id: 'roles-and-access',
    label: 'Roles and access',
    fields: [],
    show_condition: null,
  },
];

const roles = [
  'caseworker',
  AppTestConstants.IA_JUDGE_ROLE,
  'caseworker-sscs',
  'caseworker-sscs-judge',
  'caseworker-test',
  'managePayment',
  'payments',
  'payments-refund',
  'payments-refund-approver',
  'pui-finance-manager',
  'pui-organisation-manager',
  'pui-user-manager',
];

const rolesWithHearingRoles = ['caseworker', 'hearing-manager'];

describe('CaseViewerContainerComponent', () => {
  let component: CaseViewerContainerComponent;
  let fixture: ComponentFixture<CaseViewerContainerComponent>;
  let debug: DebugElement;
  let store: MockStore;

  const initialUserDetails = {
    sessionTimeout: {
      idleModalDisplayTime: 0,
      totalIdleTime: 0,
    },
    canShareCases: true,
    userInfo: {
      id: '',
      active: true,
      email: 'juser4@mailinator.com',
      forename: 'XUI test',
      roles: roles,
      uid: 'd90ae606-98e8-47f8-b53c-a7ab77fde22b',
      surname: 'judge',
    },
    roleAssignmentInfo: [],
  };

  const initialState: State = {
    routerReducer: null,
    appConfig: {
      config: {},
      termsAndCondition: null,
      loaded: true,
      loading: true,
      termsAndConditions: null,
      isTermsAndConditionsFeatureEnabled: null,
      useIdleSessionTimeout: null,
      userDetailsVersion: 0,
      roleAssignmentInfo: null,
      decorate16digitCaseReferenceSearchBoxInHeader: false,
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CaseViewerContainerComponent, CaseViewerComponent],
      imports: [RouterTestingModule, StoreModule.forRoot(reducers), MatTabsModule, BrowserAnimationsModule],
      providers: [
        provideMockStore({ initialState }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                case: CASE_VIEW,
              },
            },
          },
        },
        { provide: LoggerService, useValue: loggerServiceMock },
        { provide: FeatureToggleService, useClass: MockFeatureToggleService },
        { provide: AllocateRoleService, useClass: MockAllocateRoleService },
        { provide: WASupportedJurisdictionsService, useValue: mockSupportedJurisdictionsService },
        { provide: Window, useValue: dummyWindowAat },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CaseViewerContainerComponent);
    mockSupportedJurisdictionsService.getWASupportedJurisdictions.and.returnValue(of(['IA', 'SSCS']));
    component = fixture.componentInstance;
    debug = fixture.debugElement;
    store = TestBed.inject(MockStore);
    store.overrideSelector(fromRoot.getUserDetails, initialUserDetails);
    fixture.detectChanges();
  });

  [
    '/cases/case-details/IA/Asylum/1612270880026387#Hearings',
    '/cases/case-details/IA/Asylum/1612270880026387/hearings',
    '/cases/case-details/IA/Asylum/1612270880026387?foo=bar#Hearings',
  ].forEach((url) => {
    it(`preserves the entire destination when reloading a different case: ${url}`, () => {
      const setLocation = spyOnProperty(dummyWindowAat.location, 'href', 'set').and.stub();
      (TestBed.inject(Router).events as Subject<NavigationEnd>).next(new NavigationEnd(1, url, url));
      expect(setLocation).toHaveBeenCalledOnceWith(url);
    });
  });

  it('does not reload when selecting a tab on the current case', () => {
    const setLocation = spyOnProperty(dummyWindowAat.location, 'href', 'set').and.stub();
    const url = `/cases/case-details/SSCS/Benefit/${CASE_VIEW.case_id}#Hearings`;
    (TestBed.inject(Router).events as Subject<NavigationEnd>).next(new NavigationEnd(1, url, url));
    expect(setLocation).not.toHaveBeenCalled();
  });

  it('should return the two tabs', (done: DoneFn) => {
    component.prependedTabs$.subscribe((tabs: CaseTab[]) => {
      expect(tabs.length).toBe(TABS.length);
      expect(tabs[0].id).toBe('tasks');
      expect(tabs[1].id).toBe('roles-and-access');
      done();
    });
  });

  it('should render two tabs', () => {
    const tabLabels = debug.queryAll(By.css('[role="tab"]'));
    expect(tabLabels.length).toBe(2);
    expect((tabLabels[0].nativeElement as HTMLElement).innerText).toBe('Tasks');
    expect((tabLabels[1].nativeElement as HTMLElement).innerText).toBe('Roles and access');
  });

  it('should emit only the missing prepended tab when CCD supplies Tasks', () => {
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdTasks',
          label: 'CCD tasks',
          fields: [Object.assign(new CaseField(), { id: 'TaskLauncher' })],
          show_condition: null,
        },
      ],
    });

    (component as any).setPrependedCaseViewTabs();

    component.prependedTabs$.subscribe((tabs) => {
      expect(tabs.map((tab) => tab.id)).toEqual(['roles-and-access']);
    });
  });

  it('should emit only Tasks when CCD supplies Roles and access', () => {
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdRoles',
          label: 'CCD roles',
          fields: [Object.assign(new CaseField(), { id: 'RolesLauncher' })],
          show_condition: null,
        },
      ],
    });

    (component as any).setPrependedCaseViewTabs();

    component.prependedTabs$.subscribe((tabs) => {
      expect(tabs.map((tab) => tab.id)).toEqual(['tasks']);
    });
  });

  it('should emit no prepended tabs when CCD supplies both special tabs', () => {
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdTasks',
          label: 'CCD tasks',
          fields: [Object.assign(new CaseField(), { id: 'TaskLauncher' })],
          show_condition: null,
        },
        {
          id: 'ccdRoles',
          label: 'CCD roles',
          fields: [Object.assign(new CaseField(), { id: 'RolesLauncher' })],
          show_condition: null,
        },
      ],
    });

    (component as any).setPrependedCaseViewTabs();

    component.prependedTabs$.subscribe((tabs) => expect(tabs).toEqual([]));
  });

  it('should remove CCD-supplied prepended special tabs when the feature is not required', () => {
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdTasks',
          label: 'CCD tasks',
          fields: [Object.assign(new CaseField(), { id: 'TaskLauncher' })],
          show_condition: null,
        },
        {
          id: 'ccdRoles',
          label: 'CCD roles',
          fields: [Object.assign(new CaseField(), { id: 'RolesLauncher' })],
          show_condition: null,
        },
      ],
    });
    spyOn<any>(component, 'enablePrependedTabs').and.returnValue(false);

    (component as any).setPrependedCaseViewTabs();

    expect((component as any).currentCaseDetails.tabs.some((tab) => ['ccdTasks', 'ccdRoles'].includes(tab.id))).toBeFalse();
    component.prependedTabs$.subscribe((tabs) => expect(tabs).toEqual([]));
  });
});

describe('CaseViewerContainerComponent - Hearings tab visible', () => {
  let component: CaseViewerContainerComponent;
  let fixture: ComponentFixture<CaseViewerContainerComponent>;
  let store: MockStore;

  const initialUserDetails = {
    sessionTimeout: {
      idleModalDisplayTime: 0,
      totalIdleTime: 0,
    },
    canShareCases: true,
    userInfo: {
      id: '',
      active: true,
      email: 'juser4@mailinator.com',
      forename: 'XUI test',
      roles: rolesWithHearingRoles,
      uid: 'd90ae606-98e8-47f8-b53c-a7ab77fde22b',
      surname: 'judge',
    },
    roleAssignmentInfo: [],
  };

  const initialState: State = {
    routerReducer: null,
    appConfig: {
      config: {},
      termsAndCondition: null,
      loaded: true,
      loading: true,
      termsAndConditions: null,
      isTermsAndConditionsFeatureEnabled: null,
      useIdleSessionTimeout: null,
      userDetailsVersion: 0,
      roleAssignmentInfo: null,
      decorate16digitCaseReferenceSearchBoxInHeader: false,
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CaseViewerContainerComponent, CaseViewerComponent],
      imports: [RouterTestingModule, StoreModule.forRoot(reducers), MatTabsModule, BrowserAnimationsModule],
      providers: [
        provideMockStore({ initialState }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                case: CASE_VIEW,
              },
            },
          },
        },
        { provide: LoggerService, useValue: loggerServiceMock },
        { provide: FeatureToggleService, useClass: MockFeatureToggleService },
        { provide: AllocateRoleService, useClass: MockAllocateRoleService },
        { provide: WASupportedJurisdictionsService, useValue: mockSupportedJurisdictionsService },
        { provide: Window, useValue: dummyWindowAat },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CaseViewerContainerComponent);
    mockSupportedJurisdictionsService.getWASupportedJurisdictions.and.returnValue(of(['IA', 'SSCS']));
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    store.overrideSelector(fromRoot.getUserDetails, initialUserDetails);
    component.appendedTabs$ = of([{ id: 'hearings', label: 'Hearings', fields: [], show_condition: null }]);
    fixture.detectChanges();
  });

  it('should display Hearings tab', () => {
    component.appendedTabs$.subscribe((tabs) => expect(tabs[0].id).toEqual('hearings'));
  });

  it('should not emit an appended tab when CCD supplies Hearings', () => {
    const hearingConfig = [{ jurisdiction: 'SSCS', includeCaseTypes: ['Benefit'] }];
    spyOn(component['hearingJurisdictionConfigService'], 'getHearingJurisdictionsConfig').and.returnValue(
      of(hearingConfig as any)
    );
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdHearings',
          label: 'CCD hearings',
          fields: [Object.assign(new CaseField(), { id: 'HearingsLauncher' })],
          show_condition: null,
        },
      ],
    });
    (component as any).checkSuppliedTabsByCCD();

    (component as any).setAppendedCaseViewTabs();

    component.appendedTabs$.subscribe((tabs) => expect(tabs).toEqual([]));
  });

  it('should remove a CCD-supplied Hearings tab when the hearing checks do not apply', () => {
    spyOn(component['hearingJurisdictionConfigService'], 'getHearingJurisdictionsConfig').and.returnValue(of([]));
    const currentCaseDetails = (component as any).currentCaseDetails as CaseView;
    (component as any).caseDetailsSubject.next({
      ...currentCaseDetails,
      tabs: [
        ...currentCaseDetails.tabs,
        {
          id: 'ccdHearings',
          label: 'CCD hearings',
          fields: [Object.assign(new CaseField(), { id: 'HearingsLauncher' })],
          show_condition: null,
        },
      ],
    });
    (component as any).checkSuppliedTabsByCCD();

    (component as any).setAppendedCaseViewTabs();

    expect((component as any).currentCaseDetails.tabs.some((tab) => tab.id === 'ccdHearings')).toBeFalse();
    component.appendedTabs$.subscribe((tabs) => expect(tabs).toEqual([]));
  });
});

describe('CaseViewerContainerComponent - retrieving user info when no roles are present', () => {
  let component: CaseViewerContainerComponent;
  let fixture: ComponentFixture<CaseViewerContainerComponent>;
  let store = jasmine.createSpyObj('store', ['dispatch']);

  const initialUserDetails = {
    sessionTimeout: {
      idleModalDisplayTime: 0,
      totalIdleTime: 0,
    },
    canShareCases: true,
    userInfo: {
      id: '',
      active: true,
      email: 'juser4@mailinator.com',
      forename: 'XUI test',
      roles: [],
      uid: 'd90ae606-98e8-47f8-b53c-a7ab77fde22b',
      surname: 'judge',
    },
    roleAssignmentInfo: [],
  };

  const initialState: State = {
    routerReducer: null,
    appConfig: {
      config: {},
      termsAndCondition: null,
      loaded: true,
      loading: true,
      termsAndConditions: null,
      isTermsAndConditionsFeatureEnabled: null,
      useIdleSessionTimeout: null,
      userDetailsVersion: 0,
      roleAssignmentInfo: null,
      decorate16digitCaseReferenceSearchBoxInHeader: false,
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CaseViewerContainerComponent, CaseViewerComponent],
      imports: [RouterTestingModule, StoreModule.forRoot(reducers), MatTabsModule, BrowserAnimationsModule],
      providers: [
        provideMockStore({ initialState }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                case: CASE_VIEW,
              },
            },
          },
        },
        { provide: LoggerService, useValue: loggerServiceMock },
        { provide: FeatureToggleService, useClass: MockFeatureToggleService },
        { provide: AllocateRoleService, useClass: MockAllocateRoleService },
        { provide: WASupportedJurisdictionsService, useValue: mockSupportedJurisdictionsService },
        { provide: Window, useValue: dummyWindowAat },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CaseViewerContainerComponent);
    mockSupportedJurisdictionsService.getWASupportedJurisdictions.and.returnValue(of([]));
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    const blanckUserDetails = { ...initialUserDetails, roles: [] };
    store.overrideSelector(fromRoot.getUserDetails, blanckUserDetails);
    fixture.detectChanges();
  });

  it('should call getUserDetails in no roles are found', () => {
    spyOn(store, 'dispatch');
    component.ngOnInit();
    expect(store.dispatch).toHaveBeenCalled();
  });
});

describe('CaseViewerContainerComponent - Hearings tab hidden', () => {
  let component: CaseViewerContainerComponent;
  let fixture: ComponentFixture<CaseViewerContainerComponent>;
  let store: MockStore;

  const initialUserDetails = {
    sessionTimeout: {
      idleModalDisplayTime: 0,
      totalIdleTime: 0,
    },
    canShareCases: true,
    userInfo: {
      id: '',
      active: true,
      email: 'juser4@mailinator.com',
      forename: 'XUI test',
      roles: roles,
      uid: 'd90ae606-98e8-47f8-b53c-a7ab77fde22b',
      surname: 'judge',
    },
    roleAssignmentInfo: [],
  };

  const initialState: State = {
    routerReducer: null,
    appConfig: {
      config: {},
      termsAndCondition: null,
      loaded: true,
      loading: true,
      termsAndConditions: null,
      isTermsAndConditionsFeatureEnabled: null,
      useIdleSessionTimeout: null,
      userDetailsVersion: 0,
      roleAssignmentInfo: null,
      decorate16digitCaseReferenceSearchBoxInHeader: false,
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [CaseViewerContainerComponent, CaseViewerComponent],
      imports: [RouterTestingModule, StoreModule.forRoot(reducers), MatTabsModule, BrowserAnimationsModule],
      providers: [
        provideMockStore({ initialState }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                case: CASE_VIEW,
              },
            },
          },
        },
        { provide: LoggerService, useValue: loggerServiceMock },
        { provide: FeatureToggleService, useClass: MockFeatureToggleService },
        { provide: AllocateRoleService, useClass: MockAllocateRoleService },
        { provide: WASupportedJurisdictionsService, useValue: mockSupportedJurisdictionsService },
        { provide: Window, useValue: dummyWindowAat },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(CaseViewerContainerComponent);
    mockSupportedJurisdictionsService.getWASupportedJurisdictions.and.returnValue(of(['IA', 'SSCS']));
    component = fixture.componentInstance;
    store = TestBed.inject(MockStore);
    store.overrideSelector(fromRoot.getUserDetails, initialUserDetails);
    component.appendedTabs$ = of([]);
    fixture.detectChanges();
  });

  it('should not display the Hearings tab', () => {
    component.appendedTabs$.subscribe((tabs) => expect(tabs.length).toEqual(0));
  });
});
