import { CategoryType, MemberType, PartyType, RequirementType, UnavailabilityType } from '../../models/hearings.enum';
import { HearingValuesStateData } from '../../models/hearingValuesStateData';
import { ServiceHearingValuesModel } from '../../models/serviceHearingValues.model';
import { HttpError } from '../../../models/httpError.model';
import * as fromHearingValuesActions from '../actions/hearing-values.action';
import * as fromHearingValuesReducer from './hearing-values.reducer';

const CASE_INFO_STORE_VALUE = {
  jurisdictionId: '',
  caseReference: '',
  hearingId: '',
};

const SERVICE_HEARING_VALUES: ServiceHearingValuesModel = {
  caseId: '1234567890',
  hmctsServiceID: 'BBA3',
  hearingChannels: [],
  hmctsInternalCaseName: 'Jane Smith vs DWP',
  publicCaseName: 'Jane Smith vs DWP',
  autoListFlag: false,
  hearingType: 'Final',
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
    firstDateTimeMustBe: '2021-12-01T09:00:00.000Z',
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

describe('Hearing Values Reducer', () => {
  describe('Actions', () => {
    // Check testing
    describe('Reset action', () => {
      it('should set correct object', () => {
        const initialState = fromHearingValuesReducer.initialHearingValuesState;
        const action = new fromHearingValuesActions.ResetHearingValues();
        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(initialState, action);
        expect(hearingsState).toEqual(initialState);
      });

      it('should preserve the current case context when hearing values are reset', () => {
        const currentState: HearingValuesStateData = {
          ...fromHearingValuesReducer.initialHearingValuesState,
          caseInfo: {
            jurisdictionId: 'CIVIL',
            caseReference: '1111222233334444',
            caseType: 'CIVIL',
            hearingId: '1234567890',
          },
        };

        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(
          currentState,
          new fromHearingValuesActions.ResetHearingValues()
        );

        expect(hearingsState.caseInfo).toEqual(currentState.caseInfo);
        expect(hearingsState.serviceHearingValuesModel).toBeNull();
      });

      it('should clear case context when the case context reset action is dispatched', () => {
        const currentState: HearingValuesStateData = {
          ...fromHearingValuesReducer.initialHearingValuesState,
          caseInfo: {
            jurisdictionId: 'CIVIL',
            caseReference: '1111222233334444',
          },
        };

        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(
          currentState,
          new fromHearingValuesActions.ResetJurisdictionAndCaseRef()
        );

        expect(hearingsState.caseInfo).toBeNull();
      });
    });

    it('tracks a pending load and clears its error until it completes', () => {
      const load = new fromHearingValuesActions.LoadHearingValues(
        { jurisdictionId: 'IA', caseReference: '123' },
        { requestId: 'tab-load', redirectOnError: false }
      );
      const pending = fromHearingValuesReducer.hearingValuesReducer(
        {
          ...fromHearingValuesReducer.initialHearingValuesState,
          lastError: { status: 500, message: 'Previous failure' },
        },
        load
      );
      expect(pending.isLoading).toBeTrue();
      expect(pending.requestId).toBe('tab-load');
      expect(pending.lastError).toBeNull();
      const success = fromHearingValuesReducer.hearingValuesReducer(
        pending,
        new fromHearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES, 'tab-load')
      );
      expect(success.isLoading).toBeFalse();
      expect(success.requestId).toBe('tab-load');
      const failure = fromHearingValuesReducer.hearingValuesReducer(
        pending,
        new fromHearingValuesActions.LoadHearingValuesFailure({ status: 500, message: 'Failed' }, 'tab-load')
      );
      expect(failure.isLoading).toBeFalse();
      expect(failure.requestId).toBe('tab-load');
    });

    it('ignores stale responses from a superseded load', () => {
      const pending = fromHearingValuesReducer.hearingValuesReducer(
        undefined,
        new fromHearingValuesActions.LoadHearingValues(
          { jurisdictionId: 'IA', caseReference: '123' },
          { requestId: 'current-load' }
        )
      );
      expect(
        fromHearingValuesReducer.hearingValuesReducer(
          pending,
          new fromHearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES, 'old-load')
        )
      ).toBe(pending);
      expect(
        fromHearingValuesReducer.hearingValuesReducer(
          pending,
          new fromHearingValuesActions.LoadHearingValuesFailure({ status: 500, message: 'Failed' }, 'old-load')
        )
      ).toBe(pending);
    });

    describe('Load service hearing values success action', () => {
      it('should set correct object', () => {
        const action = new fromHearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES);
        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(
          fromHearingValuesReducer.initialHearingValuesState,
          action
        );
        expect(hearingsState.serviceHearingValuesModel).toEqual(SERVICE_HEARING_VALUES);
      });

      it('should call error response action', () => {
        const initialHearingValuesState: HearingValuesStateData = {
          serviceHearingValuesModel: null,
          caseInfo: null,
          lastError: {
            status: 403,
            errors: null,
            message: 'Http failure response: 403 Forbidden',
          },
        };
        const action = new fromHearingValuesActions.LoadHearingValuesFailure(initialHearingValuesState.lastError);
        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(initialHearingValuesState, action);
        expect(hearingsState).toEqual({ ...fromHearingValuesReducer.initialHearingValuesState, ...initialHearingValuesState });
      });

      it('should return empty state on error after success', () => {
        const action = new fromHearingValuesActions.LoadHearingValuesSuccess(SERVICE_HEARING_VALUES);
        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(
          fromHearingValuesReducer.initialHearingValuesState,
          action
        );
        expect(hearingsState.serviceHearingValuesModel).toEqual(SERVICE_HEARING_VALUES);
        const ERROR_403: HttpError = {
          status: 403,
          errors: null,
          message: 'Http failure response: 403 Forbidden',
        };
        const currState: HearingValuesStateData = {
          serviceHearingValuesModel: SERVICE_HEARING_VALUES,
          caseInfo: CASE_INFO_STORE_VALUE,
          lastError: null,
        };

        const finalState: HearingValuesStateData = {
          serviceHearingValuesModel: null,
          caseInfo: { jurisdictionId: '', caseReference: '', hearingId: '' },
          lastError: ERROR_403,
        };

        const action2 = new fromHearingValuesActions.LoadHearingValuesFailure(ERROR_403);
        const hearingsState2 = fromHearingValuesReducer.hearingValuesReducer(currState, action2);
        expect(hearingsState2).toEqual({ ...fromHearingValuesReducer.initialHearingValuesState, ...finalState });
      });

      it('should replace Hearing A values with Hearing B values', () => {
        const hearingA = { caseId: 'CASE-A' } as ServiceHearingValuesModel;
        const hearingB = { caseId: 'CASE-B' } as ServiceHearingValuesModel;

        const hearingAState = fromHearingValuesReducer.hearingValuesReducer(
          fromHearingValuesReducer.initialHearingValuesState,
          new fromHearingValuesActions.LoadHearingValuesSuccess(hearingA)
        );
        const hearingBState = fromHearingValuesReducer.hearingValuesReducer(
          hearingAState,
          new fromHearingValuesActions.LoadHearingValuesSuccess(hearingB)
        );

        expect(hearingBState.serviceHearingValuesModel).toEqual(hearingB);
        expect(hearingBState.serviceHearingValuesModel).not.toEqual(hearingA);
      });

      it('should clear old hearing values when the new hearing load fails', () => {
        const currentCase = {
          jurisdictionId: 'CIVIL',
          caseReference: 'CASE-B',
          caseType: 'CIVIL',
        };
        const hearingA = { caseId: 'CASE-A' } as ServiceHearingValuesModel;
        const stateWithOldValues = fromHearingValuesReducer.hearingValuesReducer(
          {
            ...fromHearingValuesReducer.initialHearingValuesState,
            caseInfo: currentCase,
          },
          new fromHearingValuesActions.LoadHearingValuesSuccess(hearingA)
        );
        const failure = {
          status: 500,
          errors: null,
          message: 'Unable to load Hearing B',
        };

        const failedState = fromHearingValuesReducer.hearingValuesReducer(
          stateWithOldValues,
          new fromHearingValuesActions.LoadHearingValuesFailure(failure)
        );

        expect(failedState.serviceHearingValuesModel).toBeNull();
        expect(failedState.caseInfo).toEqual(currentCase);
        expect(failedState.lastError).toEqual(failure);
      });
    });
    describe('reset hearing actuals last error action', () => {
      it('should set correct object', () => {
        const initialHearingValuesState: HearingValuesStateData = {
          serviceHearingValuesModel: null,
          caseInfo: null,
          lastError: {
            status: 403,
            errors: null,
            message: 'Http failure response: 403 Forbidden',
          },
        };
        const action = new fromHearingValuesActions.ResetHearingValuesLastError();
        const hearingsState = fromHearingValuesReducer.hearingValuesReducer(initialHearingValuesState, action);
        expect(hearingsState.lastError).toEqual(null);
      });
    });
  });
});
