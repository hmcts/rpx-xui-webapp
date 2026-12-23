import { TestBed } from '@angular/core/testing';
import { provideMockActions } from '@ngrx/effects/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { Action } from '@ngrx/store';
import { cold, hot } from 'jasmine-marbles';
import { firstValueFrom, of, Subject, take, throwError } from 'rxjs';
import { Go } from '../../../app/store';
import { initialState } from '../../hearing.test.data';
import { CategoryType, MemberType, PartyType, RequirementType, UnavailabilityType } from '../../models/hearings.enum';
import { ServiceHearingValuesModel } from '../../models/serviceHearingValues.model';
import { HearingsService } from '../../services/hearings.service';
import * as hearingValuesActions from '../actions/hearing-values.action';
import { HearingValuesEffects } from './hearing-values.effects';

describe('Hearing Values Effects', () => {
  let actions$;
  let effects: HearingValuesEffects;
  const hearingsServiceMock = jasmine.createSpyObj('HearingsService', ['loadHearingValues']);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ initialState }),
        {
          provide: HearingsService,
          useValue: hearingsServiceMock,
        },
        HearingValuesEffects,
        provideMockActions(() => actions$),
      ],
    });
    effects = TestBed.inject(HearingValuesEffects);
  });

  describe('loadHearingValue$', () => {
    const SERVICE_HEARING_VALUES: ServiceHearingValuesModel = {
      caseId: '1234567890',
      hmctsServiceID: 'BBA3',
      hmctsInternalCaseName: 'Jane Smith vs DWP',
      publicCaseName: 'Jane Smith vs DWP',
      autoListFlag: false,
      hearingType: 'Final',
      hearingChannels: [],
      caseAdditionalSecurityFlag: false,
      caseCategories: [
        {
          categoryType: CategoryType.CaseType,
          categoryValue: 'BBA3-002',
        },
        {
          categoryType: CategoryType.CaseSubType,
          categoryValue: 'BBA3-002CC',
          categoryParent: 'BBA3-002',
        },
        {
          categoryType: CategoryType.CaseSubType,
          categoryValue: 'BBA3-002GC',
          categoryParent: 'BBA3-002',
        },
        {
          categoryType: CategoryType.CaseSubType,
          categoryValue: 'BBA3-002RC',
          categoryParent: 'BBA3-002',
        },
      ],
      caseDeepLink: 'https://manage-case.demo.platform.hmcts.net/',
      caserestrictedFlag: false,
      externalCaseReference: '',
      caseManagementLocationCode: '196538',
      caseSLAStartDate: '2021-05-05T09:00:00.000Z',
      hearingWindow: {
        dateRangeStart: '2021-11-23T09:00:00.000Z',
        dateRangeEnd: '2021-11-30T09:00:00.000Z',
        firstDateTimeMustBe: '',
      },
      duration: 45,
      hearingPriorityType: 'standard',
      numberOfPhysicalAttendees: 2,
      hearingInWelshFlag: false,
      hearingLocations: [],
      facilitiesRequired: [],
      listingComments: '',
      hearingRequester: '',
      privateHearingRequiredFlag: false,
      caseInterpreterRequiredFlag: false,
      panelRequirements: null,
      leadJudgeContractType: '',
      judiciary: {
        roleType: [''],
        authorisationTypes: [''],
        authorisationSubType: [''],
        panelComposition: [
          {
            memberType: '',
            count: 1,
          },
        ],
        judiciaryPreferences: [
          {
            memberID: 'p1000000',
            memberType: MemberType.JUDGE,
            requirementType: RequirementType.EXCLUDE,
          },
        ],
        judiciarySpecialisms: [''],
      },
      hearingIsLinkedFlag: false,
      parties: [
        {
          partyID: 'P1',
          partyName: 'Jane and Smith',
          partyType: PartyType.IND,
          partyRole: 'appellant',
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
          partyName: 'DWP',
          partyType: PartyType.ORG,
          partyRole: 'claimant',
          unavailabilityRanges: [
            {
              unavailableFromDate: '2021-12-20T09:00:00.000Z',
              unavailableToDate: '2021-12-31T09:00:00.000Z',
              unavailabilityType: UnavailabilityType.ALL_DAY,
            },
          ],
        },
      ],
      caseFlags: {
        flags: [
          {
            partyId: 'P1',
            partyName: 'Jane and Smith',
            flagId: 'Language Interpreter',
            flagDescription: 'Spanish interpreter required',
            flagStatus: 'ACTIVE',
          },
          {
            partyId: 'P2',
            partyName: 'DWP',
            flagId: 'case flag 1',
            flagDescription: 'case flag 1 description',
            flagStatus: 'ACTIVE',
          },
        ],
        flagAmendURL: '/',
      },
      screenFlow: [],
      vocabulary: [
        {
          word1: '',
        },
      ],
    };

    it('should return a response with service hearing values', () => {
      hearingsServiceMock.loadHearingValues.and.returnValue(of(SERVICE_HEARING_VALUES));
      const action = new hearingValuesActions.LoadHearingValues({ jurisdictionId: 'IA', caseReference: '1111222233334444' });
      const completion = new hearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES);
      actions$ = hot('-a', { a: action });
      const expected = cold('-b', { b: completion });
      expect(effects.loadHearingValue$).toBeObservable(expected);
    });

    it('returns an inline failure with its request ID and never emits a redirect', () => {
      const failure = { status: 500, message: 'SHV unavailable' };
      const store = TestBed.inject(MockStore);
      const dispatchSpy = spyOn(store, 'dispatch');
      hearingsServiceMock.loadHearingValues.and.returnValue(throwError(() => failure));
      actions$ = of(
        new hearingValuesActions.LoadHearingValues(
          { jurisdictionId: 'IA', caseReference: '1111222233334444' },
          { requestId: 'tab-retry', redirectOnError: false }
        )
      );
      const emitted: Action[] = [];
      effects.loadHearingValue$.subscribe((action) => emitted.push(action));
      expect(emitted).toEqual([new hearingValuesActions.LoadHearingValuesFailure(failure, 'tab-retry')]);
      expect(dispatchSpy).not.toHaveBeenCalled();
    });

    it('preserves redirects for existing journeys that do not opt into inline errors', () => {
      const failure = { status: 500, message: 'SHV unavailable' };
      const dispatchSpy = spyOn(TestBed.inject(MockStore), 'dispatch');
      hearingsServiceMock.loadHearingValues.and.returnValue(throwError(() => failure));
      actions$ = of(
        new hearingValuesActions.LoadHearingValues({
          jurisdictionId: 'IA',
          caseReference: '1111222233334444',
          caseType: 'Asylum',
        })
      );
      const emitted: Action[] = [];
      effects.loadHearingValue$.subscribe((action) => emitted.push(action));
      expect(dispatchSpy).toHaveBeenCalledOnceWith(new hearingValuesActions.LoadHearingValuesFailure(failure));
      expect(emitted).toEqual([new Go({ path: ['/cases/case-details/IA/Asylum/1111222233334444/hearings'] })]);
    });

    it('retains the request ID on success and can recover after an inline failure', () => {
      const subject = new Subject<hearingValuesActions.LoadHearingValues>();
      actions$ = subject;
      const failure = { status: 500, message: 'SHV unavailable' };
      hearingsServiceMock.loadHearingValues.and.returnValues(
        throwError(() => failure),
        of(SERVICE_HEARING_VALUES)
      );
      const emitted: Action[] = [];
      const subscription = effects.loadHearingValue$.subscribe((action) => emitted.push(action));
      subject.next(
        new hearingValuesActions.LoadHearingValues(
          { jurisdictionId: 'IA', caseReference: '123' },
          { requestId: 'first', redirectOnError: false }
        )
      );
      subject.next(
        new hearingValuesActions.LoadHearingValues(
          { jurisdictionId: 'IA', caseReference: '123' },
          { requestId: 'retry', redirectOnError: false }
        )
      );
      expect(emitted).toEqual([
        new hearingValuesActions.LoadHearingValuesFailure(failure, 'first'),
        new hearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES, 'retry'),
      ]);
      subscription.unsubscribe();
    });

    it('should use payload to override caseInfo values', async () => {
      hearingsServiceMock.loadHearingValues.and.returnValue(of(SERVICE_HEARING_VALUES));

      const action = new hearingValuesActions.LoadHearingValues({
        jurisdictionId: 'OVERRIDE_JURIS',
        caseReference: '9999000011112222',
      });

      actions$ = of(action);

      await firstValueFrom(effects.loadHearingValue$.pipe(take(1)));
      expect(hearingsServiceMock.loadHearingValues).toHaveBeenCalledWith('OVERRIDE_JURIS', '9999000011112222');
    });

    it('should ignore a slow Hearing A response after navigating to Hearing B', () => {
      const actionsSubject = new Subject<hearingValuesActions.LoadHearingValues>();
      const hearingAResponse = new Subject<ServiceHearingValuesModel>();
      const hearingBResponse = new Subject<ServiceHearingValuesModel>();
      const hearingA = { caseId: 'CASE-A' } as ServiceHearingValuesModel;
      const hearingB = { caseId: 'CASE-B' } as ServiceHearingValuesModel;
      const emittedActions: Action[] = [];

      actions$ = actionsSubject;
      hearingsServiceMock.loadHearingValues.and.returnValues(hearingAResponse, hearingBResponse);
      const subscription = effects.loadHearingValue$.subscribe((action) => emittedActions.push(action));

      actionsSubject.next(new hearingValuesActions.LoadHearingValues({ jurisdictionId: 'IA', caseReference: 'CASE-A' }));
      actionsSubject.next(new hearingValuesActions.LoadHearingValues({ jurisdictionId: 'IA', caseReference: 'CASE-B' }));
      hearingAResponse.next(hearingA);

      expect(emittedActions).toEqual([]);

      hearingBResponse.next(hearingB);

      expect(emittedActions).toEqual([new hearingValuesActions.LoadHearingValuesSuccess(hearingB)]);
      expect(hearingsServiceMock.loadHearingValues).toHaveBeenCalledWith('IA', 'CASE-B');
      subscription.unsubscribe();
    });

    it('should still load hearing values when payload has empty jurisdictionId/caseReference', async () => {
      hearingsServiceMock.loadHearingValues.and.returnValue(of(SERVICE_HEARING_VALUES));

      const action = new hearingValuesActions.LoadHearingValues({
        jurisdictionId: undefined,
        caseReference: '',
      });

      actions$ = of(action);

      await firstValueFrom(effects.loadHearingValue$.pipe(take(1)));
      expect(hearingsServiceMock.loadHearingValues).toHaveBeenCalledWith('IA', '1111222233334444');
    });
  });

  describe('handleError', () => {
    const caseInfo = {
      caseReference: '1111222233334444',
      caseType: 'PRLAPPS',
      jurisdictionId: 'PRIVATELAW',
    };
    it('should handle 500', () => {
      const action$ = HearingValuesEffects.handleError(
        {
          status: 500,
          message: 'error',
        },
        caseInfo
      );
      action$.subscribe((action) =>
        expect(action).toEqual(new Go({ path: ['/cases/case-details/PRIVATELAW/PRLAPPS/1111222233334444/hearings'] }))
      );
    });

    it('should handle 4xx related errors', () => {
      const action$ = HearingValuesEffects.handleError(
        {
          status: 403,
          message: 'error',
        },
        caseInfo
      );
      action$.subscribe((action) =>
        expect(action).toEqual(new Go({ path: ['/cases/case-details/PRIVATELAW/PRLAPPS/1111222233334444/hearings'] }))
      );
    });
  });
});
