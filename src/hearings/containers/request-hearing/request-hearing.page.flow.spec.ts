import { ActivatedRoute } from '@angular/router';
import * as _ from 'lodash';
import { of } from 'rxjs';
import { caseFlagsRefData, initialState } from '../../hearing.test.data';
import { HearingRequestMainModel } from '../../models/hearingRequestMain.model';
import { ACTION } from '../../models/hearings.enum';
import { HearingsService } from '../../services/hearings.service';
import * as fromHearingStore from '../../store';
import { RequestHearingPageFlow } from './request-hearing.page.flow';

class RequestHearingPageFlowSpec extends RequestHearingPageFlow {
  public executeAction(action: ACTION): void {
    super.navigateAction(action);
  }
}

describe('RequestHearingPageFlow', () => {
  const hearingState = {
    hearingList: {
      hearingListMainModel: [
        {
          hmctsServiceID: 'BBA3',
        },
      ],
    },
    hearingValues: {
      serviceHearingValuesModel: {
        hmctsServiceID: 'BBA3',
        autoListFlag: false,
        hearingType: 'Final',
        lastError: null,
      },
      lastError: null,
    },
    hearingRequest: {
      hearingRequestMainModel: {
        requestDetails: null,
        hearingDetails: {
          duration: 1,
          hearingType: '',
          hearingLocations: [],
          hearingWindow: null,
          panelRequirements: null,
          autolistFlag: false,
          hearingPriorityType: '',
          hearingInWelshFlag: true,
          amendReasonCodes: null,
          hearingChannels: [],
          listingAutoChangeReasonCode: null,
        },
        partyDetails: [],
      },
    },
    hearingRequestToCompare: {
      hearingRequestMainModel: {
        requestDetails: null,
        hearingDetails: {
          duration: 1,
          hearingType: '',
          hearingLocations: [],
          hearingWindow: null,
          panelRequirements: null,
          autolistFlag: false,
          hearingPriorityType: '',
          hearingInWelshFlag: true,
          amendReasonCodes: null,
          hearingChannels: [],
          listingAutoChangeReasonCode: null,
        },
        partyDetails: [],
      },
    },
    hearingConditions: null,
  };
  let requestHearingPageFlow;
  const mockStore = jasmine.createSpyObj('Store', ['pipe', 'dispatch']);

  const mockedHttpClient = jasmine.createSpyObj('HttpClient', ['get', 'post']);
  const hearingsService = new HearingsService(mockedHttpClient);
  hearingsService.navigateAction$ = of(ACTION.CONTINUE);
  const mockFeatureToggleService = jasmine.createSpyObj('FeatureToggleService', ['isEnabled']);

  beforeEach(() => {
    mockStore.pipe.and.returnValue(of(hearingState));
    requestHearingPageFlow = new RequestHearingPageFlowSpec(mockStore, hearingsService, mockFeatureToggleService);
  });

  it('should report rejected form validation once per continue attempt without logging error text', () => {
    const telemetry = jasmine.createSpyObj('telemetry', ['recordAction', 'recordValidationFailure']);
    const source = new HearingsService(mockedHttpClient, telemetry);
    class InvalidFlow extends RequestHearingPageFlow {
      public validationErrors = [];
      public executeAction(): void {
        this.validationErrors = [
          { id: 'private-case', message: 'private-form-value' },
          { id: 'private-hearing', message: 'private-name' },
        ];
      }
    }
    const flow = new InvalidFlow(mockStore, source, mockFeatureToggleService);
    source.navigateAction(ACTION.CONTINUE);
    expect(telemetry.recordValidationFailure).toHaveBeenCalledOnceWith('form', 2);
    expect(telemetry.recordAction).toHaveBeenCalledOnceWith('continue');
    source.navigateAction(ACTION.CONTINUE);
    expect(telemetry.recordValidationFailure).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(telemetry.recordValidationFailure.calls.allArgs())).not.toContain('private-');
    flow.unsubscribe();
  });

  it('should not report validation for successful navigation or back actions', () => {
    const telemetry = jasmine.createSpyObj('telemetry', ['recordAction', 'recordValidationFailure']);
    const source = new HearingsService(mockedHttpClient, telemetry);
    const flow = new RequestHearingPageFlowSpec(mockStore, source, mockFeatureToggleService);
    Object.assign(flow, { validationErrors: [{ message: 'old-backend-error' }] });
    source.navigateAction(ACTION.CONTINUE);
    source.navigateAction(ACTION.BACK);
    expect(telemetry.recordValidationFailure).not.toHaveBeenCalled();
    flow.unsubscribe();
  });

  it('should navigate continue', () => {
    requestHearingPageFlow.navigateAction(ACTION.CONTINUE);
    expect(mockStore.dispatch).toHaveBeenCalledWith(
      new fromHearingStore.UpdateHearingRequest(
        hearingState.hearingRequest.hearingRequestMainModel,
        hearingState.hearingConditions
      )
    );
  });

  it('should navigate continue', () => {
    requestHearingPageFlow.navigateAction(ACTION.BACK);
    expect(mockStore.dispatch).toHaveBeenCalledWith(new fromHearingStore.NavigateBackHearingRequest());
  });

  it('should navigate submit', () => {
    requestHearingPageFlow.navigateAction(ACTION.SUBMIT);
    expect(mockStore.dispatch).toHaveBeenCalledWith(
      new fromHearingStore.SubmitHearingRequest(hearingState.hearingRequest.hearingRequestMainModel as HearingRequestMainModel)
    );
  });

  it('should navigate to view edit reason page', () => {
    requestHearingPageFlow.navigateAction(ACTION.VIEW_EDIT_REASON);
    expect(mockStore.dispatch).toHaveBeenCalledWith(
      new fromHearingStore.ViewEditSubmitHearingReason(
        hearingState.hearingRequest.hearingRequestMainModel as HearingRequestMainModel
      )
    );
  });

  it('should navigate to view edit submit page', () => {
    requestHearingPageFlow.navigateAction(ACTION.VIEW_EDIT_SUBMIT);
    expect(mockStore.dispatch).toHaveBeenCalledWith(
      new fromHearingStore.ViewEditSubmitHearingRequest(
        hearingState.hearingRequest.hearingRequestMainModel as HearingRequestMainModel
      )
    );
  });

  describe('submitting with active reasonable adjustments', () => {
    let draftRequest: HearingRequestMainModel;
    let expectedRequest: HearingRequestMainModel;
    let flow: RequestHearingPageFlowSpec;

    beforeEach(() => {
      const state = _.cloneDeep(initialState.hearings);
      draftRequest = state.hearingRequest.hearingRequestMainModel;
      const [individual, ...otherParties] = draftRequest.partyDetails;
      const serviceValues = state.hearingValues.serviceHearingValuesModel;
      individual.individualDetails.reasonableAdjustments = [];
      serviceValues.parties[0].individualDetails.reasonableAdjustments = ['RA0053'];
      serviceValues.caseFlags.flags = serviceValues.caseFlags.flags.filter((flag) =>
        ['RA0042', 'PF0015', 'RA0005'].includes(flag.flagId)
      );
      expectedRequest = {
        ...draftRequest,
        partyDetails: [
          {
            ...individual,
            individualDetails: { ...individual.individualDetails, reasonableAdjustments: ['RA0053', 'RA0042'] },
          },
          ...otherParties,
        ],
      };
      mockStore.pipe.and.returnValue(of(state));
      const route = { snapshot: { data: { caseFlags: caseFlagsRefData } } } as unknown as ActivatedRoute;
      flow = new RequestHearingPageFlowSpec(mockStore, hearingsService, mockFeatureToggleService, route);
      mockStore.dispatch.calls.reset();
    });

    afterEach(() => {
      flow.unsubscribe();
    });

    it('submits the effective individual adjustments for a new request', () => {
      flow.navigateAction(ACTION.SUBMIT);

      expect(mockStore.dispatch).toHaveBeenCalledOnceWith(new fromHearingStore.SubmitHearingRequest(expectedRequest));
      expect(draftRequest.partyDetails[0].individualDetails.reasonableAdjustments).toEqual([]);
    });

    it('submits the effective individual adjustments for an amendment from Check Your Answers', () => {
      flow.navigateAction(ACTION.VIEW_EDIT_SUBMIT);

      expect(mockStore.dispatch).toHaveBeenCalledOnceWith(new fromHearingStore.ViewEditSubmitHearingRequest(expectedRequest));
      expect(draftRequest.partyDetails[0].individualDetails.reasonableAdjustments).toEqual([]);
    });
  });

  afterEach(() => {
    requestHearingPageFlow = null;
  });
});
