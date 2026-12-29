import { ActivatedRoute } from '@angular/router';
import { FeatureToggleService } from '@hmcts/rpx-xui-common-lib';
import { select, Store } from '@ngrx/store';
import { Subscription } from 'rxjs';
import { HearingConditions } from '../../models/hearingConditions';
import { HearingListMainModel } from '../../models/hearingListMain.model';
import { HearingRequestMainModel } from '../../models/hearingRequestMain.model';
import { ACTION } from '../../models/hearings.enum';
import { ServiceHearingValuesModel } from '../../models/serviceHearingValues.model';
import { HearingsService } from '../../services/hearings.service';
import * as fromHearingStore from '../../store';
import { CaseFlagsUtils } from '../../utils/case-flags.utils';

export abstract class RequestHearingPageFlow {
  private actionNavigated: boolean;
  public navigationSub: Subscription;
  public hearingStateSub: Subscription;
  public hearingListMainModel: HearingListMainModel;
  public serviceHearingValuesModel: ServiceHearingValuesModel;
  public hearingRequestMainModel: HearingRequestMainModel;
  public hearingRequestToCompareMainModel: HearingRequestMainModel;
  public hearingCondition: HearingConditions;
  protected jurisdictionId: string;
  protected caseReference: string;

  public constructor(
    protected readonly hearingStore: Store<fromHearingStore.State>,
    protected readonly hearingsService: HearingsService,
    protected readonly featureToggleService: FeatureToggleService,
    protected readonly route?: ActivatedRoute
  ) {
    this.navigationSub = this.hearingsService.navigateAction$.subscribe((action: ACTION) => {
      this.actionNavigated = false;
      // executeAction can call navigateAction, which sets actionNavigated to true.
      this.executeAction(action);
      if (
        !this.actionNavigated &&
        [ACTION.CONTINUE, ACTION.SUBMIT, ACTION.VIEW_EDIT_REASON, ACTION.VIEW_EDIT_SUBMIT].includes(action)
      ) {
        const page = this as RequestHearingPageFlow & { validationErrors?: unknown; errors?: unknown };
        const errors = page.validationErrors ?? page.errors;
        const count = Array.isArray(errors) ? errors.length : errors ? 1 : 0;
        if (count) {
          this.hearingsService.recordValidationFailure('form', count);
        }
      }
    });
    this.hearingStateSub = this.hearingStore.pipe(select(fromHearingStore.getHearingsFeatureState)).subscribe((hearingState) => {
      this.hearingListMainModel = hearingState.hearingList.hearingListMainModel;
      this.serviceHearingValuesModel = { ...hearingState.hearingValues.serviceHearingValuesModel };
      this.hearingRequestMainModel = { ...hearingState.hearingRequest.hearingRequestMainModel };
      this.hearingRequestToCompareMainModel = { ...hearingState.hearingRequestToCompare.hearingRequestMainModel };
      this.hearingCondition = hearingState.hearingConditions;
      this.jurisdictionId = this.hearingListMainModel?.jurisdictionId;
      this.caseReference = this.hearingListMainModel?.caseRef;
    });
  }

  public fragmentFocus(): void {
    this.route.fragment.subscribe((frag) => {
      const element = document.getElementById(frag);
      if (element) {
        element.scrollIntoView();
        element.focus();
      }
    });
  }

  public navigateAction(action: ACTION): void {
    this.actionNavigated = true;
    switch (action) {
      case ACTION.BACK:
        this.hearingStore.dispatch(new fromHearingStore.NavigateBackHearingRequest());
        break;
      case ACTION.CONTINUE:
        this.hearingStore.dispatch(
          new fromHearingStore.UpdateHearingRequest(this.hearingRequestMainModel, this.hearingCondition)
        );
        break;
      case ACTION.SUBMIT:
        this.hearingStore.dispatch(new fromHearingStore.SubmitHearingRequest(this.getRequestWithEffectivePartyAdjustments()));
        break;
      case ACTION.VIEW_EDIT_REASON:
        this.hearingStore.dispatch(new fromHearingStore.ViewEditSubmitHearingReason(this.hearingRequestMainModel));
        break;
      case ACTION.VIEW_EDIT_SUBMIT:
        this.hearingStore.dispatch(
          new fromHearingStore.ViewEditSubmitHearingRequest(this.getRequestWithEffectivePartyAdjustments())
        );
        break;
      default:
        throw new Error('Invalid navigate action');
    }
  }

  protected getRequestWithEffectivePartyAdjustments(): HearingRequestMainModel {
    const request = this.hearingRequestMainModel;
    const caseFlagsRefData = this.route?.snapshot?.data?.caseFlags;
    if (!Array.isArray(caseFlagsRefData) || !request?.partyDetails) {
      return request;
    }
    const partyDetails = CaseFlagsUtils.getEffectivePartyAdjustments(
      caseFlagsRefData,
      request,
      this.serviceHearingValuesModel
    ).map(({ party, flagIds }) => {
      if (!party.individualDetails) {
        return party;
      }
      const existingFlagIds = new Set(party.individualDetails.reasonableAdjustments);
      if (existingFlagIds.size === flagIds.length && flagIds.every((flagId) => existingFlagIds.has(flagId))) {
        return party;
      }
      return { ...party, individualDetails: { ...party.individualDetails, reasonableAdjustments: flagIds } };
    });
    return { ...request, partyDetails };
  }

  public unsubscribe(): void {
    this.navigationSub?.unsubscribe();
    this.hearingStateSub?.unsubscribe();
  }

  protected abstract executeAction(action: ACTION): void;
}
