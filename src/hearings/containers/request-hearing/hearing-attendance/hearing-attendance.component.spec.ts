import { Component, CUSTOM_ELEMENTS_SCHEMA, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AbstractControl, FormArray, FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ErrorMessage } from '@hmcts/ccd-case-ui-toolkit';
import { provideMockStore } from '@ngrx/store/testing';
import * as _ from 'lodash';
import { of } from 'rxjs';
import { MockRpxTranslatePipe } from '../../../../app/shared/test/mock-rpx-translate.pipe';
import { LovRefDataModel } from '../../../models/lovRefData.model';
import { initialState } from '../../../hearing.test.data';
import { ACTION, HearingChannelEnum, PartyType, RadioOptions, UnavailabilityType } from '../../../models/hearings.enum';
import { PartyDetailsModel } from '../../../models/partyDetails.model';
import { HearingsService } from '../../../services/hearings.service';
import { LovRefDataService } from '../../../services/lov-ref-data.service';
import { HearingsUtils } from '../../../utils/hearings.utils';
import { ValidatorsUtils } from '../../../utils/validators.utils';
import { HearingAttendanceComponent } from './hearing-attendance.component';
import { AmendmentLabelStatus } from '../../../models/hearingsUpdateMode.enum';

const refData: LovRefDataModel[] = [
  {
    key: 'INTER',
    value_en: 'In Person',
    value_cy: '',
    hint_text_en: 'In Person',
    hint_text_cy: '',
    lov_order: 1,
    parent_key: null,
    category_key: 'inPerson',
    parent_category: '',
    active_flag: 'Y',
    child_nodes: null,
    from: 'exui-default',
  },
  {
    key: 'TEL',
    value_en: 'Telephone',
    value_cy: '',
    hint_text_en: 'Telephone',
    hint_text_cy: '',
    lov_order: 2,
    parent_key: null,
    category_key: 'Telephone',
    parent_category: '',
    active_flag: 'Y',
    child_nodes: null,
    from: 'exui-default',
    selected: true,
  },
];

const partyDetailsFromLatestSHV: PartyDetailsModel[] = [
  {
    partyID: 'P1',
    partyName: 'Jane and Smiths',
    partyType: PartyType.IND,
    partyRole: 'appellant',
    individualDetails: {
      title: 'Miss',
      firstName: 'Jane',
      lastName: 'Smiths',
      reasonableAdjustments: ['RA0042', 'RA0053', 'RA0013', 'RA0016', 'RA0042', 'RA0009'],
      interpreterLanguage: 'PF0015',
      preferredHearingChannel: 'byVideo',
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
    partyName: 'DWP Org',
    partyType: PartyType.ORG,
    partyRole: 'claimant',
    organisationDetails: {
      name: 'DWP Org',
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
    partyID: 'P3',
    partyName: 'Mark and Boysons',
    partyType: PartyType.IND,
    partyRole: 'appellant',
    individualDetails: {
      title: 'Mr',
      firstName: 'Mark',
      lastName: 'Boysons',
      reasonableAdjustments: ['RA0042', 'RA0053', 'RA0013'],
      interpreterLanguage: 'PF0015',
      preferredHearingChannel: 'byVideo',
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

@Component({
  standalone: false,
  selector: 'exui-hearing-parties-title',
  template: '',
})
class MockHearingPartiesComponent {
  @Input() public error: ErrorMessage;
}

const hearingAttendanceInitialState = _.cloneDeep(initialState);

describe('HearingAttendanceComponent', () => {
  let component: HearingAttendanceComponent;
  let fixture: ComponentFixture<HearingAttendanceComponent>;
  const mockedHttpClient = jasmine.createSpyObj('HttpClient', ['get', 'post']);
  let hearingsService: HearingsService;
  const lovRefDataService = jasmine.createSpyObj('lovRefDataService', ['getListOfValues']);

  beforeEach(() => {
    hearingsService = new HearingsService(mockedHttpClient);
    hearingsService.navigateAction$ = of(ACTION.CONTINUE);
    const testInitialState = _.cloneDeep(hearingAttendanceInitialState);

    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule],
      declarations: [HearingAttendanceComponent, MockHearingPartiesComponent, MockRpxTranslatePipe],
      providers: [
        provideMockStore({ initialState: testInitialState }),
        { provide: HearingsService, useValue: hearingsService },
        { provide: LovRefDataService, useValue: lovRefDataService },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                hearingChannels: refData,
              },
            },
            fragment: of('point-to-me'),
          },
        },
        ValidatorsUtils,
        FormBuilder,
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(HearingAttendanceComponent);
    component = fixture.componentInstance;
    spyOn(component, 'prepareHearingRequestData').and.callThrough();
    spyOn(component, 'isFormValid').and.callThrough();
    lovRefDataService.getListOfValues.and.returnValue(of([]));
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render the paper hearing radios as one named group', () => {
    const radios = Array.from<HTMLInputElement>(fixture.nativeElement.querySelectorAll('#paperHearingYes, #paperHearingNo'));
    expect(radios.length).toBe(2);
    radios.forEach((radio) => expect(radio.getAttribute('name')).toBe('paperHearing'));
  });

  it('should call prepareHearingRequestData when executeAction is called with a valid form', () => {
    component.attendanceFormGroup.controls.estimation.setValue(1);
    (component.attendanceFormGroup.controls.parties as FormArray).controls.forEach((element) => {
      element.value.individualDetails.preferredHearingChannel = 'inperson';
    });
    (component.attendanceFormGroup.controls.hearingLevelChannels as FormArray).controls.forEach(
      (element: AbstractControl) => (element.value.selected = true)
    );
    component.executeAction(ACTION.CONTINUE);
    expect(component.prepareHearingRequestData).toHaveBeenCalled();
  });

  it('should NOT call prepareHearingRequestData when executeAction is called as form is invalid', () => {
    component.attendanceFormGroup.controls.estimation.setValue('10 days');
    component.attendanceFormGroup.controls.hearingLevelChannels.setErrors({ incoreect: true });
    component.executeAction(ACTION.CONTINUE);
    expect(component.prepareHearingRequestData).not.toHaveBeenCalled();
  });

  it('should update hearingRequestMainModel when executeAction and forms paperHearing is YES', () => {
    component.attendanceFormGroup.controls.paperHearing.setValue('Yes');
    component.executeAction(ACTION.CONTINUE);
    expect(component.hearingRequestMainModel.hearingDetails.hearingChannels).toEqual([HearingChannelEnum.ONPPR]);
  });

  it('should NOT call prepareHearingRequestData when executeAction action is BACK', () => {
    component.executeAction(ACTION.BACK);
    expect(component.prepareHearingRequestData).not.toHaveBeenCalled();
  });

  it('should set partyDetailsChangesConfirmed when preparing hearing request data for manual amendments', () => {
    component.hearingCondition = {
      mode: 'view-edit',
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: partyDetailsFromLatestSHV,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.prepareHearingRequestData();
    expect(hearingsService.propertiesUpdatedOnPageVisit.afterPageVisit.participantAttendanceChangesConfirmed).toEqual(true);
  });

  it('should get individual parties', () => {
    expect(component.getIndividualParties()[0].partyID).toEqual('P1');
  });

  it('should get organisation parties', () => {
    const organisationDetails = {
      name: 'DWP',
      organisationType: 'GOV',
      cftOrganisationID: 'O100000',
    };
    const organisationParties = component.getOrganisationParties();
    expect(organisationParties[0].organisationDetails).toEqual(organisationDetails);
  });

  it('should get hearing channels', () => {
    component.attendanceFormGroup.controls.paperHearing.setValue('No');
    expect(component.getHearingChannels()).toEqual(['TEL']);
    component.attendanceFormGroup.controls.paperHearing.setValue('Yes');
    expect(component.getHearingChannels()).toEqual(['ONPPRS']);
  });

  describe('The forms paperHearing', () => {
    it('should equal No as hearingChannels has NOT got ONPPRS', () => {
      fixture.detectChanges();
      expect(component.attendanceFormGroup.controls.paperHearing.value).toEqual('No');
    });
  });

  describe('The forms estimation', () => {
    it('should equal 3 as partyDetails is details', () => {
      fixture.detectChanges();
      expect(component.attendanceFormGroup.controls.estimation.value).toEqual(3);
    });
  });

  it('should return true when calling isFormValid for paper hearings', () => {
    component.attendanceFormGroup.controls.paperHearing.setValue(RadioOptions.YES);
    fixture.detectChanges();
    expect(component.isFormValid()).toEqual(true);
  });

  it('should true when calling isFormValid with partyChannel', () => {
    component.attendanceFormGroup.controls.estimation.setValue(1);
    (component.attendanceFormGroup.controls.parties as FormArray).controls.forEach((element: AbstractControl) => {
      element.value.individualDetails.preferredHearingChannel = 'inperson';
    });
    (component.attendanceFormGroup.controls.hearingLevelChannels as FormArray).controls.forEach(
      (element: AbstractControl) => (element.value.selected = true)
    );
    const formValid = component.isFormValid();
    expect((component.attendanceFormGroup.controls.parties as FormArray).length).toBeGreaterThan(0);
    expect(formValid).toEqual(true);
  });

  it('should false when calling isFormValid without partyChannel', () => {
    component.attendanceFormGroup.controls.estimation.setValue(1);
    (component.attendanceFormGroup.controls.parties as FormArray).controls.forEach((element) => {
      (element as FormGroup).controls.individualDetails.get('preferredHearingChannel').setValue(null);
    });
    const formValid = component.isFormValid();
    expect((component.attendanceFormGroup.controls.parties as FormArray).length).toBeGreaterThan(0);
    expect(formValid).toEqual(false);
  });

  it('should not consider the party details from in-memory object for create new hearing request journey', () => {
    component.hearingCondition = {
      mode: 'create',
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: partyDetailsFromLatestSHV,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(component.attendanceFormGroup.controls.parties.value.length).toEqual(2);
  });

  it('should set the party details from in-memory object when viewing or editing existing hearing request', () => {
    component.attendanceFormGroup.controls.parties = new FormArray([]);
    component.hearingCondition = {
      mode: 'view-edit',
    };
    component.ngOnInit();
    expect(component.attendanceFormGroup.controls.parties.value.length).toEqual(1);
  });

  it('should set the party details from the service values hearing model', () => {
    const newParty: PartyDetailsModel = {
      partyID: 'P5',
      partyType: PartyType.IND,
      partyRole: 'appellant',
      individualDetails: {
        title: 'Mr',
        firstName: 'Brian',
        lastName: 'May',
        preferredHearingChannel: 'inPerson',
        reasonableAdjustments: ['RA0042', 'SM0001'],
      },
      unavailabilityRanges: [
        {
          unavailableFromDate: '2021-12-10T09:00:00.000Z',
          unavailableToDate: '2021-12-31T09:00:00.000Z',
          unavailabilityType: UnavailabilityType.ALL_DAY,
        },
      ],
    };
    component.serviceHearingValuesModel.parties.push(newParty);

    component.attendanceFormGroup.controls.parties = new FormArray([]);
    component.hearingCondition = {
      mode: 'view-edit',
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: partyDetailsFromLatestSHV,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        participantAttendanceChangesConfirmed: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(component.attendanceFormGroup.controls.parties.value.length).toEqual(2);
    expect(component.attendanceFormGroup.controls.parties.value[1].partyID).toEqual('P5');
    expect(component.attendanceFormGroup.controls.parties.value[1].partyName).toEqual('Brian May');
    component.serviceHearingValuesModel.parties.pop();
  });

  it('should call initialiseFromHearingValuesForAmendments for manual amendments journey with party changes', () => {
    spyOn(component, 'initialiseFromHearingValuesForAmendments');
    component.hearingCondition = {
      mode: 'view-edit',
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: partyDetailsFromLatestSHV,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: true,
        participantAttendanceChangesRequired: true,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(component.initialiseFromHearingValuesForAmendments).toHaveBeenCalled();
  });

  it('should not call initialiseFromHearingValuesForAmendments for non-manual amendments journey', () => {
    spyOn(component, 'initialiseFromHearingValuesForAmendments');
    component.hearingCondition = {
      mode: 'view-edit',
    };
    hearingsService.propertiesUpdatedOnPageVisit = null;
    component.ngOnInit();
    expect(component.initialiseFromHearingValuesForAmendments).not.toHaveBeenCalled();
  });

  it('should not call initialiseFromHearingValuesForAmendments for non-manual amendments journey with party changes', () => {
    spyOn(component, 'initialiseFromHearingValuesForAmendments');
    component.hearingCondition = {
      mode: 'view-edit',
    };
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: true,
        nonReasonableAdjustmentChangesRequired: true,
        participantAttendanceChangesRequired: false,
        hearingWindowChangesRequired: true,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.ngOnInit();
    expect(component.initialiseFromHearingValuesForAmendments).not.toHaveBeenCalled();
  });

  it('should return the party details from hearing request main model', () => {
    spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(true);
    hearingsService.propertiesUpdatedOnPageVisit = {
      hearingId: 'h000001',
      caseFlags: null,
      parties: null,
      hearingWindow: null,
      afterPageVisit: {
        reasonableAdjustmentChangesRequired: false,
        nonReasonableAdjustmentChangesRequired: false,
        participantAttendanceChangesRequired: true,
        participantAttendanceChangesConfirmed: true,
        hearingWindowChangesRequired: false,
        hearingFacilitiesChangesRequired: false,
        hearingUnavailabilityDatesChanged: false,
        additionalInstructionsChangesRequired: false,
      },
    };
    component.initialiseFromHearingValuesForAmendments();
    expect(HearingsUtils.hasPartyNameChanged).toHaveBeenCalled();
    expect(component.attendanceFormGroup.controls.parties.value.length).toEqual(2);
  });

  describe('setPartyNameStatus', () => {
    let callSet: (id: string, status?: AmendmentLabelStatus | null) => void;

    beforeEach(() => {
      // access the private method for testing
      callSet = (id: string, status?: AmendmentLabelStatus | null) =>
        (component as any).setPartyNameStatus(id, status as AmendmentLabelStatus);
      // start each test with a clean map
      component.partyNameAmendmentStatusById = {};
    });

    it('sets the status for a new party id', () => {
      callSet('p1', AmendmentLabelStatus.ACTION_NEEDED);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.ACTION_NEEDED);
    });

    it('defaults to NONE when status is null', () => {
      callSet('p1', null);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.NONE);
    });

    it('defaults to NONE when status is undefined', () => {
      callSet('p1', undefined);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.NONE);
    });

    it('overwrites an existing status for the same id', () => {
      callSet('p1', AmendmentLabelStatus.NONE);
      callSet('p1', AmendmentLabelStatus.AMENDED);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.AMENDED);
    });

    it('does not affect other party ids', () => {
      callSet('p1', AmendmentLabelStatus.AMENDED);
      callSet('p2', AmendmentLabelStatus.ACTION_NEEDED);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.AMENDED);
      expect(component.partyNameAmendmentStatusById.p2).toBe(AmendmentLabelStatus.ACTION_NEEDED);
    });

    it('is idempotent when setting the same value repeatedly', () => {
      callSet('p1', AmendmentLabelStatus.NONE);
      callSet('p1', AmendmentLabelStatus.NONE);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.NONE);
    });

    it('last call wins for rapid successive updates', () => {
      callSet('p1', AmendmentLabelStatus.NONE);
      callSet('p1', AmendmentLabelStatus.AMENDED);
      callSet('p1', AmendmentLabelStatus.ACTION_NEEDED);
      expect(component.partyNameAmendmentStatusById.p1).toBe(AmendmentLabelStatus.ACTION_NEEDED);
    });
  });

  afterEach(() => {
    fixture.destroy();
  });
});

describe('HearingAttendanceComponent', () => {
  let component: HearingAttendanceComponent;
  let fixture: ComponentFixture<HearingAttendanceComponent>;
  const mockedHttpClient = jasmine.createSpyObj('HttpClient', ['get', 'post']);
  let hearingsService: HearingsService;
  const lovRefDataService = jasmine.createSpyObj('lovRefDataService', ['getListOfValues']);

  beforeEach(() => {
    hearingsService = new HearingsService(mockedHttpClient);
    hearingsService.navigateAction$ = of(ACTION.CONTINUE);
    const updatedInitialState = _.cloneDeep(hearingAttendanceInitialState);
    updatedInitialState.hearings.hearingRequest.hearingRequestMainModel.hearingDetails.hearingChannels = [
      'byPhone',
      HearingChannelEnum.ONPPR,
    ];
    updatedInitialState.hearings.hearingRequest.hearingRequestMainModel.partyDetails = [];

    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule],
      declarations: [HearingAttendanceComponent, MockHearingPartiesComponent, MockRpxTranslatePipe],
      providers: [
        provideMockStore({ initialState: updatedInitialState }),
        { provide: HearingsService, useValue: hearingsService },
        { provide: LovRefDataService, useValue: lovRefDataService },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                hearingChannels: refData,
              },
            },
            fragment: of('point-to-me'),
          },
        },
        ValidatorsUtils,
        FormBuilder,
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(HearingAttendanceComponent);
    component = fixture.componentInstance;
    lovRefDataService.getListOfValues.and.returnValue(of([]));
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('The forms paperHearing', () => {
    it('should equal Yes as hearingChannels has ONPPRS', () => {
      fixture.detectChanges();
      expect(component.attendanceFormGroup.controls.paperHearing.value).toEqual('Yes');
    });
  });

  describe('HearingAttendanceComponent setPartyChannelStatus', () => {
    let component: HearingAttendanceComponent;

    beforeEach(() => {
      component = Object.create(HearingAttendanceComponent.prototype);
      component.partyChannelAmendmentStatusById = {};
    });

    it('should set the status for a new party id', () => {
      (component as any).setPartyChannelStatus('p1', AmendmentLabelStatus.AMENDED);
      expect((component as any).partyChannelAmendmentStatusById.p1).toBe(AmendmentLabelStatus.AMENDED);
    });

    it('should default to NONE when status is null', () => {
      (component as any).setPartyChannelStatus('p2', null);
      expect((component as any).partyChannelAmendmentStatusById.p2).toBe(AmendmentLabelStatus.NONE);
    });

    it('should default to NONE when status is undefined', () => {
      (component as any).setPartyChannelStatus('p3', undefined);
      expect((component as any).partyChannelAmendmentStatusById.p3).toBe(AmendmentLabelStatus.NONE);
    });

    it('should overwrite an existing status for the same id', () => {
      (component as any).setPartyChannelStatus('p4', AmendmentLabelStatus.NONE);
      (component as any).setPartyChannelStatus('p4', AmendmentLabelStatus.AMENDED);
      expect((component as any).partyChannelAmendmentStatusById.p4).toBe(AmendmentLabelStatus.AMENDED);
    });

    it('should not affect other party ids', () => {
      (component as any).setPartyChannelStatus('p5', AmendmentLabelStatus.AMENDED);
      (component as any).setPartyChannelStatus('p6', AmendmentLabelStatus.ACTION_NEEDED);
      expect((component as any).partyChannelAmendmentStatusById.p5).toBe(AmendmentLabelStatus.AMENDED);
      expect((component as any).partyChannelAmendmentStatusById.p6).toBe(AmendmentLabelStatus.ACTION_NEEDED);
    });

    it('should be idempotent when setting the same value repeatedly', () => {
      (component as any).setPartyChannelStatus('p7', AmendmentLabelStatus.NONE);
      (component as any).setPartyChannelStatus('p7', AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById.p7).toBe(AmendmentLabelStatus.NONE);
    });

    it('last call wins for rapid successive updates', () => {
      (component as any).setPartyChannelStatus('p8', AmendmentLabelStatus.NONE);
      (component as any).setPartyChannelStatus('p8', AmendmentLabelStatus.AMENDED);
      (component as any).setPartyChannelStatus('p8', AmendmentLabelStatus.ACTION_NEEDED);
      expect((component as any).partyChannelAmendmentStatusById.p8).toBe(AmendmentLabelStatus.ACTION_NEEDED);
    });
  });

  describe('The forms estimation', () => {
    it('should equal 3 as partyDetails is empty', () => {
      fixture.detectChanges();
      expect(component.attendanceFormGroup.controls.estimation.value).toEqual(3);
    });
  });

  it('should correctly set amendment flags when setAmendmentFlags is called and not a paper hearing', () => {
    // We need to spy on the HearingsUtils methods that are called inside setAmendmentFlags
    spyOn(HearingsUtils, 'doArraysDiffer').and.returnValue(true);
    spyOn(HearingsUtils, 'hasHearingNumberChanged').and.returnValue(true);
    spyOn(HearingsUtils, 'hasPaperHearingChanged').and.returnValue(false);

    // We need access to the private method
    const setAmendmentFlagsMethod = spyOn<any>(component, 'setAmendmentFlags').and.callThrough();

    // Setup test data - channels with different configurations
    // Ensure this is NOT a paper hearing (no ONPPR and isPaperHearing is false)
    component.serviceHearingValuesModel.hearingChannels = ['INTER', 'TEL'];
    component.hearingRequestMainModel.hearingDetails.hearingChannels = ['INTER'];
    component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;
    component.hearingCondition = { mode: 'view-edit' };

    // Create a new FormArray with mock channels
    const mockChannels = [
      { key: 'INTER', selected: true, showAmendedLabel: false },
      { key: 'TEL', selected: false, showAmendedLabel: false },
      { key: 'VID', selected: true, showAmendedLabel: false },
    ];

    // Get FormBuilder from TestBed instead of using component's private property
    const fb = TestBed.inject(FormBuilder);

    // Create a new FormArray with FormGroups instead of directly assigning to value
    const formArray = new FormArray(
      mockChannels.map((channel) =>
        fb.group({
          key: channel.key,
          selected: channel.selected,
          showAmendedLabel: channel.showAmendedLabel,
          value_en: '',
          value_cy: '',
          hint_text_en: '',
          hint_text_cy: '',
          lov_order: 0,
          parent_key: null,
        })
      )
    );

    // Replace the hearingLevelChannels control with our new FormArray
    component.attendanceFormGroup.setControl('hearingLevelChannels', formArray);

    // Call ngOnInit which will call setAmendmentFlags
    component.ngOnInit();

    // Verify the method was called
    expect(setAmendmentFlagsMethod).toHaveBeenCalled();

    // Verify the flags were updated correctly
    expect(component.methodOfAttendanceChanged).toBe(true);
    expect(component.noOfPhysicalAttendeesChanged).toBe(true);
    expect(component.paperHearingChanged).toBe(false);

    // Verify the showAmendedLabel was set correctly for each channel
    // INTER is in defaults and selected (no amendment needed)
    expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
    // TEL is in defaults but not selected (amendment needed)
    expect(component.hearingLevelChannels[1].showAmendedLabel).toBeTrue();
    // VID is not in defaults but is selected (amendment needed)
    expect(component.hearingLevelChannels[2].showAmendedLabel).toBeTrue();

    // Verify hearingLevelChannels property was updated
    const formArrayValue = component.attendanceFormGroup.get('hearingLevelChannels').value;
    expect(component.hearingLevelChannels).toEqual(formArrayValue);
  });

  it('should not set method of attendance flags when it is a paper hearing', () => {
    // Spy on the HearingsUtils methods
    spyOn(HearingsUtils, 'hasPaperHearingChanged').and.returnValue(true);
    spyOn(HearingsUtils, 'doArraysDiffer').and.returnValue(true);
    spyOn(HearingsUtils, 'hasHearingNumberChanged').and.returnValue(true);

    // Setup test data for a paper hearing (includes ONPPR)
    component.serviceHearingValuesModel.hearingChannels = ['INTER', 'TEL'];
    component.hearingRequestMainModel.hearingDetails.hearingChannels = [HearingChannelEnum.ONPPR];
    component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;
    component.hearingCondition = { mode: 'view-edit' };

    // Create a new FormArray with mock channels
    const mockChannels = [
      { key: 'INTER', selected: true, showAmendedLabel: false },
      { key: 'TEL', selected: false, showAmendedLabel: false },
    ];

    const fb = TestBed.inject(FormBuilder);
    const formArray = new FormArray(
      mockChannels.map((channel) =>
        fb.group({
          key: channel.key,
          selected: channel.selected,
          showAmendedLabel: channel.showAmendedLabel,
          value_en: '',
          value_cy: '',
          hint_text_en: '',
          hint_text_cy: '',
          lov_order: 0,
          parent_key: null,
        })
      )
    );

    component.attendanceFormGroup.setControl('hearingLevelChannels', formArray);

    // Call ngOnInit which will call setAmendmentFlags
    component.ngOnInit();

    // Verify paperHearingChanged was set
    expect(component.paperHearingChanged).toBe(true);

    // Verify the method of attendance flags were NOT set (because it's a paper hearing)
    expect(HearingsUtils.doArraysDiffer).not.toHaveBeenCalled();
    expect(HearingsUtils.hasHearingNumberChanged).not.toHaveBeenCalled();

    // Verify the showAmendedLabel was NOT modified on channels
    expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
    expect(component.hearingLevelChannels[1].showAmendedLabel).toBeFalse();
  });

  it('should only set paperHearingChanged when isPaperHearing flag is true but no ONPPR in channels', () => {
    spyOn(HearingsUtils, 'hasPaperHearingChanged').and.returnValue(false);
    spyOn(HearingsUtils, 'doArraysDiffer').and.returnValue(false);
    spyOn(HearingsUtils, 'hasHearingNumberChanged').and.returnValue(false);

    // Setup: isPaperHearing flag is true, but hearingChannels doesn't include ONPPR
    component.serviceHearingValuesModel.hearingChannels = ['INTER', 'TEL'];
    component.hearingRequestMainModel.hearingDetails.hearingChannels = ['INTER', 'TEL'];
    component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;
    component.hearingCondition = { mode: 'view-edit' };

    const mockChannels = [{ key: 'INTER', selected: true, showAmendedLabel: false }];

    const fb = TestBed.inject(FormBuilder);
    const formArray = new FormArray(
      mockChannels.map((channel) =>
        fb.group({
          key: channel.key,
          selected: channel.selected,
          showAmendedLabel: channel.showAmendedLabel,
          value_en: '',
          value_cy: '',
          hint_text_en: '',
          hint_text_cy: '',
          lov_order: 0,
          parent_key: null,
        })
      )
    );

    component.attendanceFormGroup.setControl('hearingLevelChannels', formArray);

    component.ngOnInit();

    // Verify paperHearingChanged was checked
    expect(component.paperHearingChanged).toBe(false);

    // Verify the other flags were NOT set because isPaperHearing() returns YES
    expect(HearingsUtils.doArraysDiffer).not.toHaveBeenCalled();
    expect(HearingsUtils.hasHearingNumberChanged).not.toHaveBeenCalled();
  });

  describe('setPartyAmendmentFlags', () => {
    it('should set party name and channel status to AMENDED when changes detected and not paper hearing', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P1',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'video',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P1']).toBe(AmendmentLabelStatus.AMENDED);
      expect(component.partyChannelAmendmentStatusById['P1']).toBe(AmendmentLabelStatus.AMENDED);
    });

    it('should set party name and channel status to NONE when no changes detected and not paper hearing', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P2',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P2',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P2']).toBe(AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById['P2']).toBe(AmendmentLabelStatus.NONE);
    });

    it('should set channel status to NONE when toCompareServiceHearingValueField returns false', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P3',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P3',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: null,
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P3']).toBe(AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById['P3']).toBe(AmendmentLabelStatus.NONE);
      expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith(null);
    });

    it('should set channel status to NONE when toCompareServiceHearingValueField returns false for undefined', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P4',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P4',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: undefined,
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P4']).toBe(AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById['P4']).toBe(AmendmentLabelStatus.NONE);
      expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith(undefined);
    });

    it('should set channel status to NONE when toCompareServiceHearingValueField returns false for empty string', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P5',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P5',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: '',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P5']).toBe(AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById['P5']).toBe(AmendmentLabelStatus.NONE);
      expect(HearingsUtils.toCompareServiceHearingValueField).toHaveBeenCalledWith('');
    });

    it('should not set any status when it is a paper hearing', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = [HearingChannelEnum.ONPPR];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P6',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P6',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'Jane',
          lastName: 'Smith',
          preferredHearingChannel: 'video',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P6']).toBeUndefined();
      expect(component.partyChannelAmendmentStatusById['P6']).toBeUndefined();
      expect(HearingsUtils.hasPartyNameChanged).not.toHaveBeenCalled();
      expect(HearingsUtils.hasPartyHearingChannelChanged).not.toHaveBeenCalled();
      expect(HearingsUtils.toCompareServiceHearingValueField).not.toHaveBeenCalled();
    });

    it('should set party name to AMENDED and channel to NONE when only name changed', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P7',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P7',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'Jane',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P7']).toBe(AmendmentLabelStatus.AMENDED);
      expect(component.partyChannelAmendmentStatusById['P7']).toBe(AmendmentLabelStatus.NONE);
    });

    it('should set party channel to AMENDED and name to NONE when only channel changed', () => {
      spyOn(HearingsUtils, 'hasPartyNameChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'hasPartyHearingChannelChanged').and.returnValue(true);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(true);

      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const partyInHMC: PartyDetailsModel = {
        partyID: 'P8',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'inPerson',
        },
      } as any;

      const partyDetailsModel: PartyDetailsModel = {
        partyID: 'P8',
        partyType: PartyType.IND,
        partyRole: 'appellant',
        individualDetails: {
          firstName: 'John',
          lastName: 'Doe',
          preferredHearingChannel: 'video',
        },
      } as any;

      (component as any).setPartyAmendmentFlags(partyInHMC, partyDetailsModel);

      expect(component.partyNameAmendmentStatusById['P8']).toBe(AmendmentLabelStatus.NONE);
      expect(component.partyChannelAmendmentStatusById['P8']).toBe(AmendmentLabelStatus.AMENDED);
    });
  });

  describe('setAmendmentFlags - defaultHearingChannel.length > 0 check', () => {
    // Helper function to create a FormArray with mock channels
    function createMockChannelFormArray(channels: Array<{ key: string; selected: boolean; showAmendedLabel: boolean }>) {
      const fb = TestBed.inject(FormBuilder);
      return new FormArray(
        channels.map((channel) =>
          fb.group({
            key: channel.key,
            selected: channel.selected,
            showAmendedLabel: channel.showAmendedLabel,
            value_en: '',
            value_cy: '',
            hint_text_en: '',
            hint_text_cy: '',
            lov_order: 0,
            parent_key: null,
          })
        )
      );
    }

    // Helper function to setup component with hearing channels
    function setupComponentWithChannels(
      srvChannels: string[] | null | undefined,
      hmcChannels: string[],
      mockChannels: Array<{ key: string; selected: boolean; showAmendedLabel: boolean }>
    ) {
      spyOn(HearingsUtils, 'hasPaperHearingChanged').and.returnValue(false);
      spyOn(HearingsUtils, 'doArraysDiffer').and.returnValue(false);
      spyOn(HearingsUtils, 'toCompareServiceHearingValueField').and.returnValue(false);

      component.serviceHearingValuesModel.hearingChannels = srvChannels;
      component.hearingRequestMainModel.hearingDetails.hearingChannels = hmcChannels;
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;
      component.hearingCondition = { mode: 'view-edit' };

      const formArray = createMockChannelFormArray(mockChannels);
      component.attendanceFormGroup.setControl('hearingLevelChannels', formArray);
      component.ngOnInit();
    }

    it('should not set showAmendedLabel when defaultHearingChannel is empty', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'TEL', selected: false, showAmendedLabel: false },
      ];

      setupComponentWithChannels([], ['INTER'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeFalse();
    });

    it('should not set showAmendedLabel when defaultHearingChannel is null', () => {
      const mockChannels = [{ key: 'INTER', selected: true, showAmendedLabel: false }];

      setupComponentWithChannels(null, ['INTER'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
    });

    it('should not set showAmendedLabel when defaultHearingChannel is undefined', () => {
      const mockChannels = [{ key: 'INTER', selected: true, showAmendedLabel: false }];

      setupComponentWithChannels(undefined, ['INTER'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
    });

    it('should set showAmendedLabel to true when channel is in defaults but not selected', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'TEL', selected: false, showAmendedLabel: false },
      ];

      setupComponentWithChannels(['INTER', 'TEL'], ['INTER'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeTrue();
    });

    it('should set showAmendedLabel to true when channel is not in defaults but is selected', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'VID', selected: true, showAmendedLabel: false },
      ];

      setupComponentWithChannels(['INTER'], ['INTER', 'VID'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeTrue();
    });

    it('should set showAmendedLabel to false when channel is in defaults and is selected', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'TEL', selected: true, showAmendedLabel: false },
        { key: 'VID', selected: true, showAmendedLabel: false },
      ];

      setupComponentWithChannels(['INTER', 'TEL', 'VID'], ['INTER', 'TEL'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[2].showAmendedLabel).toBeFalse();
    });

    it('should set showAmendedLabel to false when channel is not in defaults and is not selected', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'TEL', selected: false, showAmendedLabel: false },
        { key: 'VID', selected: false, showAmendedLabel: false },
      ];

      setupComponentWithChannels(['INTER'], ['INTER'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[2].showAmendedLabel).toBeFalse();
    });

    it('should correctly set showAmendedLabel for multiple channels with mixed states', () => {
      const mockChannels = [
        { key: 'INTER', selected: true, showAmendedLabel: false },
        { key: 'TEL', selected: false, showAmendedLabel: false },
        { key: 'VID', selected: true, showAmendedLabel: false },
      ];

      setupComponentWithChannels(['INTER', 'TEL'], ['INTER', 'VID'], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeFalse();
      expect(component.hearingLevelChannels[1].showAmendedLabel).toBeTrue();
      expect(component.hearingLevelChannels[2].showAmendedLabel).toBeTrue();
    });

    it('should handle single channel in defaults that is not selected', () => {
      const mockChannels = [{ key: 'INTER', selected: false, showAmendedLabel: false }];

      setupComponentWithChannels(['INTER'], [], mockChannels);

      expect(component.hearingLevelChannels[0].showAmendedLabel).toBeTrue();
    });
  });

  describe('isPaperHearing', () => {
    it('should return Yes when hearingChannels includes ONPPR', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = [HearingChannelEnum.ONPPR];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should return Yes when isPaperHearing flag is true', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should return Yes when both hearingChannels includes ONPPR and isPaperHearing flag is true', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = [HearingChannelEnum.ONPPR, 'TEL'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should return No when hearingChannels does not include ONPPR and isPaperHearing flag is false', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.NO);
    });

    it('should return No when hearingChannels is empty and isPaperHearing flag is false', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = [];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.NO);
    });

    it('should return No when hearingChannels is null and isPaperHearing flag is false', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = null;
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.NO);
    });

    it('should return Yes when hearingChannels is null but isPaperHearing flag is true', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = null;
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should return No when hearingChannels is undefined and isPaperHearing flag is undefined', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = undefined;
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = undefined;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.NO);
    });

    it('should return Yes when hearingChannels includes ONPPR even if isPaperHearing flag is undefined', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = [HearingChannelEnum.ONPPR];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = undefined;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should return Yes when isPaperHearing flag is true even if hearingChannels is undefined', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = undefined;
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = true;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should handle hearingChannels with multiple values correctly when ONPPR is present', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID', HearingChannelEnum.ONPPR, 'INTER'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.YES);
    });

    it('should handle hearingChannels with multiple values correctly when ONPPR is not present', () => {
      component.hearingRequestMainModel.hearingDetails.hearingChannels = ['TEL', 'VID', 'INTER'];
      component.hearingRequestMainModel.hearingDetails.isPaperHearing = false;

      const result = (component as any).isPaperHearing();

      expect(result).toBe(RadioOptions.NO);
    });
  });

  afterEach(() => {
    fixture.destroy();
  });
});
