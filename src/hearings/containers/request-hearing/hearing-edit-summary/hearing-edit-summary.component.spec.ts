import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { LoadingService } from '@hmcts/ccd-case-ui-toolkit';
import { FeatureToggleService } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { provideMockStore } from '@ngrx/store/testing';
import * as _ from 'lodash';
import { of } from 'rxjs';
import { cold } from 'jasmine-marbles';
import { HearingsUtils } from '../../../utils/hearings.utils';
import { caseFlagsRefData, initialState } from '../../../hearing.test.data';
import { EditHearingChangeConfig } from '../../../models/editHearingChangeConfig.model';
import { HearingConditions } from '../../../models/hearingConditions';
import {
  ACTION,
  CategoryType,
  DOW,
  DOWUnavailabilityType,
  Mode,
  PartyType,
  UnavailabilityType,
  HearingChannelEnum,
} from '../../../models/hearings.enum';
import { PropertiesUpdatedOnPageVisit } from '../../../models/hearingsUpdateMode.enum';
import { LocationByEpimmsModel } from '../../../models/location.model';
import { PartyDetailsModel } from '../../../models/partyDetails.model';
import { HearingsFeatureService } from '../../../services/hearings-feature.service';
import { HearingsService } from '../../../services/hearings.service';
import { LocationsDataService } from '../../../services/locations-data.service';
import * as fromHearingStore from '../../../store';
import { HearingEditSummaryComponent } from './hearing-edit-summary.component';
import { CaseReferencePipe } from 'src/hearings/pipes/case-reference.pipe';
import { ServiceHearingValuesModel } from '../../../models/serviceHearingValues.model';
import { HearingRequestMainModel } from '../../../models/hearingRequestMain.model';

describe('HearingEditSummaryComponent', () => {
  let component: HearingEditSummaryComponent;
  let fixture: ComponentFixture<HearingEditSummaryComponent>;
  let store: any;
  let hearingsService: HearingsService;

  const routeMock = {
    snapshot: {
      data: {
        caseFlags: caseFlagsRefData,
      },
    },
    fragment: of('point-to-me'),
  };
  const routerMock = jasmine.createSpyObj('Router', ['navigate', 'navigateByUrl']);
  const mockedHttpClient = jasmine.createSpyObj('HttpClient', ['get', 'post']);
  const locationsDataService = new LocationsDataService(mockedHttpClient);
  const mockFeatureToggleService = jasmine.createSpyObj('FeatureToggleService', ['isEnabled']);
  const hearingsFeatureServiceMock = jasmine.createSpyObj('FeatureServiceMock', ['isFeatureEnabled', 'hearingAmendmentsEnabled']);

  const locations: LocationByEpimmsModel[] = [
    {
      epimms_id: '196538',
      site_name: 'Liverpool Social Security and Child Support Tribunal',
      court_name: 'LIVERPOOL SOCIAL SECURITY AND CHILD SUPPORT TRIBUNAL',
      open_for_public: 'YES',
      region_id: '5',
      region: 'North West',
      cluster_id: '3',
      cluster_name: 'Cheshire and Merseyside',
      court_status: 'Open',
      court_open_date: null,
      closed_date: null,
      postcode: 'L2 5UZ',
      court_address: 'PRUDENTIAL BUILDING, 36 DALE STREET, LIVERPOOL',
      phone_number: '',
      court_location_code: '',
      dx_address: '',
      welsh_site_name: '',
      welsh_court_address: '',
      venue_name: 'Liverpool',
      is_case_management_location: 'Y',
      is_hearing_location: 'Y',
    },
  ];

  const categories = [
    {
      categoryType: CategoryType.CaseType,
      categoryValue: 'BBA3-003',
    },
    {
      categoryType: CategoryType.CaseSubType,
      categoryValue: 'BBA3-002CC',
      categoryParent: 'BBA3-003',
    },
    {
      categoryType: CategoryType.CaseSubType,
      categoryValue: 'BBA3-002GC',
      categoryParent: 'BBA3-003',
    },
    {
      categoryType: CategoryType.CaseSubType,
      categoryValue: 'BBA3-002RC',
      categoryParent: 'BBA3-003',
    },
  ];

  beforeEach(() => {
    hearingsService = new HearingsService(mockedHttpClient);
    TestBed.configureTestingModule({
      imports: [],
      declarations: [HearingEditSummaryComponent, CaseReferencePipe],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        provideMockStore({ initialState: _.cloneDeep(initialState) }),
        LoadingService,
        {
          provide: HearingsService,
          useValue: hearingsService,
        },
        {
          provide: LocationsDataService,
          useValue: locationsDataService,
        },
        {
          provide: FeatureToggleService,
          useValue: mockFeatureToggleService,
        },
        {
          provide: Router,
          useValue: routerMock,
        },
        {
          provide: ActivatedRoute,
          useValue: routeMock,
        },
        {
          provide: HearingsFeatureService,
          useValue: hearingsFeatureServiceMock,
        },
      ],
    }).compileComponents();

    store = TestBed.inject(Store);
    mockFeatureToggleService.isEnabled.and.returnValue(of(true));
    hearingsFeatureServiceMock.isFeatureEnabled.and.returnValue(of(true));
    hearingsFeatureServiceMock.hearingAmendmentsEnabled.and.returnValue(of(true));
    spyOn(locationsDataService, 'getLocationById').and.returnValue(of(locations));
    const injectedHearingsService = TestBed.inject(HearingsService);
    injectedHearingsService.propertiesUpdatedAutomatically = {
      withinPage: {},
      pageless: {},
    };
    fixture = TestBed.createComponent(HearingEditSummaryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should unsubscribe', () => {
    component.hearingStateSub = of().subscribe();
    component.hearingValuesSubscription = of().subscribe();
    component.featureToggleServiceSubscription = of().subscribe();
    spyOn(component.hearingStateSub, 'unsubscribe').and.callThrough();
    spyOn(component.hearingValuesSubscription, 'unsubscribe').and.callThrough();
    spyOn(component.featureToggleServiceSubscription, 'unsubscribe').and.callThrough();
    component.ngOnDestroy();
    expect(component.hearingStateSub.unsubscribe).toHaveBeenCalled();
    expect(component.hearingValuesSubscription.unsubscribe).toHaveBeenCalled();
    expect(component.featureToggleServiceSubscription.unsubscribe).toHaveBeenCalled();
  });

  it('should focus on the element', () => {
    spyOn(component, 'fragmentFocus');
    component.ngAfterViewInit();
    expect(component.fragmentFocus).toHaveBeenCalled();
  });

  it('should save hearing condition and navigate to change link', () => {
    const storeDispatchSpy = spyOn(store, 'dispatch');
    const hearingCondition: HearingConditions = {
      fragmentId: 'point-to-me',
      mode: Mode.VIEW_EDIT,
      isHearingAmendmentsEnabled: true,
    };
    const editHearingChangeConfig: EditHearingChangeConfig = {
      fragmentId: 'point-to-me',
      changeLink: 'hearing/request/venue',
    };
    component.onChange(editHearingChangeConfig);
    expect(storeDispatchSpy).toHaveBeenCalledWith(new fromHearingStore.SaveHearingConditions(hearingCondition));
    expect(routerMock.navigateByUrl).toHaveBeenCalledWith('hearing/request/venue');
  });

  it('should set propertiesUpdatedOnPageVisit', () => {
    spyOn(store, 'select').and.returnValue(of(initialState.hearings.hearingValues));
    component.serviceHearingValuesModel = initialState.hearings.hearingValues.serviceHearingValuesModel;
    component.ngOnInit();
    const expectedResult: PropertiesUpdatedOnPageVisit = {
      hearingId: '1000000',
      caseFlags: initialState.hearings.hearingValues.serviceHearingValuesModel.caseFlags,
      parties: initialState.hearings.hearingValues.serviceHearingValuesModel.parties,
      hearingWindow: initialState.hearings.hearingValues.serviceHearingValuesModel.hearingWindow,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: true,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: true,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: true,
      },
    };
    expect(hearingsService.propertiesUpdatedOnPageVisit).toEqual(expectedResult);
  });

  it('should set hearingRequestForSubmitValid to false on initialising page.', () => {
    component.ngOnInit();
    expect(hearingsService.hearingRequestForSubmitValid).toEqual(false);
  });

  it('should return reasonableAdjustmentChangesRequired and partyDetailsChangesRequired as true if interpreter language changed', () => {
    const partiesSHV: PartyDetailsModel[] = [
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Smith',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0042'],
          interpreterLanguage: 'spa',
        },
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    const partiesHMC: PartyDetailsModel[] = [
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Smith',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0042'],
        },
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };
    component.ngOnInit();
    const expectedResult: PropertiesUpdatedOnPageVisit = {
      hearingId: '1000000',
      caseFlags: initialState.hearings.hearingValues.serviceHearingValuesModel.caseFlags,
      parties: initialState.hearings.hearingValues.serviceHearingValuesModel.parties,
      hearingWindow: initialState.hearings.hearingValues.serviceHearingValuesModel.hearingWindow,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: true,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: true,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: true,
      },
    };
    expect(hearingsService.propertiesUpdatedOnPageVisit).toEqual(expectedResult);
  });

  it('should set the pagesToDispaly', () => {
    const sectionsToDisplay = [
      'hearing-requirements',
      'hearing-facilities',
      'hearing-stage',
      'hearing-attendance',
      'hearing-venue',
      'hearing-welsh',
      'hearing-judge',
      'hearing-panel',
      'hearing-timing',
      'hearing-link',
      'hearing-additional-instructions',
    ];
    component.ngOnInit();
    expect(component.sectionsToDisplay).toEqual(sectionsToDisplay);
  });

  it('should set reasonableAdjustmentChangesRequired to false if hearing requirements is not present in the screen flow', () => {
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      screenFlow: [
        {
          screenName: 'hearing-facilities',
          navigation: [
            {
              resultValue: 'hearing-stage',
            },
          ],
        },
        {
          screenName: 'hearing-stage',
          navigation: [
            {
              resultValue: 'hearing-attendance',
            },
          ],
        },
        {
          screenName: 'hearing-additional-instructions',
          navigation: [
            {
              resultValue: 'hearing-create-edit-summary',
            },
          ],
        },
      ],
    };
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired).toEqual(false);
  });

  it('should set hearingWindowChangesRequired to false if hearingWindowChangesConfirmed', () => {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesConfirmed: false,
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesConfirmed: false,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        hearingWindowChangesConfirmed: true,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesRequired).toEqual(false);
  });

  it('should set hearingWindowChangesRequired to false if no hearing window', () => {
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.hearingRequestMainModel.hearingDetails.hearingWindow = null;
    component.serviceHearingValuesModel.hearingWindow = null;
    component.hearingRequestMainModel.hearingDetails.duration = null;
    component.serviceHearingValuesModel.duration = null;
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesRequired).toEqual(false);
  });

  it('should set partyDetailsChangesRequired to false if partyDetailsChangesConfirmed', () => {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesConfirmed: false,
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesConfirmed: false,
        participantAttendanceChangesRequired: false,
        participantAttendanceChangesConfirmed: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        hearingWindowChangesConfirmed: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(false);
  });

  it('should set reasonableAdjustmentChangesRequired to false if reasonable adjustments changes confirmed', () => {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesConfirmed: true,
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesConfirmed: true,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: true,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired).toEqual(false);
  });

  it('should set nonReasonableAdjustmentChangesRequired to false if hearing facilities is not present in the screen flow', () => {
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      screenFlow: [
        {
          screenName: 'hearing-stage',
          navigation: [
            {
              resultValue: 'hearing-attendance',
            },
          ],
        },
        {
          screenName: 'hearing-additional-instructions',
          navigation: [
            {
              resultValue: 'hearing-create-edit-summary',
            },
          ],
        },
      ],
      facilitiesRequired: ['immigrationDetentionCentre', 'inCameraCourt'],
    };
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.nonReasonableAdjustmentChangesRequired).toEqual(false);
  });

  it('should set hearingFacilitiesChangesRequired to be true if caseAdditionalSecurityFlag differs', () => {
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      caseAdditionalSecurityFlag: true,
      screenFlow: [
        {
          screenName: 'hearing-facilities',
          navigation: [
            {
              resultValue: 'hearing-attendance',
            },
          ],
        },
      ],
      facilitiesRequired: ['immigrationDetentionCentre', 'inCameraCourt'],
    };
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesRequired).toEqual(true);
  });

  it('should pageVisitNonReasonableAdjustmentChangeExists return false if non-reasonable adjustment changes already confirmed', () => {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesConfirmed: true,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.nonReasonableAdjustmentChangesRequired).toEqual(false);
  });

  it('should set the hearingWindowChangesRequired to true', () => {
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.hearingRequestMainModel.hearingDetails.hearingWindow = {
      firstDateTimeMustBe: '2024-02-01T10:00:00',
    };
    component.serviceHearingValuesModel.parties[0].unavailabilityRanges = [
      {
        unavailableFromDate: '2024-05-01T10:00:00',
        unavailableToDate: '2024-05-14T10:00:00',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
    ];
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesRequired).toEqual(true);
  });

  it('should remove nulls and order unavailability ranges to consistent order, values differ', () => {
    component.hearingRequestToCompareMainModel = _.cloneDeep(
      initialState.hearings.hearingRequestToCompare.hearingRequestMainModel
    );
    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    component.serviceHearingValuesModel.parties = [
      {
        partyID: 'P1',
        partyName: 'Jane Smith',
        partyType: PartyType.IND,
        partyRole: 'New appellant',
        individualDetails: {
          title: 'Miss',
          firstName: 'Jane',
          lastName: 'Smith',
          reasonableAdjustments: null,
          interpreterLanguage: 'PF0015',
          preferredHearingChannel: 'byVideo',
          relatedParties: null,
          custodyStatus: 'New custody status',
          vulnerableFlag: true,
          vulnerabilityDetails: 'New vulnerability details',
          hearingChannelEmail: ['New email'],
          hearingChannelPhone: ['New Phone'],
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2024-01-01T10:00:00',
            unavailableToDate: '2024-01-14T10:00:00',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-03-01T10:00:00',
            unavailableToDate: '2024-03-14T10:00:00',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-03-01T10:00:00',
            unavailableToDate: '2024-03-12T10:00:00',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-02-01T10:00:00',
            unavailableToDate: '2024-02-14T10:00:00',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    component.hearingRequestToCompareMainModel.partyDetails[0].unavailabilityRanges = [
      {
        unavailableFromDate: '2024-02-01T10:00:00',
        unavailableToDate: '2024-02-14T10:00:00',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
      {
        unavailableFromDate: '2024-03-01T10:00:00',
        unavailableToDate: '2024-03-14T10:00:00',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
      null,
      {
        unavailableFromDate: '2024-01-01T10:00:00',
        unavailableToDate: '2024-01-14T10:00:00',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
    ];
    component.ngOnInit();
    expect(component.hasHearingRequestPartiesUnavailableDatesChanged()).toEqual(true);
  });

  it('should remove nulls and order unavailability ranges to consistent order, values the same', () => {
    component.hearingRequestToCompareMainModel = _.cloneDeep(
      initialState.hearings.hearingRequestToCompare.hearingRequestMainModel
    );
    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    component.serviceHearingValuesModel.parties = [
      {
        partyID: 'P1',
        partyName: 'Jane Smith',
        partyType: PartyType.IND,
        partyRole: 'New appellant',
        individualDetails: {
          title: 'Miss',
          firstName: 'Jane',
          lastName: 'Smith',
          reasonableAdjustments: null,
          interpreterLanguage: 'PF0015',
          preferredHearingChannel: 'byVideo',
          relatedParties: null,
          custodyStatus: 'New custody status',
          vulnerableFlag: true,
          vulnerabilityDetails: 'New vulnerability details',
          hearingChannelEmail: ['New email'],
          hearingChannelPhone: ['New Phone'],
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2024-01-01T10:00:00.000Z',
            unavailableToDate: '2024-01-14T10:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-03-01T10:00:00.000Z',
            unavailableToDate: '2024-03-14T10:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-03-01T10:00:00.000Z',
            unavailableToDate: '2024-03-12T10:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2024-02-01T10:00:00.000Z',
            unavailableToDate: '2024-02-14T10:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
          {
            unavailableFromDate: '2021-12-20T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    component.hearingRequestToCompareMainModel.partyDetails[0].unavailabilityRanges = [
      {
        unavailableFromDate: '2024-02-01T10:00:00.000Z',
        unavailableToDate: '2024-02-14T10:00:00.000Z',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
      {
        unavailableFromDate: '2024-03-01T10:00:00.000Z',
        unavailableToDate: '2024-03-14T10:00:00.000Z',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
      null,
      {
        unavailableFromDate: '2024-01-01T10:00:00.000Z',
        unavailableToDate: '2024-01-14T10:00:00.000Z',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
      undefined,
      {
        unavailableFromDate: '2024-03-01T10:00:00.000Z',
        unavailableToDate: '2024-03-12T10:00:00.000Z',
        unavailabilityType: UnavailabilityType.ALL_DAY,
      },
    ];
    component.ngOnInit();
    expect(component.hasHearingRequestPartiesUnavailableDatesChanged()).toEqual(false);
  });

  it('should set the hearingWindowChangesRequired to false', () => {
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.hearingRequestMainModel.hearingDetails.hearingWindow = _.cloneDeep(
      component.serviceHearingValuesModel.hearingWindow
    );
    component.serviceHearingValuesModel.parties = _.cloneDeep(component.hearingRequestToCompareMainModel.partyDetails);
    component.serviceHearingValuesModel.duration = component.hearingRequestMainModel.hearingDetails.duration;
    component.serviceHearingValuesModel.hearingPriorityType =
      component.hearingRequestMainModel.hearingDetails.hearingPriorityType;
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesRequired).toEqual(false);
  });

  it('should update case details automatically while preserving the stored case link until submission', () => {
    component.hearingRequestMainModel.caseDetails.caseDeepLink = 'https://example.com/old-case-link';
    component.serviceHearingValuesModel.caseDeepLink = 'https://example.com/updated-case-link';
    component.serviceHearingValuesModel.hmctsInternalCaseName = 'New hmcts case name from service hearings';
    component.serviceHearingValuesModel.publicCaseName = 'New public case name from service hearings';
    component.serviceHearingValuesModel.caseManagementLocationCode = 'New location code';
    component.serviceHearingValuesModel.caseInterpreterRequiredFlag = true;
    component.serviceHearingValuesModel.caserestrictedFlag = true;
    component.serviceHearingValuesModel.caseCategories = categories;
    const storeDispatchSpy = spyOn(store, 'dispatch');
    component.ngOnInit();
    const expectedResult = { ...component.hearingRequestMainModel.caseDetails };
    expectedResult.caseDeepLink = 'https://example.com/old-case-link';
    expectedResult.hmctsInternalCaseName = 'New hmcts case name from service hearings';
    expectedResult.publicCaseName = 'New public case name from service hearings';
    expectedResult.caseManagementLocationCode = 'New location code';
    expectedResult.caseInterpreterRequiredFlag = true;
    expectedResult.caserestrictedFlag = true;
    expectedResult.caseCategories = [...categories];
    expect(component.hearingRequestMainModel.caseDetails).toEqual(expectedResult);
    expect(storeDispatchSpy).toHaveBeenCalledWith(
      new fromHearingStore.UpdateHearingRequest(component.hearingRequestMainModel, component.hearingCondition)
    );
    storeDispatchSpy.calls.reset();
  });

  it('should update the hearing details properties automatically setPropertiesUpdatedAutomatically', () => {
    component.serviceHearingValuesModel.privateHearingRequiredFlag = true;
    const storeDispatchSpy = spyOn(store, 'dispatch');
    component.ngOnInit();
    const expectedResult = { ...component.hearingRequestMainModel.hearingDetails };
    expectedResult.privateHearingRequiredFlag = true;
    expect(component.hearingRequestMainModel.hearingDetails).toEqual(expectedResult);
    expect(storeDispatchSpy).toHaveBeenCalledWith(
      new fromHearingStore.UpdateHearingRequest(component.hearingRequestMainModel, component.hearingCondition)
    );
    storeDispatchSpy.calls.reset();
  });

  it('should update the party details properties automatically setPropertiesUpdatedAutomatically', () => {
    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    component.serviceHearingValuesModel.parties = [
      {
        partyID: 'P1',
        partyName: 'Jane Smith',
        partyType: PartyType.IND,
        partyRole: 'New appellant',
        individualDetails: {
          title: 'Miss',
          firstName: 'Jane',
          lastName: 'Smith',
          reasonableAdjustments: ['RA0042', 'RA0053', 'RA0013', 'RA0016', 'RA0042', 'RA0009'],
          interpreterLanguage: 'PF0015',
          preferredHearingChannel: 'byVideo',
          relatedParties: [
            {
              relatedPartyID: 'New party Id',
              relationshipType: 'new releationship type',
            },
          ],
          custodyStatus: 'New custody status',
          vulnerableFlag: true,
          vulnerabilityDetails: 'New vulnerability details',
          hearingChannelEmail: ['New email'],
          hearingChannelPhone: ['New Phone'],
          otherReasonableAdjustmentDetails: 'other reasonable adjustments',
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    component.serviceHearingValuesModel.hearingInWelshFlag = true;
    const storeDispatchSpy = spyOn(store, 'dispatch');
    component.ngOnInit();
    const expectedResult = [
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'New appellant',
        individualDetails: {
          title: 'Miss',
          firstName: 'Jane',
          lastName: 'Smith',
          reasonableAdjustments: ['RA0042', 'RA0053', 'RA0013', 'RA0016', 'RA0042'],
          interpreterLanguage: 'spa',
          preferredHearingChannel: 'inPerson',
          relatedParties: [
            {
              relatedPartyID: 'New party Id',
              relationshipType: 'new releationship type',
            },
          ],
          custodyStatus: 'New custody status',
          vulnerableFlag: true,
          vulnerabilityDetails: 'New vulnerability details',
          hearingChannelEmail: ['New email'],
          hearingChannelPhone: ['New Phone'],
          otherReasonableAdjustmentDetails: 'other reasonable adjustments',
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    expect(component.hearingRequestMainModel.partyDetails).toEqual(expectedResult);
    expect(storeDispatchSpy).toHaveBeenCalledWith(
      new fromHearingStore.UpdateHearingRequest(component.hearingRequestMainModel, component.hearingCondition)
    );
    storeDispatchSpy.calls.reset();
  });

  it('should set auto updated properties withing page to true', () => {
    component.serviceHearingValuesModel.hmctsInternalCaseName = 'New hmcts case name from service hearings';
    component.serviceHearingValuesModel.publicCaseName = 'New public case name from service hearings';
    component.serviceHearingValuesModel.privateHearingRequiredFlag = true;
    component.serviceHearingValuesModel.caserestrictedFlag = true;

    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.hmctsInternalCaseName).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.publicCaseName).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.privateHearingRequiredFlag).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caserestrictedFlag).toEqual(true);
  });

  it('should set auto updated pageless properties to true', () => {
    component.serviceHearingValuesModel.caseManagementLocationCode = 'New case management code';
    component.serviceHearingValuesModel.parties[0].partyRole = 'New party role';
    component.serviceHearingValuesModel.parties[0].individualDetails.relatedParties = [];
    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.pageless.caseManagementLocationCode).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.pageless.parties).toEqual(true);
  });

  it('should set auto updated case type id in array, if new case type is added', () => {
    component.serviceHearingValuesModel.caseCategories = categories;
    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caseCategories).toEqual(['BBA3-003', 'BBA3-002']);
  });

  it('should set auto updated case type id in array, if existing case type is changed', () => {
    categories[0].categoryValue = 'BBA3-002';
    component.serviceHearingValuesModel.caseCategories = categories;
    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caseCategories).toEqual(['BBA3-002']);
  });

  it('should keep auto updated case categories after categories match on second init', () => {
    const hmcCaseCategories = [
      {
        categoryType: CategoryType.CaseType,
        categoryValue: 'BBA3-002',
      },
      {
        categoryType: CategoryType.CaseSubType,
        categoryValue: 'BBA3-002CC',
        categoryParent: 'BBA3-002',
      },
    ];
    const shvCaseCategories = [
      {
        categoryType: CategoryType.CaseType,
        categoryValue: 'BBA3-003',
      },
      {
        categoryType: CategoryType.CaseSubType,
        categoryValue: 'BBA3-002CC',
        categoryParent: 'BBA3-003',
      },
    ];

    component.hearingRequestMainModel = {
      ...component.hearingRequestMainModel,
      caseDetails: {
        ...component.hearingRequestMainModel.caseDetails,
        caseCategories: hmcCaseCategories,
      },
    };
    component.serviceHearingValuesModel = {
      ...component.serviceHearingValuesModel,
      caseCategories: shvCaseCategories,
    };

    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caseCategories).toEqual(['BBA3-003', 'BBA3-002']);

    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caseCategories).toEqual(['BBA3-003', 'BBA3-002']);
  });

  it('should set auto updated pageless properties to true', () => {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h1234',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    // @ts-expect-error - inspecting protected field for test
    expect(component.pageVisitPartiesChangeExists()).toEqual(false);
  });

  it('should partyDetailsChangesRequired return true', () => {
    spyOn(store, 'select').and.returnValue(of(initialState.hearings.hearingValues));
    const parties = [
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Smith',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane updated',
          lastName: 'Smith',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0042'],
        },
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
      {
        partyID: 'P2',
        partyType: PartyType.ORG,
        partyRole: 'claimant',
        partyName: 'DWP',
        organisationDetails: {
          name: 'DWP',
          organisationType: 'GOV',
          cftOrganisationID: 'O100000',
        },
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-20T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: parties,
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(true);
  });

  it('should partyDetailsChangesRequired return true if party type changed', () => {
    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);

    const parties = [...initialState.hearings.hearingRequest.hearingRequestMainModel.partyDetails];
    parties[0].partyType = PartyType.ORG;
    component.serviceHearingValuesModel = {
      ...component.serviceHearingValuesModel,
      parties: parties,
    };

    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h1234',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: true,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(true);
  });

  it('should pageVisitPartiesChangeExists call hasPartyNameChanged', () => {
    spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(true);
    const parties = _.cloneDeep(component.hearingRequestMainModel.partyDetails);
    const party: PartyDetailsModel = parties.find((party) => party.individualDetails);
    party.individualDetails.firstName = 'Will';

    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    component.serviceHearingValuesModel = {
      ...component.serviceHearingValuesModel,
      parties: parties,
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h1234',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(HearingsUtils.hasPartyNameChanged).toHaveBeenCalled();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(true);
  });

  it('should pageVisitPartiesChangeExists when party not present in HMC', () => {
    const parties = _.cloneDeep(component.hearingRequestMainModel.partyDetails);
    const party: PartyDetailsModel = parties.find((party) => party.individualDetails);
    party.partyID = 'newAdded';

    component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    component.serviceHearingValuesModel = {
      ...component.serviceHearingValuesModel,
      parties: parties,
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h1234',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(true);
  });

  it('should pageVisitPartiesChangeExists when hearing channel not set', () => {
    const parties = _.cloneDeep(component.hearingRequestMainModel.partyDetails);
    const party: PartyDetailsModel = parties.find((party) => party.individualDetails);
    party.individualDetails.preferredHearingChannel = null;

    component.hearingRequestMainModel = {
      ...component.hearingRequestMainModel,
      partyDetails: parties,
    };

    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h1234',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        participantAttendanceChangesConfirmed: false,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toEqual(true);
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed).toEqual(undefined);
  });

  it('should pageVisitHearingFacilitiesChanged return true if hearing facilties changed', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: ['11', '22'],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: ['12', '23'],
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesRequired).toEqual(true);
  });

  it('should pageVisitHearingFacilitiesChanged return true if additional security changed', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: ['12', '23'],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: ['12', '23'],
    };
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesRequired).toEqual(true);
  });

  describe('Display of warning and error message', () => {
    it('should display pageless and within-page banner messages', () => {
      component.serviceHearingValuesModel.caseManagementLocationCode = 'New Management location code';
      component.serviceHearingValuesModel.privateHearingRequiredFlag = true;
      component.ngOnInit();
      expect(component.isPagelessAttributeChanged).toEqual(true);
      expect(component.isWithinPageAttributeChanged).toEqual(true);
    });

    it('should display only the within-page banner message when pageless attributes are unchanged', () => {
      component.serviceHearingValuesModel.caseFlags = { flags: [], flagAmendURL: '/' };
      component.serviceHearingValuesModel.parties = [];
      component.hearingRequestMainModel.partyDetails = [];
      component.hearingRequestMainModel.hearingDetails.hearingWindow = {};
      component.serviceHearingValuesModel.hearingWindow = {};
      component.serviceHearingValuesModel.privateHearingRequiredFlag = true;
      const storeDispatchSpy = spyOn(store, 'dispatch');
      component.ngOnInit();
      expect(component.isPagelessAttributeChanged).toEqual(false);
      expect(component.isWithinPageAttributeChanged).toEqual(true);
      storeDispatchSpy.calls.reset();
    });
  });

  it('should set auto updated properties withing page to true', () => {
    component.serviceHearingValuesModel.hmctsInternalCaseName = 'New hmcts case name from service hearings';
    component.serviceHearingValuesModel.publicCaseName = 'New public case name from service hearings';
    component.serviceHearingValuesModel.privateHearingRequiredFlag = true;
    component.serviceHearingValuesModel.caserestrictedFlag = true;
    component.serviceHearingValuesModel.parties[0].unavailabilityDOW = [
      {
        DOW: DOW.Friday,
        DOWUnavailabilityType: DOWUnavailabilityType.AM,
      },
    ];

    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.hmctsInternalCaseName).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.publicCaseName).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.privateHearingRequiredFlag).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.withinPage.caserestrictedFlag).toEqual(true);
  });

  it('should set auto updated pageless properties to true', () => {
    component.serviceHearingValuesModel.caseManagementLocationCode = 'New case management code';
    component.serviceHearingValuesModel.parties[0].partyRole = 'New party role';
    component.serviceHearingValuesModel.parties[0].individualDetails.relatedParties = [];
    component.ngOnInit();
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.pageless.caseManagementLocationCode).toEqual(true);
    // @ts-expect-error - inspecting protected field for test
    expect(component.hearingsService.propertiesUpdatedAutomatically.pageless.parties).toEqual(true);
  });

  it('should not have validation error if changes exists', () => {
    component.executeAction(ACTION.VIEW_EDIT_REASON);
    expect(component.validationErrors.length).toEqual(0);
  });

  it('should have validation error if there is no change', () => {
    component.hearingRequestMainModel = Object.assign({ hearingDetails: { hearingChannels: [HearingChannelEnum.ONPPR] } });
    component.hearingRequestToCompareMainModel = Object.assign({
      hearingDetails: { hearingChannels: [HearingChannelEnum.ONPPR] },
    });
    component.executeAction(ACTION.VIEW_EDIT_REASON);
    expect(component.validationErrors.length).toEqual(1);
    expect(hearingsService.displayValidationError).toEqual(false);
  });

  it('should navigate to hearing view summary page', () => {
    component.executeAction(ACTION.BACK);
    expect(routerMock.navigate).toHaveBeenCalledWith(['/', 'hearings', 'request', 'hearing-view-summary']);
  });

  it('should have validation error if individualDetails party contains default null values and order of parties has changed', () => {
    const partyDetails: PartyDetailsModel[] = [
      {
        partyID: 'P2',
        partyType: PartyType.ORG,
        partyRole: 'claimant',
        organisationDetails: {
          name: 'DWP',
          organisationType: 'GOV',
          cftOrganisationID: 'O100000',
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-20T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Rogers',
        individualDetails: {
          title: 'Miss',
          firstName: 'Jane',
          lastName: 'Rogers',
          reasonableAdjustments: ['RA0042', 'RA0053', 'RA0013', 'RA0016', 'RA0042', 'RA0009'],
          interpreterLanguage: 'spa',
          preferredHearingChannel: 'byVideo',
          custodyStatus: null,
          vulnerabilityDetails: null,
        },
        unavailabilityDOW: null,
        unavailabilityRanges: [
          {
            unavailableFromDate: '2021-12-10T09:00:00.000Z',
            unavailableToDate: '2021-12-31T09:00:00.000Z',
            unavailabilityType: UnavailabilityType.ALL_DAY,
          },
        ],
      },
    ];

    component.hearingRequestMainModel = {
      ...component.hearingRequestToCompareMainModel,
      partyDetails: partyDetails,
    };

    component.executeAction(ACTION.VIEW_EDIT_REASON);
    expect(component.validationErrors.length).toEqual(1);
    expect(hearingsService.displayValidationError).toEqual(false);
  });

  it('should nonReasonableAdjustmentChangesRequired be set to true', () => {
    component.ngOnInit();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.nonReasonableAdjustmentChangesRequired).toEqual(true);
  });

  describe('pageVisitAdditionalInstructionsChangeExists tests', () => {
    beforeEach(() => {
      // Ensure component is properly initialized for each test
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    });

    it('should return false when HEARING_ADDITIONAL_INSTRUCTIONS is not in sectionsToDisplay', () => {
      component.sectionsToDisplay = ['HEARING_REQUIREMENTS', 'HEARING_FACILITIES'];
      component.hearingRequestMainModel.hearingDetails.listingComments = 'New comment';
      component.serviceHearingValuesModel.listingComments = 'Old comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(false);
    });

    it('should return false when additionalInstructionsChangesConfirmed is true', () => {
      component.sectionsToDisplay = ['HEARING_ADDITIONAL_INSTRUCTIONS'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: true,
          additionalInstructionsChangesConfirmed: true,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = 'New comment';
      component.serviceHearingValuesModel.listingComments = 'Old comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(false);
    });

    it('should return true when listingComments differ and changes not confirmed', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: false,
          additionalInstructionsChangesConfirmed: false,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = 'New comment';
      component.serviceHearingValuesModel.listingComments = 'Old comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(true);
    });

    it('should return false when listingComments are the same', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: false,
          additionalInstructionsChangesConfirmed: false,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = 'Same comment';
      component.serviceHearingValuesModel.listingComments = 'Same comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(false);
    });

    it('should handle null listingComments in hearingRequestMainModel', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: false,
          additionalInstructionsChangesConfirmed: false,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = null;
      component.serviceHearingValuesModel.listingComments = 'Old comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(true);
    });

    it('should handle null listingComments in both models', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: false,
          additionalInstructionsChangesConfirmed: false,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = null;
      component.serviceHearingValuesModel.listingComments = null;

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(false);
    });

    it('should handle undefined propertiesUpdatedOnPageVisit', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = undefined;

      component.hearingRequestMainModel.hearingDetails.listingComments = 'New comment';
      component.serviceHearingValuesModel.listingComments = 'Old comment';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(true);
    });

    it('should return false when section is in display but confirmed is undefined and comments unchanged', () => {
      component.sectionsToDisplay = ['hearing-additional-instructions'];
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          participantAttendanceChangesRequired: false,
          hearingWindowChangesRequired: false,
          hearingFacilitiesChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInsructionsChangesRequired: false,
          additionalInstructionsChangesRequired: false,
        },
      } as any;

      component.hearingRequestMainModel.hearingDetails.listingComments = 'Same';
      component.serviceHearingValuesModel.listingComments = 'Same';

      const result = (component as any).pageVisitAdditionalInstructionsChangeExists();

      expect(result).toBe(false);
    });
  });

  describe('pageVisitPartiesHearingChannelChangeExists tests', () => {
    beforeEach(() => {
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    });

    // Helper function to create a mock party
    function createMockParty(partyID: string, preferredHearingChannel: any, firstName = 'John', lastName = 'Doe') {
      return {
        partyID,
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName,
          lastName,
          preferredHearingChannel,
        },
      } as any;
    }

    // Helper function to setup test with parties and spies
    function setupTestWithParties(
      srvParties: any[],
      hmcParties: any[],
      toCompareReturnValue: boolean | ((value: any) => boolean),
      haveChangedReturnValue?: boolean
    ) {
      const toCompareSpy =
        typeof toCompareReturnValue === 'function'
          ? spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.callFake(toCompareReturnValue)
          : spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(toCompareReturnValue);

      const haveChangedSpy =
        haveChangedReturnValue !== undefined
          ? spyOn(HearingsUtils, 'havePartyHearingChannelChanged').and.returnValue(haveChangedReturnValue)
          : spyOn(HearingsUtils, 'havePartyHearingChannelChanged');

      component.serviceHearingValuesModel.parties = srvParties;
      if (hmcParties) {
        component.hearingRequestMainModel.partyDetails = hmcParties;
      }

      return { toCompareSpy, haveChangedSpy };
    }

    it('should return false when no parties have preferred hearing channel', () => {
      const { toCompareSpy, haveChangedSpy } = setupTestWithParties([createMockParty('P1', null)], null, false);

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(toCompareSpy).toHaveBeenCalledWith(null);
      expect(haveChangedSpy).not.toHaveBeenCalled();
    });

    it('should return false when all parties have undefined preferred hearing channel', () => {
      const { haveChangedSpy } = setupTestWithParties(
        [createMockParty('P1', undefined), createMockParty('P2', undefined, 'Jane', 'Smith')],
        null,
        false
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(haveChangedSpy).not.toHaveBeenCalled();
    });

    it('should return false when all parties have empty string preferred hearing channel', () => {
      const { toCompareSpy, haveChangedSpy } = setupTestWithParties([createMockParty('P1', '')], null, false);

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(toCompareSpy).toHaveBeenCalledWith('');
      expect(haveChangedSpy).not.toHaveBeenCalled();
    });

    it('should return true when at least one party has preferred hearing channel and changes exist', () => {
      const { toCompareSpy, haveChangedSpy } = setupTestWithParties(
        [createMockParty('P1', 'video')],
        [createMockParty('P1', 'inPerson')],
        true,
        true
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(true);
      expect(toCompareSpy).toHaveBeenCalledWith('video');
      expect(haveChangedSpy).toHaveBeenCalledWith(
        component.serviceHearingValuesModel.parties,
        component.hearingRequestMainModel.partyDetails
      );
    });

    it('should return false when at least one party has preferred hearing channel but no changes exist', () => {
      const { toCompareSpy, haveChangedSpy } = setupTestWithParties(
        [createMockParty('P1', 'video')],
        [createMockParty('P1', 'video')],
        true,
        false
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(toCompareSpy).toHaveBeenCalledWith('video');
      expect(haveChangedSpy).toHaveBeenCalledWith(
        component.serviceHearingValuesModel.parties,
        component.hearingRequestMainModel.partyDetails
      );
    });

    it('should return true when multiple parties and at least one has valid preferred hearing channel with changes', () => {
      const { haveChangedSpy } = setupTestWithParties(
        [
          createMockParty('P1', null),
          createMockParty('P2', 'telephone', 'Jane', 'Smith'),
          createMockParty('P3', 'video', 'Bob', 'Jones'),
        ],
        null,
        (value) => value === 'telephone' || value === 'video',
        true
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(true);
      expect(haveChangedSpy).toHaveBeenCalled();
    });

    it('should handle parties without individualDetails', () => {
      const { haveChangedSpy } = setupTestWithParties(
        [
          {
            partyID: 'P1',
            partyType: PartyType.ORG,
            partyRole: 'appellant',
            individualDetails: null,
          } as any,
        ],
        null,
        false
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(haveChangedSpy).not.toHaveBeenCalled();
    });

    it('should handle empty parties array', () => {
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField');
      spyOn(HearingsUtils, 'havePartyHearingChannelChanged');

      component.serviceHearingValuesModel.parties = [];

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(false);
      expect(HearingsUtils.toCompareServiceHearingValueField).not.toHaveBeenCalled();
      expect(HearingsUtils.havePartyHearingChannelChanged).not.toHaveBeenCalled();
    });

    it('should check all parties until finding one with valid preferred hearing channel', () => {
      const { toCompareSpy } = setupTestWithParties(
        [createMockParty('P1', null), createMockParty('P2', '', 'Jane', 'Smith'), createMockParty('P3', 'video', 'Bob', 'Jones')],
        null,
        (value) => value === 'video',
        true
      );

      const result = (component as any).pageVisitPartiesHearingChannelChangeExists();

      expect(result).toBe(true);
      expect(toCompareSpy).toHaveBeenCalledTimes(3);
      expect(toCompareSpy).toHaveBeenCalledWith(null);
      expect(toCompareSpy).toHaveBeenCalledWith('');
      expect(toCompareSpy).toHaveBeenCalledWith('video');
    });
  });

  describe('methodsOfAttendanceChangeExists tests', () => {
    beforeEach(() => {
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
    });

    // Helper function to setup hearing channels and test
    function setupAndTestChannels(
      srvChannels: string[] | null | undefined,
      hmcChannels: string[] | null | undefined,
      expectedResult: boolean
    ) {
      component.serviceHearingValuesModel.hearingChannels = srvChannels;
      component.hearingRequestMainModel.hearingDetails.hearingChannels = hmcChannels;

      const result = (component as any).methodsOfAttendanceChangeExists();

      expect(result).toBe(expectedResult);
    }

    it('should return false when SHV hearingChannels is empty', () => {
      setupAndTestChannels([], ['TEL', 'VID'], false);
    });

    it('should return false when SHV hearingChannels is null', () => {
      setupAndTestChannels(null, ['TEL', 'VID'], false);
    });

    it('should return false when SHV hearingChannels is undefined', () => {
      setupAndTestChannels(undefined, ['TEL', 'VID'], false);
    });

    it('should return false when hearingChannels are identical in both models', () => {
      setupAndTestChannels(['TEL', 'VID', 'INTER'], ['TEL', 'VID', 'INTER'], false);
    });

    it('should return false when hearingChannels are identical but in different order', () => {
      setupAndTestChannels(['VID', 'TEL', 'INTER'], ['TEL', 'INTER', 'VID'], false);
    });

    it('should return true when hearingChannels have different lengths', () => {
      setupAndTestChannels(['TEL', 'VID'], ['TEL', 'VID', 'INTER'], true);
    });

    it('should return true when SHV has more channels than HMC', () => {
      setupAndTestChannels(['TEL', 'VID', 'INTER', 'ONPPR'], ['TEL', 'VID'], true);
    });

    it('should return true when HMC has more channels than SHV', () => {
      setupAndTestChannels(['TEL'], ['TEL', 'VID', 'INTER'], true);
    });

    it('should return true when hearingChannels have same length but different values', () => {
      setupAndTestChannels(['TEL', 'VID', 'INTER'], ['TEL', 'VID', 'ONPPR'], true);
    });

    it('should return true when SHV has one channel and HMC has different channel', () => {
      setupAndTestChannels(['TEL'], ['VID'], true);
    });

    it('should handle HMC hearingChannels being null', () => {
      setupAndTestChannels(['TEL', 'VID'], null, true);
    });

    it('should handle HMC hearingChannels being undefined', () => {
      setupAndTestChannels(['TEL', 'VID'], undefined, true);
    });

    it('should handle HMC hearingChannels being empty array', () => {
      setupAndTestChannels(['TEL'], [], true);
    });

    it('should return false when both arrays are empty', () => {
      setupAndTestChannels([], [], false);
    });

    it('should handle case sensitivity correctly', () => {
      setupAndTestChannels(['tel', 'vid'], ['TEL', 'VID'], true);
    });

    it('should return true when channels include paper hearing in one model only', () => {
      setupAndTestChannels(['TEL', 'VID', 'ONPPR'], ['TEL', 'VID'], true);
    });

    it('should correctly sort and compare channels with duplicates in SHV', () => {
      setupAndTestChannels(['TEL', 'TEL', 'VID'], ['TEL', 'VID'], true);
    });

    it('should return false when both models have identical single channel', () => {
      setupAndTestChannels(['TEL'], ['TEL'], false);
    });
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
  });

  it('should set propertiesUpdatedOnPageVisit when case flags not present', () => {
    const parties = _.cloneDeep(component.serviceHearingValuesModel.parties);
    parties[0].individualDetails.interpreterLanguage = 'fra';
    parties[0].unavailabilityRanges = [];

    component.serviceHearingValuesModel = {
      ...component.serviceHearingValuesModel,
      parties,
      caseFlags: undefined,
    };

    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();
    const expectedResult: PropertiesUpdatedOnPageVisit = {
      hearingId: '1000000',
      caseFlags: undefined,
      parties,
      hearingWindow: component.serviceHearingValuesModel.hearingWindow,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: true,
        partyDetailsAnyChangesRequired: true,
        hearingUnavailabilityDatesChanged: true,
        additionalInstructionsChangesRequired: true,
      },
    };
    expect(hearingsService.propertiesUpdatedOnPageVisit).toEqual(expectedResult);
  });

  it('Welsh language flag should not display', () => {
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();

    const result$ = component.showLanguageRequirementsSection$;
    const toShow = false;
    const expected = cold('(b|)', { b: toShow });
    expect(result$).toBeObservable(expected);
  });

  it('Welsh language flag should display', () => {
    locations[0].region_id = '7';

    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();

    const result$ = component.showLanguageRequirementsSection$;
    const toShow = true;
    const expected = cold('(b|)', { b: toShow });
    expect(result$).toBeObservable(expected);
  });

  it('should return false as no difference in reasonable adjustment', () => {
    setAfterPageVisitValues();
    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();

    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(false);
  });

  it('should return true as reasonable adjustment required but not confirmed.', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired = true;

    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();

    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(true);
  });

  it('should return false as reasonable adjustment required and confirmed.', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired = true;
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesConfirmed = true;
    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();

    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(false);
  });

  it('should return true as there is a difference in reasonable adjustment', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired = true;
    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();
    partiesHMC[1].individualDetails.reasonableAdjustments = ['RA0041', 'RA0044', 'RA0042'];

    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(true);
  });

  it('should return false as removed party had no reasonable adjustments', () => {
    setAfterPageVisitValues();
    const partiesSHV: PartyDetailsModel[] = createSHVEntry();

    const partiesHMC: PartyDetailsModel[] = createHMCEntry();
    partiesHMC.push({
      partyID: 'P3',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      partyName: 'Jane Doe',
      individualDetails: {
        title: 'Mrs',
        firstName: 'Jane',
        lastName: 'Doe',
        preferredHearingChannel: 'inPerson',
      },
    });
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(false);
  });

  it('should return false as removed party had no reasonable adjustments test 2', () => {
    setAfterPageVisitValues();
    const partiesSHV: PartyDetailsModel[] = createSHVEntry();

    const partiesHMC: PartyDetailsModel[] = createHMCEntry();
    partiesHMC.push({
      partyID: 'P3',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      partyName: 'Jane Doe',
      individualDetails: {
        title: 'Mrs',
        firstName: 'Jane',
        lastName: 'Doe',
        preferredHearingChannel: 'inPerson',
        reasonableAdjustments: [],
      },
    });
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(false);
  });

  it('should return false as added party had no reasonable adjustments', () => {
    setAfterPageVisitValues();
    const partiesSHV: PartyDetailsModel[] = createSHVEntry();

    const partiesHMC: PartyDetailsModel[] = createHMCEntry();
    partiesSHV.push({
      partyID: 'P3',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      partyName: 'Jane Doe',
      individualDetails: {
        title: 'Mrs',
        firstName: 'Jane',
        lastName: 'Doe',
        preferredHearingChannel: 'inPerson',
      },
    });
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(false);
  });

  it('should return true as party removed from original hmc with reasonable adjustment', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired = true;
    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();

    partiesHMC.push({
      partyID: 'P3',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      partyName: 'Jane Smith',
      individualDetails: {
        title: 'Mrs',
        firstName: 'Jane',
        lastName: 'Smith',
        preferredHearingChannel: 'inPerson',
        reasonableAdjustments: ['RA0045', 'RA0046', 'RA0047'],
      },
    });
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(true);
  });

  it('should return true as party to original shv with reasonable adjustment', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.reasonableAdjustmentChangesRequired = true;
    const partiesSHV = createSHVEntry();
    const partiesHMC = createHMCEntry();

    partiesSHV.push({
      partyID: 'P3',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      partyName: 'Jane Smith',
      individualDetails: {
        title: 'Mrs',
        firstName: 'Jane',
        lastName: 'Smith',
        preferredHearingChannel: 'inPerson',
        reasonableAdjustments: ['RA0045', 'RA0046', 'RA0047'],
      },
    });
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      parties: partiesSHV,
    };
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      partyDetails: partiesHMC,
    };

    const isDifference = component.pageVisitReasonableAdjustmentChangeExists();

    expect(isDifference).toEqual(true);
  });

  it('should return true as as priority in SHV has been updated', () => {
    setAfterPageVisitValues();
    hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesConfirmed = false;
    const shvModel: ServiceHearingValuesModel = JSON.parse(
      JSON.stringify(initialState.hearings.hearingValues.serviceHearingValuesModel)
    );
    const hmcModel: HearingRequestMainModel = JSON.parse(
      JSON.stringify(initialState.hearings.hearingRequest.hearingRequestMainModel)
    );
    shvModel.hearingPriorityType = 'urgent';
    hmcModel.hearingDetails.hearingPriorityType = 'standard';

    component.serviceHearingValuesModel = shvModel;
    component.hearingRequestMainModel = hmcModel;
    component.ngOnInit();
    const isDifference = hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesRequired;

    expect(isDifference).toEqual(true);
  });

  it('should return false from areObjectsfunctionallyDifferentCheck, when objects are the same', () => {
    const obj1 = { a: 1, b: 2, c: 3 };
    const obj2 = { a: 1, b: 2, c: 3 };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should return true from areObjectsfunctionallyDifferentCheck, when objects are the same length but with value changes', () => {
    const obj1 = { a: 1, b: 2 };
    const obj2 = { a: 1, b: 3 };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(true);
  });

  it('should return false from areObjectsfunctionallyDifferentCheck, when object1 has new keys not in object2 but no values', () => {
    const obj1 = { a: 1, b: null };
    const obj2 = { a: 1 };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should handle nested objects correctly in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = { a: { x: 1, y: 2 }, b: 3 };
    const obj2 = { a: { x: 1, y: 2 }, b: 3 };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should return true from areObjectsfunctionallyDifferentCheck, for arrays with new values', () => {
    const obj1 = { a: [1, 2, 3] };
    const obj2 = { a: [1, 2] };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(true);
  });

  it('should return false form areObjectsfunctionallyDifferentCheck, when arrays contain empty values', () => {
    const obj1 = { a: [null, 1, 2] };
    const obj2 = { a: [null, 1, 2] };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should handle objects with deeply nested values in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = { a: { b: { c: 1 } } };
    const obj2 = { a: { b: { c: 1 } } };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should return true for deeply nested unequal objects in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = { a: { b: { c: 1 } } };
    const obj2 = { a: { b: { c: 2 } } };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(true);
  });

  it('should return false for deeply nested unequal length objects with array and null values in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = { a: [{ b: 1, c: null, d: null }], b: null };
    const obj2 = { a: [{ b: 1 }] };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(false);
  });

  it('should return true for nested differencee in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = { a: [{ b: 1 }, { c: 1 }] };
    const obj2 = { a: [{ b: 1 }] };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(true);
  });

  it('should return true for nested differencee in the areObjectsfunctionallyDifferentCheck', () => {
    const obj1 = {
      a: { a1: 'test 1', a2: 'test 2', a3: ['a string', 'another string', null] },
      b: { b1: 'testing 1', b2: 'testing 2' },
      c: { c1: 'just this' },
      d: [{ d1: null, d2: 'test string', d3: undefined, d4: 'another test string' }],
    };
    const obj2 = {
      a: { a1: 'test 1', a2: 'test 2', a3: ['a string', 'another string'] },
      b: { b1: 'testing 1', b2: 'testing 2' },
      c: { c1: 'just this' },
      d: [{ d4: 'another test string', d2: 'test string' }],
    };
    const result = component.areObjectsfunctionallyDifferentCheck(obj1, obj2);
    expect(result).toBe(true);
  });

  it('should return true when cleanObectsForComparison is called with range of types', () => {
    const data = {
      a: 42,
      b: 'hello',
      c: true,
      d: false,
      e: null,
      f: '',
      g: 0,
      h: 3.14,
      i: [],
      j: [1, 2, 3],
      k: ['a', '', 'b'],
      l: {},
      m: { key1: 'value1', key2: '' },
      n: { nested: { innerKey: 'innerValue', emptyArray: [] } },
      o: undefined,
    };

    const expectedResult = {
      a: 42,
      b: 'hello',
      c: true,
      d: false,
      g: 0,
      h: 3.14,
      j: [1, 2, 3],
      k: ['a', 'b'],
      m: { key1: 'value1' },
      n: { nested: { innerKey: 'innerValue' } },
    };

    const result = component.cleanObectsForComparison(data);
    expect(result).toEqual(expectedResult);
  });

  it('should return true if hearing facilities exist', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: ['11', '22'],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: ['11', '22'],
    };
    component.ngOnInit();
    expect((component as any).pageVisitHearingFacilitiesExists()).toEqual(true);
  });

  it('should return true if hearing facilities do not exist, but a change has been requested and not confirmed', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: [],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: [],
    };
    component.ngOnInit();
    expect((component as any).pageVisitHearingFacilitiesExists()).toEqual(true);
  });

  it('should return false if hearing facilities changes are confirmed', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: [],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: [],
    };

    (component as any).hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesConfirmed = true;

    component.ngOnInit();
    expect((component as any).pageVisitHearingFacilitiesExists()).toEqual(false);
  });

  it('should return true if hearing facilities required but not confirmed', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: [],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: [],
    };

    (component as any).hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesConfirmed = false;
    (component as any).hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingFacilitiesChangesRequired = true;

    component.ngOnInit();
    expect((component as any).pageVisitHearingFacilitiesExists()).toEqual(true);
  });

  it('should return false if hearing facilities screen does not exist', () => {
    component.hearingRequestMainModel = {
      ...initialState.hearings.hearingRequest.hearingRequestMainModel,
      hearingDetails: {
        ...initialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails,
        facilitiesRequired: [],
      },
    };
    component.serviceHearingValuesModel = {
      ...initialState.hearings.hearingValues.serviceHearingValuesModel,
      facilitiesRequired: [],
      screenFlow: [
        {
          screenName: 'hearing-judge',
          navigation: [
            {
              resultValue: 'hearing-stage',
            },
          ],
        },
      ],
    };

    component.ngOnInit();
    expect((component as any).pageVisitHearingFacilitiesExists()).toEqual(false);
  });

  describe('pageVisitPartiesChangeExists tests', () => {
    it('should return true when number of parties differs between SHV and HMC', () => {
      // Setup with different number of parties
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Add an extra party to serviceHearingValuesModel
      component.serviceHearingValuesModel.parties.push({
        partyID: 'extra-party-123',
        partyType: PartyType.IND,
        partyRole: 'CLAIMANT',
        individualDetails: {
          firstName: 'Extra',
          lastName: 'Person',
        },
      });

      setAfterPageVisitValues();
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = false;

      component.ngOnInit();

      // Since we can't call private method directly, we test through pageParticipantAttendanceChangeExists
      // which calls pageVisitPartiesChangeExists() first
      expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toBeTrue();
    });

    it('should return true when party details differ between SHV and HMC', () => {
      // Setup with same parties but different details
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Modify a party detail in serviceHearingValuesModel
      if (
        component.serviceHearingValuesModel.parties.length > 0 &&
        component.serviceHearingValuesModel.parties[0].individualDetails
      ) {
        component.serviceHearingValuesModel.parties[0].individualDetails.firstName = 'ChangedName';
      }

      setAfterPageVisitValues();
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = false;

      component.ngOnInit();

      expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toBeTrue();
    });

    it('should return true when party IDs differ between SHV and HMC', () => {
      // Setup with same number of parties but different IDs
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Change a party ID in serviceHearingValuesModel
      if (component.serviceHearingValuesModel.parties.length > 0) {
        component.serviceHearingValuesModel.parties[0].partyID = 'different-id-123';
      }

      setAfterPageVisitValues();
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = false;

      component.ngOnInit();

      expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toBeTrue();
    });

    it('should return true when party types differ between SHV and HMC', () => {
      // Setup with different party types
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Change a party type in serviceHearingValuesModel
      if (component.serviceHearingValuesModel.parties.length > 0) {
        component.serviceHearingValuesModel.parties[0].partyType =
          component.serviceHearingValuesModel.parties[0].partyType === PartyType.IND ? PartyType.ORG : PartyType.IND;
      }

      setAfterPageVisitValues();
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = false;

      component.ngOnInit();

      expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired).toBeTrue();
    });

    it('should return false when parties are identical between SHV and HMC', () => {
      // Setup with identical parties
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Ensure party details are identical
      component.hearingRequestMainModel.partyDetails = _.cloneDeep(component.serviceHearingValuesModel.parties);

      component.serviceHearingValuesModel.hearingChannels[0] = 'byPhone';
      component.serviceHearingValuesModel.parties[0].unavailabilityRanges = [];
      component.serviceHearingValuesModel.parties[1].unavailabilityRanges = [];
      component.hearingRequestMainModel.partyDetails[0].unavailabilityRanges = [];
      component.hearingRequestMainModel.partyDetails[1].unavailabilityRanges = [];
      component.serviceHearingValuesModel.numberOfPhysicalAttendees = 3;

      setAfterPageVisitValues();
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = false;
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesRequired = false;

      // Now test through public method that uses our private method
      const hasChanges = (component as any).pageParticipantAttendanceChangeExists();
      expect(hasChanges).toBeFalse();
    });

    it('should return false when participantAttendanceChangesConfirmed is true regardless of party differences', () => {
      // Setup with different parties
      component.serviceHearingValuesModel = _.cloneDeep(initialState.hearings.hearingValues.serviceHearingValuesModel);
      component.hearingRequestMainModel = _.cloneDeep(initialState.hearings.hearingRequest.hearingRequestMainModel);

      // Add a party to create a difference
      component.serviceHearingValuesModel.parties.push({
        partyID: 'extra-party-123',
        partyType: PartyType.IND,
        partyRole: 'CLAIMANT',
        individualDetails: {
          firstName: 'Extra',
          lastName: 'Person',
        },
      });

      setAfterPageVisitValues();
      // But set changes as already confirmed
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed = true;
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingUnavailabilityDatesChanged = false;

      // component.ngOnInit();

      // Now test through public method that uses our private method
      const hasChanges = (component as any).pageParticipantAttendanceChangeExists();
      expect(hasChanges).toBeFalse();
    });
  });

  it('should return true if reasonable adjustments changed but not confirmed', () => {
    // Setup: Mock reasonable adjustments have changed
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(true);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitPartiesChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(false);

    expect(result).toBe(true);
    expect((component as any).pageVisitReasonableAdjustmentChangeExists).toHaveBeenCalled();
  });

  it('should return true if non-reasonable adjustments changed but not confirmed', () => {
    // Setup: Mock non-reasonable adjustments have changed
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(true);
    spyOn<any>(component, 'pageVisitPartiesChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(false);

    expect(result).toBe(true);
    expect((component as any).pageVisitNonReasonableAdjustmentChangeExists).toHaveBeenCalled();
  });

  it('should return true if parties changed but not confirmed', () => {
    // Setup: Mock parties have changed
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitPartiesChangeExists').and.returnValue(true);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(false);

    expect(result).toBe(true);
    expect((component as any).pageVisitPartiesChangeExists).toHaveBeenCalled();
  });

  it('should return true if hearing window changed but not confirmed', () => {
    // Setup: Mock hearing window has changed
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitPartiesChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(true);

    const result = (component as any).pageVisitChangesNotConfirmed(false);

    expect(result).toBe(true);
    expect((component as any).pageVisitHearingWindowChangeExists).toHaveBeenCalled();
  });

  it('should return false when no changes exist and hearing request object has changed', () => {
    // Setup: No page visit changes, but hearing request object has changed
    component.serviceHearingValuesModel.listingComments = 'blah blah blah';
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageParticipantAttendanceChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitAdditionalInstructionsChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(true);

    expect(result).toBe(false);
  });

  it('should return false when no changes exist and hearing request object has not changed', () => {
    // Setup: No page visit changes and no hearing request object changes
    component.serviceHearingValuesModel.listingComments = 'blah blah blah';
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageParticipantAttendanceChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitAdditionalInstructionsChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(false);

    expect(result).toBe(false);
  });

  it('should return true when multiple change types exist', () => {
    // Setup: Multiple types of changes
    spyOn<any>(component, 'pageVisitReasonableAdjustmentChangeExists').and.returnValue(true);
    spyOn<any>(component, 'pageVisitNonReasonableAdjustmentChangeExists').and.returnValue(false);
    spyOn<any>(component, 'pageVisitPartiesChangeExists').and.returnValue(true);
    spyOn<any>(component, 'pageVisitHearingWindowChangeExists').and.returnValue(false);

    const result = (component as any).pageVisitChangesNotConfirmed(true);

    expect(result).toBe(true);
  });

  describe('hasHearingRequestObjectChanged with paperless hearings', () => {
    it('should return false when paperless hearing with telephone channel is normalized to NA with no other changes', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      const baseHearingDetails = {
        isPaperHearing: true,
        hearingChannels: [HearingChannelEnum.ONPPR],
        duration: 60,
        hearingType: 'Final',
        hearingLocations: [],
        facilitiesRequired: [],
        listingComments: 'Test comments',
        hearingPriorityType: 'Standard',
        numberOfPhysicalAttendees: 0,
        hearingInWelshFlag: false,
        hearingWindow: {},
        privateHearingRequiredFlag: false,
        panelRequirements: null,
        hearingIsLinkedFlag: false,
        amendReasonCodes: null,
        listingAutoChangeReasonCode: null,
        autolistFlag: false,
      };

      const baseCaseDetails = {
        hmctsServiceCode: 'BBA3',
        caseRef: '1234123412341234',
        requestTimeStamp: null,
        caseDeepLink: 'https://test.com',
        hmctsInternalCaseName: 'Test Case',
        publicCaseName: 'Test vs Test',
        caseAdditionalSecurityFlag: false,
        caseInterpreterRequiredFlag: false,
        caseCategories: [],
        caseManagementLocationCode: '231596',
        caserestrictedFlag: false,
        externalCaseReference: '',
        caseSLAStartDate: '2021-05-05T09:00:00.000Z',
      };

      const baseRequestDetails = {
        hearingRequestID: 'h100001',
        status: 'HEARING_REQUESTED',
        timestamp: '2021-08-10T12:20:00.000Z',
        versionNumber: 1,
        hearingGroupRequestId: null,
        partiesNotifiedDateTime: null,
      };

      component.hearingRequestMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'telephone',
            },
          },
        ],
        hearingResponse: null,
      };

      component.hearingRequestToCompareMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'NA',
            },
          },
        ],
        hearingResponse: null,
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it('should return false when paperless hearing with video channel is normalized to NA with no other changes', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      const baseHearingDetails = {
        isPaperHearing: true,
        hearingChannels: [HearingChannelEnum.ONPPR],
        duration: 90,
        hearingType: 'Preliminary',
        hearingLocations: [],
        facilitiesRequired: [],
        listingComments: 'Test comments',
        hearingPriorityType: 'Standard',
        numberOfPhysicalAttendees: 0,
        hearingInWelshFlag: false,
        hearingWindow: {},
        privateHearingRequiredFlag: false,
        panelRequirements: null,
        hearingIsLinkedFlag: false,
        amendReasonCodes: null,
        listingAutoChangeReasonCode: null,
        autolistFlag: false,
      };

      const baseCaseDetails = {
        hmctsServiceCode: 'BBA3',
        caseRef: '1234123412341234',
        requestTimeStamp: null,
        caseDeepLink: 'https://test.com',
        hmctsInternalCaseName: 'Test Case',
        publicCaseName: 'Test vs Test',
        caseAdditionalSecurityFlag: false,
        caseInterpreterRequiredFlag: false,
        caseCategories: [],
        caseManagementLocationCode: '231596',
        caserestrictedFlag: false,
        externalCaseReference: '',
        caseSLAStartDate: '2021-05-05T09:00:00.000Z',
      };

      const baseRequestDetails = {
        hearingRequestID: 'h100002',
        status: 'HEARING_REQUESTED',
        timestamp: '2021-08-10T12:20:00.000Z',
        versionNumber: 1,
        hearingGroupRequestId: null,
        partiesNotifiedDateTime: null,
      };

      component.hearingRequestMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P2',
            partyType: PartyType.IND,
            partyRole: 'respondent',
            individualDetails: {
              firstName: 'Jane',
              lastName: 'Smith',
              preferredHearingChannel: 'video',
            },
          },
        ],
        hearingResponse: null,
      };

      component.hearingRequestToCompareMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P2',
            partyType: PartyType.IND,
            partyRole: 'respondent',
            individualDetails: {
              firstName: 'Jane',
              lastName: 'Smith',
              preferredHearingChannel: 'NA',
            },
          },
        ],
        hearingResponse: null,
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it('should return false when multiple parties with mixed channels (telephone/video) are normalized to NA with no other changes', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      const baseHearingDetails = {
        isPaperHearing: true,
        hearingChannels: [HearingChannelEnum.ONPPR],
        duration: 120,
        hearingType: 'Final',
        hearingLocations: [],
        facilitiesRequired: [],
        listingComments: 'Test comments',
        hearingPriorityType: 'Standard',
        numberOfPhysicalAttendees: 0,
        hearingInWelshFlag: false,
        hearingWindow: {},
        privateHearingRequiredFlag: false,
        panelRequirements: null,
        hearingIsLinkedFlag: false,
        amendReasonCodes: null,
        listingAutoChangeReasonCode: null,
        autolistFlag: false,
      };

      const baseCaseDetails = {
        hmctsServiceCode: 'BBA3',
        caseRef: '1234123412341234',
        requestTimeStamp: null,
        caseDeepLink: 'https://test.com',
        hmctsInternalCaseName: 'Test Case',
        publicCaseName: 'Test vs Test',
        caseAdditionalSecurityFlag: false,
        caseInterpreterRequiredFlag: false,
        caseCategories: [],
        caseManagementLocationCode: '231596',
        caserestrictedFlag: false,
        externalCaseReference: '',
        caseSLAStartDate: '2021-05-05T09:00:00.000Z',
      };

      const baseRequestDetails = {
        hearingRequestID: 'h100003',
        status: 'HEARING_REQUESTED',
        timestamp: '2021-08-10T12:20:00.000Z',
        versionNumber: 1,
        hearingGroupRequestId: null,
        partiesNotifiedDateTime: null,
      };

      component.hearingRequestMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'telephone',
            },
          },
          {
            partyID: 'P2',
            partyType: PartyType.IND,
            partyRole: 'respondent',
            individualDetails: {
              firstName: 'Jane',
              lastName: 'Smith',
              preferredHearingChannel: 'video',
            },
          },
          {
            partyID: 'P3',
            partyType: PartyType.IND,
            partyRole: 'witness',
            individualDetails: {
              firstName: 'Bob',
              lastName: 'Johnson',
              preferredHearingChannel: 'telephone',
            },
          },
        ],
        hearingResponse: null,
      };

      component.hearingRequestToCompareMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'NA',
            },
          },
          {
            partyID: 'P2',
            partyType: PartyType.IND,
            partyRole: 'respondent',
            individualDetails: {
              firstName: 'Jane',
              lastName: 'Smith',
              preferredHearingChannel: 'NA',
            },
          },
          {
            partyID: 'P3',
            partyType: PartyType.IND,
            partyRole: 'witness',
            individualDetails: {
              firstName: 'Bob',
              lastName: 'Johnson',
              preferredHearingChannel: 'NA',
            },
          },
        ],
        hearingResponse: null,
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(false);
    });

    it('should return true when paperless hearing has other changes beyond preferredHearingChannel', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      component.hearingRequestMainModel = {
        ...component.hearingRequestMainModel,
        hearingDetails: {
          ...component.hearingRequestMainModel.hearingDetails,
          isPaperHearing: true,
          hearingChannels: [HearingChannelEnum.ONPPR],
          duration: 60,
        },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'telephone',
            },
          },
        ],
      };

      component.hearingRequestToCompareMainModel = {
        ...component.hearingRequestToCompareMainModel,
        hearingDetails: {
          ...component.hearingRequestToCompareMainModel.hearingDetails,
          isPaperHearing: true,
          hearingChannels: [HearingChannelEnum.ONPPR],
          duration: 90,
        },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'NA',
            },
          },
        ],
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    it('should return true when paperless hearing has different party names', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      component.hearingRequestMainModel = {
        ...component.hearingRequestMainModel,
        hearingDetails: {
          ...component.hearingRequestMainModel.hearingDetails,
          isPaperHearing: true,
          hearingChannels: [HearingChannelEnum.ONPPR],
          duration: 60,
        },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'video',
            },
          },
        ],
      };

      component.hearingRequestToCompareMainModel = {
        ...component.hearingRequestToCompareMainModel,
        hearingDetails: {
          ...component.hearingRequestToCompareMainModel.hearingDetails,
          isPaperHearing: true,
          hearingChannels: [HearingChannelEnum.ONPPR],
          duration: 60,
        },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'Jane',
              lastName: 'Doe',
              preferredHearingChannel: 'NA',
            },
          },
        ],
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(true);
    });

    it('should return false when paperless hearing with mixed party types has only channel differences', () => {
      spyOn(HearingsUtils, 'setHearingChannelsForPaperHearing').and.callThrough();

      const baseHearingDetails = {
        isPaperHearing: true,
        hearingChannels: [HearingChannelEnum.ONPPR],
        duration: 60,
        hearingType: 'Final',
        hearingLocations: [],
        facilitiesRequired: [],
        listingComments: 'Test comments',
        hearingPriorityType: 'Standard',
        numberOfPhysicalAttendees: 0,
        hearingInWelshFlag: false,
        hearingWindow: {},
        privateHearingRequiredFlag: false,
        panelRequirements: null,
        hearingIsLinkedFlag: false,
        amendReasonCodes: null,
        listingAutoChangeReasonCode: null,
        autolistFlag: false,
      };

      const baseCaseDetails = {
        hmctsServiceCode: 'BBA3',
        caseRef: '1234123412341234',
        requestTimeStamp: null,
        caseDeepLink: 'https://test.com',
        hmctsInternalCaseName: 'Test Case',
        publicCaseName: 'Test vs Test',
        caseAdditionalSecurityFlag: false,
        caseInterpreterRequiredFlag: false,
        caseCategories: [],
        caseManagementLocationCode: '231596',
        caserestrictedFlag: false,
        externalCaseReference: '',
        caseSLAStartDate: '2021-05-05T09:00:00.000Z',
      };

      const baseRequestDetails = {
        hearingRequestID: 'h100006',
        status: 'HEARING_REQUESTED',
        timestamp: '2021-08-10T12:20:00.000Z',
        versionNumber: 1,
        hearingGroupRequestId: null,
        partiesNotifiedDateTime: null,
      };

      component.hearingRequestMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'telephone',
            },
          },
          {
            partyID: 'P2',
            partyType: PartyType.ORG,
            partyRole: 'respondent',
            organisationDetails: {
              name: 'Test Org',
              organisationType: 'GOV',
              cftOrganisationID: 'O100000',
            },
          },
        ],
        hearingResponse: null,
      };

      component.hearingRequestToCompareMainModel = {
        requestDetails: { ...baseRequestDetails },
        hearingDetails: { ...baseHearingDetails },
        caseDetails: { ...baseCaseDetails },
        partyDetails: [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            individualDetails: {
              firstName: 'John',
              lastName: 'Doe',
              preferredHearingChannel: 'NA',
            },
          },
          {
            partyID: 'P2',
            partyType: PartyType.ORG,
            partyRole: 'respondent',
            organisationDetails: {
              name: 'Test Org',
              organisationType: 'GOV',
              cftOrganisationID: 'O100000',
            },
          },
        ],
        hearingResponse: null,
      };

      const result = (component as any).hasHearingRequestObjectChanged();

      expect(HearingsUtils.setHearingChannelsForPaperHearing).toHaveBeenCalled();
      expect(result).toBe(false);
    });
  });

  function createSHVEntry() {
    const partiesSHV: PartyDetailsModel[] = [
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Smith',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0042', 'RA0043', 'RA0041'],
        },
      },
      {
        partyID: 'P2',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Doe',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0032', 'RA0033', 'RA0031', 'H00002'],
        },
      },
    ];
    return partiesSHV;
  }

  function createHMCEntry() {
    const partiesHMC: PartyDetailsModel[] = [
      {
        partyID: 'P2',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Doe',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0031', 'RA0033', 'RA0032', 'GA0001'],
        },
      },
      {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        partyName: 'Jane Smith',
        individualDetails: {
          title: 'Mrs',
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'inPerson',
          reasonableAdjustments: ['RA0041', 'RA0043', 'RA0042'],
        },
      },
    ];
    return partiesHMC;
  }
  function setAfterPageVisitValues() {
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesConfirmed: false,
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesConfirmed: false,
        participantAttendanceChangesRequired: false,
        participantAttendanceChangesConfirmed: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        partyDetailsAnyChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        hearingWindowChangesConfirmed: false,
        additionalInstructionsChangesRequired: false,
      },
    };
  }

  describe('pageVisitHearingWindowChangeExists', () => {
    // Helper function to setup component with specific hearing window/duration/priority values
    function setupHearingWindowTest(
      serviceHearingValues: Partial<ServiceHearingValuesModel>,
      hearingRequestValues: {
        hearingDetails?: {
          hearingWindow?: any;
          duration?: number | null;
          hearingPriorityType?: string | null;
        };
        partyDetails?: PartyDetailsModel[];
      },
      sectionsToDisplay: string[] = ['hearing-timing']
    ) {
      component.serviceHearingValuesModel = {
        ...component.serviceHearingValuesModel,
        hearingWindow: serviceHearingValues.hearingWindow,
        duration: serviceHearingValues.duration,
        hearingPriorityType: serviceHearingValues.hearingPriorityType,
        parties: serviceHearingValues.parties || [],
      };

      component.hearingRequestMainModel = {
        ...component.hearingRequestMainModel,
        hearingDetails: {
          ...component.hearingRequestMainModel.hearingDetails,
          hearingWindow: hearingRequestValues.hearingDetails?.hearingWindow,
          duration: hearingRequestValues.hearingDetails?.duration,
          hearingPriorityType: hearingRequestValues.hearingDetails?.hearingPriorityType,
        },
        partyDetails: hearingRequestValues.partyDetails || [],
      };

      component.hearingRequestToCompareMainModel = {
        ...component.hearingRequestToCompareMainModel,
        partyDetails: hearingRequestValues.partyDetails || [],
      };

      component.sectionsToDisplay = sectionsToDisplay;
    }

    beforeEach(() => {
      hearingsService.propertiesUpdatedOnPageVisit = {
        hearingId: 'h000001',
        caseFlags: null,
        parties: null,
        hearingWindow: null,
        afterPageVisit: {
          reasonableAdjustmentChangesConfirmed: false,
          reasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesRequired: false,
          nonReasonableAdjustmentChangesConfirmed: false,
          participantAttendanceChangesRequired: false,
          participantAttendanceChangesConfirmed: false,
          hearingWindowChangesRequired: false,
          hearingWindowChangesConfirmed: false,
          hearingFacilitiesChangesRequired: false,
          partyDetailsAnyChangesRequired: false,
          hearingUnavailabilityDatesChanged: false,
          additionalInstructionsChangesRequired: false,
        },
      };
    });

    it('should return false when hearing timing is not in sectionsToDisplay', () => {
      setupHearingWindowTest({}, {}, []);

      const result = (component as any).pageVisitHearingWindowChangeExists();

      expect(result).toBeFalse();
    });

    it('should return false when hearingWindowChangesConfirmed is true', () => {
      setupHearingWindowTest({}, {});
      hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.hearingWindowChangesConfirmed = true;

      const result = (component as any).pageVisitHearingWindowChangeExists();

      expect(result).toBeFalse();
    });

    describe('party unavailability dates checks', () => {
      it('should return true when party unavailability dates have changed', () => {
        const parties: PartyDetailsModel[] = [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            unavailabilityRanges: [
              {
                unavailableFromDate: '2024-01-01T09:00:00.000Z',
                unavailableToDate: '2024-01-05T09:00:00.000Z',
                unavailabilityType: UnavailabilityType.ALL_DAY,
              },
            ],
          },
        ];

        setupHearingWindowTest({ parties }, { partyDetails: parties });
        spyOn(HearingsUtils, 'hasPartyUnavailabilityDatesChanged').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeTrue();
      });

      it('should return false when party unavailability dates have not changed', () => {
        const parties: PartyDetailsModel[] = [
          {
            partyID: 'P1',
            partyType: PartyType.IND,
            partyRole: 'appellant',
            unavailabilityRanges: [],
          },
        ];

        setupHearingWindowTest({ parties }, { partyDetails: parties });
        spyOn(HearingsUtils, 'hasPartyUnavailabilityDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });
    });

    describe('hearing window checks with toCompareServiceHearingValueField', () => {
      it('should return true when hearingWindow is valid and dates have changed', () => {
        setupHearingWindowTest(
          {
            hearingWindow: {
              dateRangeStart: '2024-01-01T09:00:00.000Z',
              dateRangeEnd: '2024-01-10T09:00:00.000Z',
            },
          },
          {
            hearingDetails: {
              hearingWindow: {
                dateRangeStart: '2024-02-01T09:00:00.000Z',
                dateRangeEnd: '2024-02-10T09:00:00.000Z',
              },
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith(
          component.serviceHearingValuesModel.hearingWindow
        );
        expect(result).toBeTrue();
      });

      it('should return false when hearingWindow is valid but dates have not changed', () => {
        const hearingWindow = {
          dateRangeStart: '2024-01-01T09:00:00.000Z',
          dateRangeEnd: '2024-01-10T09:00:00.000Z',
        };

        setupHearingWindowTest({ hearingWindow }, { hearingDetails: { hearingWindow } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip hearing window check when hearingWindow is null', () => {
        setupHearingWindowTest({ hearingWindow: null }, { hearingDetails: { hearingWindow: null } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.hasHearingDatesChanged).not.toHaveBeenCalled();
        expect(result).toBeFalse();
      });

      it('should skip hearing window check when hearingWindow is undefined', () => {
        setupHearingWindowTest({ hearingWindow: undefined }, { hearingDetails: { hearingWindow: undefined } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.hasHearingDatesChanged).not.toHaveBeenCalled();
        expect(result).toBeFalse();
      });

      it('should skip hearing window check when hearingWindow is empty object', () => {
        setupHearingWindowTest({ hearingWindow: {} }, { hearingDetails: { hearingWindow: {} } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.hasHearingDatesChanged).not.toHaveBeenCalled();
        expect(result).toBeFalse();
      });
    });

    describe('duration checks with toCompareServiceHearingValueField', () => {
      it('should return true when duration is valid and has changed', () => {
        setupHearingWindowTest({ duration: 120 }, { hearingDetails: { duration: 60 } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith(120);
        expect(result).toBeTrue();
      });

      it('should return false when duration is valid but has not changed', () => {
        setupHearingWindowTest({ duration: 120 }, { hearingDetails: { duration: 120 } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip duration check when duration is null', () => {
        setupHearingWindowTest({ duration: null }, { hearingDetails: { duration: null } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip duration check when duration is undefined', () => {
        setupHearingWindowTest({ duration: undefined }, { hearingDetails: { duration: undefined } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip duration check when duration is 0', () => {
        setupHearingWindowTest({ duration: 0 }, { hearingDetails: { duration: 0 } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });
    });

    describe('hearingPriorityType checks with toCompareServiceHearingValueField', () => {
      it('should return true when hearingPriorityType is valid and has changed', () => {
        setupHearingWindowTest({ hearingPriorityType: 'Urgent' }, { hearingDetails: { hearingPriorityType: 'Standard' } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith('Urgent');
        expect(result).toBeTrue();
      });

      it('should return false when hearingPriorityType is valid but has not changed', () => {
        setupHearingWindowTest({ hearingPriorityType: 'Urgent' }, { hearingDetails: { hearingPriorityType: 'Urgent' } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip hearingPriorityType check when hearingPriorityType is null', () => {
        setupHearingWindowTest({ hearingPriorityType: null }, { hearingDetails: { hearingPriorityType: null } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip hearingPriorityType check when hearingPriorityType is undefined', () => {
        setupHearingWindowTest({ hearingPriorityType: undefined }, { hearingDetails: { hearingPriorityType: undefined } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should skip hearingPriorityType check when hearingPriorityType is empty string', () => {
        setupHearingWindowTest({ hearingPriorityType: '' }, { hearingDetails: { hearingPriorityType: '' } });
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });
    });

    describe('combined scenarios', () => {
      it('should return true when multiple fields have changed', () => {
        setupHearingWindowTest(
          {
            hearingWindow: { dateRangeStart: '2024-01-01T09:00:00.000Z' },
            duration: 120,
            hearingPriorityType: 'Urgent',
          },
          {
            hearingDetails: {
              hearingWindow: { dateRangeStart: '2024-02-01T09:00:00.000Z' },
              duration: 60,
              hearingPriorityType: 'Standard',
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValues(true, true, true);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeTrue();
      });

      it('should return false when all fields are invalid/null', () => {
        setupHearingWindowTest(
          {
            hearingWindow: null,
            duration: null,
            hearingPriorityType: null,
          },
          {
            hearingDetails: {
              hearingWindow: null,
              duration: null,
              hearingPriorityType: null,
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should return true when only one field is valid and changed', () => {
        setupHearingWindowTest(
          {
            hearingWindow: null,
            duration: 120,
            hearingPriorityType: null,
          },
          {
            hearingDetails: {
              hearingWindow: null,
              duration: 60,
              hearingPriorityType: null,
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValues(false, true, false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeTrue();
      });

      it('should return false when all valid fields have not changed', () => {
        setupHearingWindowTest(
          {
            hearingWindow: { dateRangeStart: '2024-01-01T09:00:00.000Z' },
            duration: 120,
            hearingPriorityType: 'Urgent',
          },
          {
            hearingDetails: {
              hearingWindow: { dateRangeStart: '2024-01-01T09:00:00.000Z' },
              duration: 120,
              hearingPriorityType: 'Urgent',
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValues(true, true, true);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(false);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        expect(result).toBeFalse();
      });

      it('should check each field in sequence and return true on first change', () => {
        setupHearingWindowTest(
          {
            hearingWindow: { dateRangeStart: '2024-01-01T09:00:00.000Z' },
            duration: 120,
            hearingPriorityType: 'Urgent',
          },
          {
            hearingDetails: {
              hearingWindow: { dateRangeStart: '2024-02-01T09:00:00.000Z' },
              duration: 120,
              hearingPriorityType: 'Urgent',
            },
          }
        );
        spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValues(true, true, true);
        spyOn(HearingsUtils, 'hasHearingDatesChanged').and.returnValue(true);

        const result = (component as any).pageVisitHearingWindowChangeExists();

        // Should return true after finding first change (hearingWindow)
        expect(result).toBeTrue();
      });
    });
  });
});
