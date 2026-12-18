import { MatDialogModule } from '@angular/material/dialog';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { Store } from '@ngrx/store';
import { provideMockStore } from '@ngrx/store/testing';
import { of } from 'rxjs';
import { MockRpxTranslatePipe } from '../../../app/shared/test/mock-rpx-translate.pipe';
import { initialState } from '../../hearing.test.data';
import { ACTION } from '../../models/hearings.enum';
import { HearingsService } from '../../services/hearings.service';
import * as fromHearingStore from '../../store';
import * as hearingActualsActions from '../../store/actions/hearing-actuals.action';
import * as hearingRequestActions from '../../store/actions/hearing-request.action';
import { AbstractPageFlow } from '../../utils/abstract-page-flow';
import { HearingActualsComponent } from './hearing-actuals.component';
import { HearingCancellationService } from '../../services/hearing-cancellation.service';

describe('RequestHearingComponent', () => {
  let component: HearingActualsComponent;
  let fixture: ComponentFixture<HearingActualsComponent>;

  let mockStore: any;
  const mockPageFlow = jasmine.createSpyObj('PageFlow', ['getCurrentPage']);
  const mockedHttpClient = jasmine.createSpyObj('HttpClient', ['get', 'post']);
  const hearingsService = new HearingsService(mockedHttpClient);
  hearingsService.navigateAction$ = of(ACTION.CONTINUE);
  const hearingActualsInitialState = {
    ...initialState,
    hearings: {
      ...initialState.hearings,
      hearingValues: {
        ...initialState.hearings.hearingValues,
        caseInfo: { caseReference: '1111222233334444', jurisdictionId: 'IA', caseType: 'Asylum' },
      },
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule, RouterTestingModule],
      declarations: [HearingActualsComponent, MockRpxTranslatePipe],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        { provide: AbstractPageFlow, useValue: mockPageFlow },
        { provide: ActivatedRoute, useValue: { params: of({ id: 'h100001' }) } },
        provideMockStore({ initialState: hearingActualsInitialState }),
        { provide: HearingsService, useValue: hearingsService },
      ],
    }).compileComponents();
    mockStore = TestBed.inject(Store);
    fixture = TestBed.createComponent(HearingActualsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should wait for confirmation before leaving the current page', () => {
    spyOn(TestBed.inject(HearingCancellationService), 'confirm');
    const navigateSpy = spyOn(TestBed.inject(Router), 'navigate');

    component.onCancel();

    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should dispatch hearing request and hearing actuals with case reference from hearingValues store', () => {
    const dispatchSpy = spyOn(mockStore, 'dispatch');

    component.ngOnInit();

    expect(dispatchSpy).toHaveBeenCalledWith(new hearingActualsActions.SetHearingActualsEditMode(false));
    expect(dispatchSpy).toHaveBeenCalledWith(
      new hearingRequestActions.LoadHearingRequest({
        hearingID: 'h100001',
        targetURL: '',
        caseRef: '1111222233334444',
      })
    );
    expect(dispatchSpy).toHaveBeenCalledWith(
      new hearingActualsActions.GetHearingActuals({
        id: 'h100001',
        caseRef: '1111222233334444',
      })
    );
  });

  it('should navigate back to the case hearings page when cancelled', () => {
    spyOn(TestBed.inject(HearingCancellationService), 'confirm').and.callFake((onConfirmed) => onConfirmed());
    const navigateSpy = spyOn(TestBed.inject(Router), 'navigate');
    (component as any).caseInfo = { caseReference: '1111222233334444', jurisdictionId: 'IA', caseType: 'Asylum' };

    component.onCancel();

    expect(navigateSpy).toHaveBeenCalledWith(['/', 'cases', 'case-details', 'IA', 'Asylum', '1111222233334444', 'hearings']);
  });

  it('should reset hearing actuals and hearing request when leaving the standard actuals journey', () => {
    const dispatchSpy = spyOn(mockStore, 'dispatch');

    component.ngOnDestroy();

    expect(dispatchSpy).toHaveBeenCalledWith(new hearingActualsActions.ResetHearingActuals());
    expect(dispatchSpy).toHaveBeenCalledWith(new hearingRequestActions.ResetHearingRequest());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingRequestToCompare());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingLinks());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingConditions());
  });

  it('should retain the hearing request when returning to an existing hearing summary', () => {
    const dispatchSpy = spyOn(mockStore, 'dispatch');
    component['retainHearingRequestOnExit'] = true;

    component.ngOnDestroy();

    expect(dispatchSpy).toHaveBeenCalledWith(new hearingActualsActions.ResetHearingActuals());
    expect(dispatchSpy).not.toHaveBeenCalledWith(new hearingRequestActions.ResetHearingRequest());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingRequestToCompare());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingLinks());
    expect(dispatchSpy).toHaveBeenCalledWith(new fromHearingStore.ResetHearingConditions());
  });

  it('should enable deferred updates for a finalised hearing edit journey', () => {
    const dispatchSpy = spyOn(mockStore, 'dispatch');
    spyOn(TestBed.inject(Router), 'getCurrentNavigation').and.returnValue({
      extras: { state: { isFinalisedEditMode: true } },
    } as any);

    component.ngOnInit();

    expect(dispatchSpy).toHaveBeenCalledWith(new hearingActualsActions.SetHearingActualsEditMode(true));
    const actions = dispatchSpy.calls.allArgs().map(([action]) => action);
    const resetIndex = actions.findIndex((action) => action instanceof hearingActualsActions.ResetHearingActuals);
    const editModeIndex = actions.findIndex((action) => action instanceof hearingActualsActions.SetHearingActualsEditMode);
    expect(resetIndex).toBeGreaterThanOrEqual(0);
    expect(editModeIndex).toBeGreaterThan(resetIndex);
  });

  afterEach(() => {
    fixture.destroy();
  });
});
