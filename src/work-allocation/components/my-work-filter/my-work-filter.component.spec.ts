import { CdkTableModule } from '@angular/cdk/table';
import { Location as AngularLocation } from '@angular/common';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, DebugElement, ViewChild } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { SessionStorageService } from '@hmcts/ccd-case-ui-toolkit';
import { ExuiCommonLibModule, FeatureToggleService, FilterService } from '@hmcts/rpx-xui-common-lib';
import { Store, StoreModule } from '@ngrx/store';
import { NEVER, Observable, BehaviorSubject, ReplaySubject, Subject, defer, of, throwError } from 'rxjs';
import * as fromAppStore from '../../../app/store';
import type Task from '../../models/tasks/task.model';
import { LocationDataService, WASupportedJurisdictionsService, WorkAllocationTaskService } from '../../services';
import { MyWorkFilterReadiness } from '../../services/my-work-filter-readiness.service';
import { TaskTypesService } from '../../services/task-types.service';
import { MyWorkFilterComponent } from './my-work-filter.component';
import { servicesMap } from '../../utils';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

@Component({
  standalone: false,
  template: ` <exui-my-work-filter></exui-my-work-filter>`,
})
class WrapperComponent {
  @ViewChild(MyWorkFilterComponent, { static: true }) public appComponentRef: MyWorkFilterComponent;
}

describe('MyWorkFilterComponent', () => {
  let originalHistoryState: unknown;
  let component: MyWorkFilterComponent;
  let wrapper: WrapperComponent;
  let fixture: ComponentFixture<WrapperComponent>;
  const typesOfWork = [
    {
      key: 'hearing_work',
      label: 'Hearing work',
    },
    {
      key: 'upper_tribunal',
      label: 'Upper Tribunal',
    },
    {
      key: 'routine_work',
      label: 'Routine work',
    },
    {
      key: 'decision_making_work',
      label: 'Decision-making work',
    },
    {
      key: 'applications',
      label: 'Applications',
    },
    {
      key: 'priority',
      label: 'Priority',
    },
    {
      key: 'access_requests',
      label: 'Access requests',
    },
    {
      key: 'error_management',
      label: 'Error management',
    },
  ];
  const LOCATION = {
    court_venue_id: '100',
    epimms_id: '219164',
    is_hearing_location: 'Y',
    is_case_management_location: 'Y',
    site_name: 'Aberdeen Tribunal Hearing Centre',
    court_name: 'ABERDEEN TRIBUNAL HEARING CENTRE',
    court_status: 'Open',
    region_id: '9',
    region: 'Scotland',
    court_type_id: '17',
    court_type: 'Employment Tribunal',
    open_for_public: 'Yes',
    court_address: 'AB1, 48 HUNTLY STREET, ABERDEEN test1',
    postcode: 'AB11 6LT',
  };
  const mockStore = jasmine.createSpyObj('mockStore', ['pipe']);
  const mockTaskService = jasmine.createSpyObj('mockTaskService', ['searchTask', 'getUsersAssignedTasks', 'currentTasks$']);
  const locationService = jasmine.createSpyObj('locationService', ['path', 'getSpecificLocations']);
  const mockWASupportedJurisdictionService = jasmine.createSpyObj('mockWASupportedJurisdictionService', [
    'getWASupportedJurisdictions',
  ]);
  const mockSessionStorageService = jasmine.createSpyObj('mockSessionStorageService', ['getItem', 'setItem', 'removeItem']);
  mockWASupportedJurisdictionService.getWASupportedJurisdictions.and.returnValue(of(['IA', 'SSCS']));
  const mockFeatureToggleService = jasmine.createSpyObj('featureToggleService', ['getValue']);
  mockTaskService.getUsersAssignedTasks.and.returnValue(of([]));
  locationService.getSpecificLocations.and.returnValue(of([]));
  mockTaskService.currentTasks$.and.returnValue(of([null]));
  mockStore.pipe.and.returnValue(of({ roleAssignmentInfo: [{ jurisdiction: 'IA', roleType: 'ORGANISATION' }] }));
  const roleAssignmentInfo = [
    {
      id: '478c83f8-0ed0-4651-b8bf-cd2b1e206ac2',
      actorIdType: 'IDAM',
      actorId: 'c5a983be-ca99-4b8a-97f7-23be33c3fd22',
      roleType: 'CASE',
      roleName: 'SOME_ROLE',
      classification: 'PUBLIC',
      grantType: 'STANDARD',
      roleCategory: 'LEGAL_OPERATIONS',
      readOnly: false,
      created: new Date(2021, 9, 8),
      attributes: {
        primaryLocation: '231596',
        jurisdiction: 'IA',
      },
    },
  ];
  const filterSettings = {
    id: 'locations',
    fields: [
      {
        id: 'services',
        value: ['services_all', 'IA', 'SSCS'],
      },
      {
        name: 'locations',
        value: [LOCATION],
      },
      {
        name: 'types-of-work',
        value: ['types_of_work_all', ...typesOfWork.map((t) => t.key)],
      },
    ],
  };
  const mockFilterService: any = {
    getStream: () => of(filterSettings),
    get: jasmine.createSpy(),
    persist: jasmine.createSpy(),
    givenErrors: {
      subscribe: jasmine.createSpy(),
      next: () => null,
      unsubscribe: () => null,
    },
  };
  let mockRouter: any;
  let storeMock: jasmine.SpyObj<Store<fromAppStore.State>>;

  beforeEach(() => {
    originalHistoryState = history.state;
    history.replaceState({}, '');
    storeMock = jasmine.createSpyObj<Store<fromAppStore.State>>('store', ['pipe']);
    storeMock.pipe.and.returnValue(of(roleAssignmentInfo));
    TestBed.configureTestingModule({
      declarations: [MyWorkFilterComponent, WrapperComponent],
      imports: [CdkTableModule, ExuiCommonLibModule, RouterTestingModule, ExuiCommonLibModule, StoreModule],
      providers: [
        { provide: Store, useValue: mockStore },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                location: LOCATION,
              },
            },
          },
        },
        { provide: AngularLocation, useValue: locationService },
        { provide: WorkAllocationTaskService, useValue: mockTaskService },
        { provide: LocationDataService, useValue: locationService },
        { provide: TaskTypesService, useValue: { getTypesOfWork: () => of(typesOfWork) } },
        { provide: FilterService, useValue: mockFilterService },
        { provide: WASupportedJurisdictionsService, useValue: mockWASupportedJurisdictionService },
        { provide: SessionStorageService, useValue: mockSessionStorageService },
        { provide: FeatureToggleService, useValue: mockFeatureToggleService },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(WrapperComponent);
    wrapper = fixture.componentInstance;
    component = wrapper.appComponentRef;
    component.persistence = 'local';
    mockFilterService.get.and.returnValue(null);
    mockFeatureToggleService.getValue.and.returnValue(of(servicesMap));
    mockSessionStorageService.getItem.and.returnValue(
      JSON.stringify([
        { regionId: '1', locations: ['219164'] },
        { regionId: '9', locations: ['123456'] },
      ])
    );
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeDefined();
  });

  it('should show the toggle filter button', () => {
    const button: DebugElement = fixture.debugElement.query(By.css('.govuk-button.hmcts-button--secondary'));
    expect(button.nativeElement.innerText).toContain('Show work filter');
  });

  it('hides the filter and disables retry while booking locations are loading', () => {
    component.bookingLocationLookupFailed = true;
    component.bookingLocationRetryPending = true;
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.button-heading'))).toBeNull();
    expect(fixture.debugElement.query(By.css('#booking-location-retry')).nativeElement.disabled).toBe(true);
  });

  it('should set the persistence to be local storage if the  user is a judicial user', () => {
    expect(component.fieldsConfig.persistence).toBe('local');
  });

  it('should set booking locations', () => {
    mockRouter = TestBed.inject(Router);
    spyOn(mockRouter, 'getCurrentNavigation').and.returnValue({ extras: { state: { location: { ids: ['231596', '231596'] } } } });
    fixture = TestBed.createComponent(WrapperComponent);
    wrapper = fixture.componentInstance;
    component = wrapper.appComponentRef;
    expect(component.bookingLocations.length).toEqual(2);
  });

  it('should show types of work filter with all types of work filters selected', () => {
    expect(component.fieldsSettings.fields.length).toBe(3);
    const typesOfWorkSelectedFields = component.fieldsSettings.fields[2];
    expect(typesOfWorkSelectedFields.value.length).toBe(typesOfWork.length + 1);
  });

  xit('should store default locations from booking navigation', () => {
    component.bookingLocations = ['Location1'];
    locationService.getSpecificLocations.and.returnValue(['Location1']);
    component.ngOnInit();
    expect(component.defaultLocations).toBe(component.bookingLocations);
    expect(locationService.getSpecificLocations).toHaveBeenCalled();
  });

  it('should set allowTypesOfWorkFilter to true by default', () => {
    expect(component.allowTypesOfWorkFilter).toBe(true);
  });

  xit('should not get the base location as default location if not within region', () => {
    mockStore.pipe.and.returnValue(
      of({
        roleAssignmentInfo: [
          { jurisdiction: 'IA', roleType: 'ORGANISATION', substantive: 'y', region: '9', baseLocation: '123456' },
        ],
      })
    );
    component.ngOnInit();
    expect(component.defaultLocations).toEqual(['123456']);
    component.defaultLocations = [];
    mockStore.pipe.and.returnValue(
      of({
        roleAssignmentInfo: [
          { jurisdiction: 'IA', roleType: 'ORGANISATION', substantive: 'y', region: '1', baseLocation: '123456' },
        ],
      })
    );
    component.ngOnInit();
    expect(component.defaultLocations).toEqual([]);
  });

  // TODO - as this is integrated with the common-lib it seems as though a fix needs to happen
  // in the common lib GenericFilterComponent component to account for the
  // findLocationField not being present
  xit('should render filter with "Types of work" filter visible', fakeAsync(() => {
    component.onToggleFilter(true);
    fixture.detectChanges();
    tick(500);
    const typesOfWorkParentDivElem = fixture.debugElement.query(By.css('#types-of-work')).parent;
    const styles = getComputedStyle(typesOfWorkParentDivElem.nativeElement);
    const displayProp = styles.getPropertyValue('display');
    expect(displayProp).toEqual('block');
  }));

  // TODO - as this is integrated with the common-lib it seems as though a fix needs to happen
  // in the common lib GenericFilterComponent component to account for the
  // findLocationField not being present
  xit('should render filter with "Types of work" filter NOT visible', fakeAsync(() => {
    component.allowTypesOfWorkFilter = false;
    component.onToggleFilter(false);
    fixture.detectChanges();
    tick(500);
    const typesOfWorkParentDivElem = fixture.debugElement.query(By.css('#types-of-work')).parent;
    const styles = getComputedStyle(typesOfWorkParentDivElem.nativeElement);
    const displayProp = styles.getPropertyValue('display');
    expect(displayProp).toEqual('none');
  }));

  afterEach(() => {
    history.replaceState(originalHistoryState, '');
  });

  afterAll(() => {
    component.ngOnDestroy();
  });
});

describe('MyWorkFilterComponent booking handoff', () => {
  const filterId = MyWorkFilterComponent.FILTER_NAME;
  const london = { epimms_id: '20262', site_name: 'Central London County Court' };
  const aberdeen = { epimms_id: '219164', site_name: 'Aberdeen Tribunal Hearing Centre' };
  let component: MyWorkFilterComponent;
  let originalHistoryState: unknown;
  let sessionItems: Map<string, string>;
  let userDetails: {
    roleAssignmentInfo: Array<{
      jurisdiction: string;
      roleType: string;
      bookable?: boolean;
      substantive?: string;
      baseLocation?: string;
    }>;
  };
  let serviceNames: BehaviorSubject<typeof servicesMap>;
  let router: jasmine.SpyObj<Router>;
  let filterService: jasmine.SpyObj<FilterService>;
  let locationService: jasmine.SpyObj<LocationDataService>;
  let errorChanged: jasmine.Spy;

  beforeEach(() => {
    originalHistoryState = history.state;
    sessionItems = new Map();
    errorChanged = jasmine.createSpy('errorChanged');
    userDetails = { roleAssignmentInfo: [{ jurisdiction: 'IA', roleType: 'ORGANISATION', bookable: true }] };
    serviceNames = new BehaviorSubject(servicesMap);
    history.replaceState({}, '');
    router = jasmine.createSpyObj('Router', ['getCurrentNavigation', 'navigate'], { events: of(), url: '/work/my-work/list' });
    filterService = jasmine.createSpyObj('FilterService', ['get', 'persist', 'getStream'], {
      givenErrors: new BehaviorSubject(null),
    });
    filterService.getStream.and.returnValue(of(null));
    locationService = jasmine.createSpyObj('LocationDataService', ['getSpecificLocations']);
    locationService.getSpecificLocations.and.callFake(
      (ids) => of([london, aberdeen].filter((l) => ids?.includes(l.epimms_id))) as any
    );
  });

  function initialise(
    assignedTasks = of([]),
    actualFilterService: FilterService = filterService,
    persistence?: 'local' | 'session',
    supportedServices: Observable<string[]> = of(['IA']),
    readiness?: MyWorkFilterReadiness
  ): void {
    component = new MyWorkFilterComponent(
      { snapshot: { data: {} } } as ActivatedRoute,
      { path: () => '/work/my-work/list' } as AngularLocation,
      actualFilterService,
      locationService,
      router,
      { getUsersAssignedTasks: () => assignedTasks, currentTasks$: of([]) } as any,
      { getWASupportedJurisdictions: () => supportedServices } as WASupportedJurisdictionsService,
      { getTypesOfWork: () => of(typesOfWorkForBooking) } as TaskTypesService,
      {
        getItem: (key: string) =>
          ['regionLocations', 'bookableServices'].includes(key) ? '[]' : (sessionItems.get(key) ?? null),
        setItem: (key: string, value: string) => sessionItems.set(key, value),
        removeItem: (key: string) => sessionItems.delete(key),
      } as any,
      { pipe: () => of(userDetails) } as any,
      { getValue: () => serviceNames } as any,
      readiness
    );
    component.persistence = persistence;
    component.errorChanged.subscribe(errorChanged);
    component.ngOnInit();
  }

  const typesOfWorkForBooking = [{ key: 'hearing_work', label: 'Hearing work' }];

  [
    { ids: [london.epimms_id], newBooking: true, expected: [london] },
    { ids: [aberdeen.epimms_id], expected: [aberdeen] },
    { ids: [london.epimms_id, aberdeen.epimms_id], expected: [london, aberdeen] },
  ].forEach(({ ids, newBooking, expected }) => {
    it(`persists booking locations ${ids.join(', ')} when navigation has completed`, () => {
      router.getCurrentNavigation.and.returnValue(null);
      history.replaceState({ location: { ids }, newBooking, navigationId: 2 }, '');
      initialise();
      expect(locationService.getSpecificLocations).toHaveBeenCalledWith(ids, []);
      expect(filterService.persist).toHaveBeenCalledWith(
        jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'locations', value: expected }]) }),
        'session'
      );
    });
  });

  [
    { description: 'no selected booking locations', resolved: [] },
    { description: 'only some selected booking locations', resolved: [london] },
  ].forEach(({ description, resolved }) => {
    it(`does not persist ${description} and completes the handoff only after a successful reload`, () => {
      const savedSetting = { id: filterId, fields: [{ name: 'locations', value: [aberdeen] }] };
      filterService.get.and.returnValue(savedSetting);
      locationService.getSpecificLocations.and.returnValue(of(resolved) as any);
      history.replaceState({ location: { ids: [london.epimms_id, aberdeen.epimms_id] }, navigationId: 2 }, '');
      initialise();
      const handoffId = history.state.bookingHandoffId;
      const completionKey = `booking-filter-applied:${handoffId}`;
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.has(completionKey)).toBe(false);
      expect(filterService.get(filterId)).toEqual(savedSetting);
      expect(component.fieldsConfig.fields).toEqual([]);
      expect(component.error).toEqual(
        jasmine.objectContaining({
          description: 'We could not load all your booking locations. Try again.',
          fieldId: 'booking-location-retry',
        })
      );
      expect(errorChanged).toHaveBeenCalledWith(component.error);
      component.ngOnDestroy();

      locationService.getSpecificLocations.and.returnValue(of([london, aberdeen]) as any);
      initialise();
      expect(history.state.bookingHandoffId).toBe(handoffId);
      expect(filterService.persist).toHaveBeenCalledWith(
        jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'locations', value: [london, aberdeen] }]) }),
        'session'
      );
      expect(sessionItems.get(completionKey)).toBe('true');
      expect(component.error).toBeNull();
    });
  });

  [401, 403].forEach((status) => {
    it(`routes a booking location lookup ${status} to the not-authorised page`, () => {
      locationService.getSpecificLocations.and.returnValue(throwError(() => ({ status })));
      history.replaceState({ location: { ids: [london.epimms_id] } }, '');
      initialise();

      expect(router.navigate).toHaveBeenCalledWith(['/not-authorised']);
      expect(component.bookingLocationLookupFailed).toBe(false);
      expect(component.error).toBeNull();
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.has(`booking-filter-applied:${history.state.bookingHandoffId}`)).toBe(false);
    });

    it(`routes a booking location retry ${status} to the not-authorised page`, () => {
      locationService.getSpecificLocations.and.returnValues(
        of([]),
        throwError(() => ({ status }))
      );
      history.replaceState({ location: { ids: [london.epimms_id] } }, '');
      initialise();
      component.retryBookingLocations();

      expect(router.navigate).toHaveBeenCalledWith(['/not-authorised']);
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.has(`booking-filter-applied:${history.state.bookingHandoffId}`)).toBe(false);
    });

    it(`routes an assigned-tasks ${status} during booking retry to the not-authorised page`, () => {
      let calls = 0;
      const assignedTasks = defer(() => (++calls === 1 ? of([]) : throwError(() => ({ status }))));
      locationService.getSpecificLocations.and.returnValue(of([]));
      history.replaceState({ location: { ids: [london.epimms_id] } }, '');
      initialise(assignedTasks);
      expect(component.bookingLocationLookupFailed).toBe(true);

      component.retryBookingLocations();

      expect(router.navigate).toHaveBeenCalledWith(['/not-authorised']);
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.has(`booking-filter-applied:${history.state.bookingHandoffId}`)).toBe(false);
    });
  });

  [500, 503].forEach((status) => {
    it(`routes an assigned-tasks ${status} during booking retry to the service-down page`, () => {
      let calls = 0;
      const assignedTasks = defer(() => (++calls === 1 ? of([]) : throwError(() => ({ status }))));
      locationService.getSpecificLocations.and.returnValue(of([]));
      history.replaceState({ location: { ids: [london.epimms_id] } }, '');
      initialise(assignedTasks);
      expect(component.bookingLocationLookupFailed).toBe(true);

      component.retryBookingLocations();

      expect(router.navigate).toHaveBeenCalledWith(['/service-down']);
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.has(`booking-filter-applied:${history.state.bookingHandoffId}`)).toBe(false);
    });
  });

  it('keeps a booking location 503 retryable', () => {
    locationService.getSpecificLocations.and.returnValues(
      throwError(() => ({ status: 503 })),
      of([london]) as any
    );
    history.replaceState({ location: { ids: [london.epimms_id] } }, '');
    initialise();
    expect(component.bookingLocationLookupFailed).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();

    component.retryBookingLocations();

    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(filterService.persist).toHaveBeenCalledTimes(1);
  });

  [401, 503].forEach((status) => {
    it(`routes assigned-tasks ${status} on retry when a completed handoff gains a saved filter`, () => {
      const completionKey = 'booking-filter-applied:completed-handoff';
      sessionItems.set(completionKey, 'true');
      let calls = 0;
      const assignedTasks = defer(() => (++calls === 1 ? of([]) : throwError(() => ({ status }))));
      locationService.getSpecificLocations.and.returnValue(of([]));
      history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
      initialise(assignedTasks);
      expect(component.bookingLocationLookupFailed).toBe(true);
      filterService.get.and.returnValue({ id: filterId, fields: [{ name: 'locations', value: [aberdeen] }] });

      component.retryBookingLocations();

      expect(router.navigate).toHaveBeenCalledWith([status === 401 ? '/not-authorised' : '/service-down']);
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(sessionItems.get(completionKey)).toBe('true');
    });
  });

  it('retries an incomplete lookup without duplicating controls or losing the error to validation resets', () => {
    locationService.getSpecificLocations.and.returnValues(of([]), of([london]) as any, of([london, aberdeen]) as any);
    history.replaceState({ location: { ids: [london.epimms_id, aberdeen.epimms_id] } }, '');
    initialise();
    const completionKey = `booking-filter-applied:${history.state.bookingHandoffId}`;
    const lookupError = component.error;
    filterService.givenErrors.next(null);
    expect(component.error).toEqual(lookupError);

    component.retryBookingLocations();
    expect(component.bookingLocationLookupFailed).toBe(true);
    expect(filterService.persist).not.toHaveBeenCalled();
    expect(sessionItems.has(completionKey)).toBe(false);

    component.retryBookingLocations();
    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(component.error).toBeNull();
    expect(errorChanged).toHaveBeenCalledWith(null);
    expect(component.fieldsConfig.fields.map((field) => field.name)).toEqual(['services', 'locations', 'types-of-work']);
    expect(filterService.persist).toHaveBeenCalledTimes(1);
    expect(sessionItems.get(completionKey)).toBe('true');
    component.retryBookingLocations();
    expect(locationService.getSpecificLocations).toHaveBeenCalledTimes(3);
  });

  it('keeps the filter hidden and ignores another retry while the lookup is pending', () => {
    const pendingLocations = new Subject<any[]>();
    locationService.getSpecificLocations.and.returnValues(of([]), pendingLocations as any);
    history.replaceState({ location: { ids: [london.epimms_id] } }, '');
    initialise();

    component.retryBookingLocations();
    expect(component.bookingLocationLookupFailed).toBe(true);
    expect(component.fieldsConfig.fields).toEqual([]);
    component.retryBookingLocations();
    expect(locationService.getSpecificLocations).toHaveBeenCalledTimes(2);

    pendingLocations.next([london]);
    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(filterService.persist).toHaveBeenCalledTimes(1);
  });

  it('restores the retry error after a failed lookup and recovers on the next attempt', () => {
    const failedLocations = new Subject<any[]>();
    locationService.getSpecificLocations.and.returnValues(of([]), failedLocations as any, of([london]) as any);
    history.replaceState({ location: { ids: [london.epimms_id] } }, '');
    initialise();
    const completionKey = `booking-filter-applied:${history.state.bookingHandoffId}`;

    component.retryBookingLocations();
    failedLocations.error(new Error('Location service unavailable'));
    expect(component.bookingLocationLookupFailed).toBe(true);
    expect(component.error?.fieldId).toBe('booking-location-retry');
    expect(sessionItems.has(completionKey)).toBe(false);
    expect(filterService.persist).not.toHaveBeenCalled();

    component.retryBookingLocations();
    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(component.error).toBeNull();
    expect(filterService.persist).toHaveBeenCalledTimes(1);
    expect(sessionItems.get(completionKey)).toBe('true');
  });

  it('retries booking IDs when the saved filter disappears during initialization', () => {
    const assignedTasks = new ReplaySubject<[]>(1);
    filterService.get.and.returnValue({ id: filterId, fields: [{ name: 'locations', value: [aberdeen] }] });
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
    sessionItems.set('booking-filter-applied:completed-handoff', 'true');
    initialise(assignedTasks);

    filterService.get.and.returnValue(null);
    assignedTasks.next([]);
    expect(component.bookingLocationLookupFailed).toBe(true);
    component.retryBookingLocations();
    expect(locationService.getSpecificLocations).toHaveBeenCalledWith([london.epimms_id], []);
    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(filterService.persist).toHaveBeenCalledWith(
      jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'locations', value: [london] }]) }),
      'session'
    );
  });

  it('preserves a newer saved filter created while a completed handoff lookup is pending', () => {
    const pendingLocations = new Subject<any[]>();
    locationService.getSpecificLocations.and.returnValue(pendingLocations as any);
    filterService.get.and.returnValue(null);
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
    sessionItems.set('booking-filter-applied:completed-handoff', 'true');
    initialise();
    expect(locationService.getSpecificLocations).toHaveBeenCalledWith([london.epimms_id], []);

    const newerSetting = {
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
      ],
    };
    filterService.get.and.returnValue(newerSetting);
    pendingLocations.next([london]);

    expect(filterService.persist).toHaveBeenCalledOnceWith(newerSetting, 'memory');
    expect(filterService.get(filterId)).toBe(newerSetting);
  });

  it('publishes a newer same-owner local filter that appears during a completed handoff lookup', () => {
    const localBefore = localStorage.getItem(filterId);
    const sessionBefore = sessionStorage.getItem(filterId);
    const userBefore = sessionStorage.getItem('userDetails');
    const pendingLocations = new Subject<any[]>();
    const actualFilterService = new FilterService();
    const observed: unknown[] = [];
    const newerSetting = {
      id: filterId,
      ownerHash: 'test-owner',
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
        { name: 'types-of-work', value: ['hearing_work'] },
      ],
    };
    try {
      localStorage.removeItem(filterId);
      sessionStorage.removeItem(filterId);
      sessionStorage.setItem('userDetails', JSON.stringify({ filterOwnerHash: 'test-owner' }));
      locationService.getSpecificLocations.and.returnValue(pendingLocations as any);
      history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
      sessionItems.set('booking-filter-applied:completed-handoff', 'true');
      const streamSubscription = actualFilterService.getStream(filterId).subscribe((value) => observed.push(value));
      expect(observed).toEqual([null]);
      initialise(undefined, actualFilterService, 'local');

      localStorage.setItem(filterId, JSON.stringify(newerSetting));
      const localWrite = spyOn(localStorage, 'setItem').and.callThrough();
      pendingLocations.next([london]);

      expect(actualFilterService.get(filterId)).toEqual(newerSetting);
      expect(JSON.parse(localStorage.getItem(filterId)!)).toEqual(newerSetting);
      expect(observed[observed.length - 1]).toEqual(newerSetting);
      expect(localWrite).not.toHaveBeenCalled();
      streamSubscription.unsubscribe();
    } finally {
      component?.ngOnDestroy();
      for (const [storage, key, value] of [
        [localStorage, filterId, localBefore],
        [sessionStorage, filterId, sessionBefore],
        [sessionStorage, 'userDetails', userBefore],
      ] as [Storage, string, string | null][]) {
        if (value === null) {
          storage.removeItem(key);
        } else {
          storage.setItem(key, value);
        }
      }
    }
  });

  it('preserves a newer saved filter when a completed handoff lookup fails and is retried', () => {
    const pendingLocations = new Subject<any[]>();
    locationService.getSpecificLocations.and.returnValues(pendingLocations as any, of([]));
    filterService.get.and.returnValue(null);
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
    sessionItems.set('booking-filter-applied:completed-handoff', 'true');
    initialise();
    expect(locationService.getSpecificLocations).toHaveBeenCalledWith([london.epimms_id], []);

    const newerSetting = {
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
      ],
    };
    filterService.get.and.returnValue(newerSetting);
    pendingLocations.error(new Error('Location service unavailable'));
    expect(component.bookingLocationLookupFailed).toBe(true);
    component.retryBookingLocations();

    expect(locationService.getSpecificLocations.calls.mostRecent().args).toEqual([null, []]);
    expect(component.bookingLocationLookupFailed).toBe(false);
    expect(filterService.persist).toHaveBeenCalledOnceWith(newerSetting, 'memory');
    expect(filterService.get(filterId)).toBe(newerSetting);
  });

  it('uses the active navigation instead of an earlier history entry', () => {
    history.replaceState({ location: { ids: [aberdeen.epimms_id] } }, '');
    router.getCurrentNavigation.and.returnValue({ extras: { state: { location: { ids: [london.epimms_id] } } } } as any);
    initialise();
    expect(component.defaultLocations).toEqual([london.epimms_id]);
  });

  it('preserves saved filters on an ordinary visit to My Work', () => {
    const savedSetting = {
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
        { name: 'types-of-work', value: ['hearing_work'] },
      ],
    };
    filterService.get.and.returnValue(savedSetting);
    initialise();
    expect(filterService.persist).not.toHaveBeenCalled();
    expect(filterService.get(filterId)).toEqual(savedSetting);
  });

  [
    { saved: ['services_all', 'IA', 'SSCS'], expected: ['IA'] },
    { saved: ['SSCS'], expected: ['services_all', 'CIVIL', 'IA'] },
  ].forEach(({ saved, expected }) => {
    it(`restores ${saved.join(', ')} after eligibility resolves, even while the badge lookup is pending`, () => {
      const services = new Subject<string[]>();
      const readiness = jasmine.createSpyObj<MyWorkFilterReadiness>('readiness', ['finish']);
      userDetails.roleAssignmentInfo.push({ jurisdiction: 'CIVIL', roleType: 'ORGANISATION', bookable: false });
      const otherFields = [
        { name: 'locations', value: [aberdeen] },
        { name: 'types-of-work', value: ['hearing_work'] },
      ];
      const savedSetting = { id: filterId, fields: [{ name: 'services', value: saved }, ...otherFields] };
      filterService.get.and.returnValue(savedSetting);

      initialise(NEVER, filterService, 'local', services, readiness);
      expect(filterService.persist).not.toHaveBeenCalled();
      expect(readiness.finish).not.toHaveBeenCalled();

      services.next(['IA', 'CIVIL']);
      expect(filterService.persist).toHaveBeenCalledOnceWith(
        { id: filterId, fields: [{ name: 'services', value: expected }, ...otherFields] },
        'memory'
      );
      expect(filterService.persist).toHaveBeenCalledBefore(readiness.finish);
      expect(readiness.finish).toHaveBeenCalledOnceWith(true);
      expect(savedSetting.fields[0].value).toEqual(saved);
      expect(component.filterOptionsReady).toBeFalse();
    });
  });

  it('waits for the initial defaults when there is no saved filter', () => {
    const assignedTasks = new Subject<Task[]>();
    const readiness = jasmine.createSpyObj<MyWorkFilterReadiness>('readiness', ['finish']);
    filterService.get.and.returnValue(null);
    filterService.persist.and.callFake((setting) => filterService.get.and.returnValue(setting));

    initialise(assignedTasks, filterService, 'local', of(['IA']), readiness);
    expect(readiness.finish).not.toHaveBeenCalled();

    assignedTasks.next([]);
    expect(filterService.persist).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'services', value: ['services_all', 'IA'] }]) }),
      'local'
    );
    expect(filterService.persist).toHaveBeenCalledBefore(readiness.finish);
    expect(readiness.finish).toHaveBeenCalledOnceWith(true);
  });

  it('publishes the initial filter when the assigned-task count is unavailable on an ordinary visit', () => {
    const readiness = jasmine.createSpyObj<MyWorkFilterReadiness>('readiness', ['finish']);
    filterService.get.and.returnValue(null);
    filterService.persist.and.callFake((setting) => filterService.get.and.returnValue(setting));

    initialise(
      throwError(() => ({ status: 400 })),
      filterService,
      'local',
      of(['IA']),
      readiness
    );

    expect(filterService.persist).toHaveBeenCalledBefore(readiness.finish);
    expect(readiness.finish).toHaveBeenCalledOnceWith(true);
    expect(component.filterOptionsReady).toBeTrue();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('blocks My Work list searches when no services are enabled', () => {
    const readiness = jasmine.createSpyObj<MyWorkFilterReadiness>('readiness', ['finish']);
    filterService.get.and.returnValue({ id: filterId, fields: [{ name: 'services', value: ['SSCS'] }] });

    initialise(NEVER, filterService, 'local', of([]), readiness);

    expect(readiness.finish).toHaveBeenCalledOnceWith(false);
    expect(filterService.persist).not.toHaveBeenCalled();
  });

  it('uses the saved filter if an ancillary lookup fails after the booking handoff completed', () => {
    const readiness = jasmine.createSpyObj<MyWorkFilterReadiness>('readiness', ['finish']);
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'completed-handoff' }, '');
    sessionItems.set('booking-filter-applied:completed-handoff', 'true');
    filterService.get.and.returnValue({
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
      ],
    });

    initialise(
      throwError(() => ({ status: 503 })),
      filterService,
      'local',
      of(['IA']),
      readiness
    );

    expect(readiness.finish).toHaveBeenCalledOnceWith(true);
    expect(filterService.persist).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('initialises controls and defaults only once when service names emit again', () => {
    history.replaceState({ location: { ids: [london.epimms_id] } }, '');
    initialise();
    serviceNames.next({ ...servicesMap });
    expect(component.fieldsConfig.fields.map((field) => field.name)).toEqual(['services', 'locations', 'types-of-work']);
    expect(filterService.persist).toHaveBeenCalledTimes(1);
  });

  it('consumes the booking handoff so later saved filter changes survive a reload', () => {
    history.replaceState({ location: { ids: [london.epimms_id] }, navigationId: 2, newBooking: true }, '');
    initialise();
    expect(history.state).toEqual({
      location: { ids: [london.epimms_id] },
      navigationId: 2,
      newBooking: true,
      bookingHandoffId: jasmine.any(String),
    });
    component.ngOnDestroy();
    filterService.get.and.returnValue({ id: filterId, fields: [{ name: 'locations', value: [aberdeen] }] });
    filterService.persist.calls.reset();
    const removeItem = spyOn(localStorage, 'removeItem');
    initialise();
    expect(removeItem).not.toHaveBeenCalledWith(filterId);
    expect(component.bookingLocations).toEqual([london.epimms_id]);
    expect(filterService.persist).toHaveBeenCalledOnceWith(
      {
        id: filterId,
        fields: [
          { name: 'locations', value: [aberdeen] },
          { name: 'services', value: ['services_all', 'IA'] },
        ],
      },
      'memory'
    );
  });

  it('tracks completion for the originating entry when pending requests finish after a tab change', () => {
    const assignedTasks = new Subject<[]>();
    history.replaceState({ location: { ids: [london.epimms_id] }, navigationId: 2 }, '');
    initialise(assignedTasks);
    const bookingEntry = history.state;
    const completionKey = `booking-filter-applied:${bookingEntry.bookingHandoffId}`;
    expect(bookingEntry.bookingHandoffId).toEqual(jasmine.any(String));
    expect(sessionItems.has(completionKey)).toBe(false);
    expect(filterService.persist).not.toHaveBeenCalled();

    // The shared filter stays mounted when switching to Available tasks.
    history.replaceState({ navigationId: 3 }, '');
    assignedTasks.next([]);
    expect(sessionItems.get(completionKey)).toBe('true');
    expect(history.state).toEqual({ navigationId: 3 });
    expect(filterService.persist).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();

    // Returning to and reloading the original entry must retain later filter edits.
    history.replaceState(bookingEntry, '');
    filterService.get.and.returnValue({
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [aberdeen] },
      ],
    });
    filterService.persist.calls.reset();
    initialise();
    expect(filterService.persist).not.toHaveBeenCalled();
  });

  it('retries booking defaults on reload if initialization never persisted a filter', () => {
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'previous-handoff' }, '');
    sessionItems.set('booking-filter-applied:previous-handoff', 'true');
    initialise();
    expect(component.defaultLocations).toEqual([london.epimms_id]);
    expect(filterService.persist).toHaveBeenCalled();
  });

  it('retries an interrupted booking handoff even when an older saved filter exists', () => {
    const savedSetting = { id: filterId, fields: [{ name: 'locations', value: [aberdeen] }] };
    filterService.get.and.returnValue(savedSetting);
    history.replaceState({ location: { ids: [london.epimms_id] }, navigationId: 2 }, '');
    initialise(new Subject<[]>());
    expect(filterService.persist).not.toHaveBeenCalled();
    component.ngOnDestroy();

    initialise();
    expect(component.defaultLocations).toEqual([london.epimms_id]);
    expect(filterService.persist).toHaveBeenCalledWith(
      jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'locations', value: [london] }]) }),
      'session'
    );
  });

  it('preserves an empty saved location and edited services and work types despite an eligible base location', () => {
    const savedSetting = {
      id: filterId,
      fields: [
        { name: 'services', value: ['IA'] },
        { name: 'locations', value: [] },
        { name: 'types-of-work', value: ['hearing_work'] },
      ],
    };
    const original = JSON.parse(JSON.stringify(savedSetting));
    filterService.get.and.returnValue(savedSetting);
    userDetails = {
      roleAssignmentInfo: [
        {
          jurisdiction: 'IA',
          roleType: 'ORGANISATION',
          substantive: 'Y',
          baseLocation: aberdeen.epimms_id,
        },
      ],
    };
    initialise();
    expect(component.defaultLocations).toBeNull();
    expect(filterService.persist).not.toHaveBeenCalled();
    expect(savedSetting).toEqual(original);
  });

  it('marks completion only after the booking filter has been persisted', () => {
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'persist-order' }, '');
    const completionKey = 'booking-filter-applied:persist-order';
    filterService.persist.and.callFake(() => expect(sessionItems.has(completionKey)).toBe(false));
    initialise();
    expect(filterService.persist).toHaveBeenCalledTimes(1);
    expect(sessionItems.get(completionKey)).toBe('true');
  });

  it('does not mark completion if saving the booking filter fails', () => {
    history.replaceState({ location: { ids: [london.epimms_id] }, bookingHandoffId: 'failed-persistence' }, '');
    initialise(new Subject<[]>());
    filterService.persist.and.throwError('Storage unavailable');
    expect(() => component['persistFirstSetting']()).toThrowError('Storage unavailable');
    expect(sessionItems.has('booking-filter-applied:failed-persistence')).toBe(false);
  });

  it('still creates base-location defaults when there is no saved filter', () => {
    userDetails = {
      roleAssignmentInfo: [
        {
          jurisdiction: 'IA',
          roleType: 'ORGANISATION',
          substantive: 'Y',
          baseLocation: aberdeen.epimms_id,
        },
      ],
    };
    initialise();
    expect(component.defaultLocations).toEqual([aberdeen.epimms_id]);
    expect(filterService.persist).toHaveBeenCalledWith(
      jasmine.objectContaining({ fields: jasmine.arrayContaining([{ name: 'locations', value: [aberdeen] }]) }),
      'session'
    );
  });

  it('retains the single-location history handoff', () => {
    history.replaceState({ location: { id: aberdeen.epimms_id } }, '');
    initialise();
    expect(component.defaultLocations).toEqual([aberdeen.epimms_id]);
  });

  afterEach(() => {
    component?.ngOnDestroy();
    history.replaceState(originalHistoryState, '');
  });
});
