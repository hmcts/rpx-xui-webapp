import { Component, inject, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { select, Store } from '@ngrx/store';
import { ACTION, HearingRequestPageRouteNames } from '../../models/hearings.enum';
import { HearingsService } from '../../services/hearings.service';
import * as fromHearingStore from '../../store';
import { AbstractPageFlow } from '../../utils/abstract-page-flow';
import { HearingsUtils } from '../../utils/hearings.utils';
import { HearingRequestMainModel } from '../../models/hearingRequestMain.model';
import { ServiceHearingValuesModel } from '../../models/serviceHearingValues.model';
import { Subscription } from 'rxjs';

import { HearingCancellationService } from '../../services/hearing-cancellation.service';

@Component({
  standalone: false,
  selector: 'exui-request-hearing',
  templateUrl: './request-hearing.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./request-hearing.component.scss'],
})
export class RequestHearingComponent implements OnDestroy {
  private readonly hearingCancellation = inject(HearingCancellationService);

  public action = ACTION;
  public hearingStateSub: Subscription;
  public serviceHearingValuesModel: ServiceHearingValuesModel;
  public hearingRequestMainModel: HearingRequestMainModel;
  public showMismatchErrorMessage: boolean;
  private submitRequestFailed = false;
  public validationErrors: { id: string; message: string[] };
  private caseInfo: { jurisdictionId?: string; caseType?: string; caseReference?: string };

  constructor(
    private readonly hearingStore: Store<fromHearingStore.State>,
    private readonly pageFlow: AbstractPageFlow,
    private readonly hearingsService: HearingsService,
    private readonly router: Router
  ) {
    this.hearingStateSub = this.hearingStore.pipe(select(fromHearingStore.getHearingsFeatureState)).subscribe((hearingState) => {
      this.serviceHearingValuesModel = { ...hearingState.hearingValues.serviceHearingValuesModel };
      this.hearingRequestMainModel = { ...hearingState.hearingRequest.hearingRequestMainModel };
      this.submitRequestFailed = !!hearingState.hearingRequest.lastError;
      this.caseInfo = hearingState.hearingValues.caseInfo;
    });
  }

  public onCancel(): void {
    this.hearingCancellation.confirm(() => {
      void this.router.navigate([
        '/',
        'cases',
        'case-details',
        this.caseInfo?.jurisdictionId,
        this.caseInfo?.caseType,
        this.caseInfo?.caseReference || this.hearingRequestMainModel?.caseDetails?.caseRef,
        'hearings',
      ]);
    });
  }

  public onBack(): void {
    this.hearingsService.navigateAction(ACTION.BACK);
  }

  public resetFocus(): void {
    (document.getElementsByClassName('govuk-back-link')[0] as HTMLElement).focus();
  }

  public onContinue(): void {
    this.hearingsService.navigateAction(ACTION.CONTINUE);
    this.resetFocus();
  }

  public submitRequest(action: ACTION): void {
    if (action === ACTION.VIEW_EDIT_REASON) {
      this.hearingsService.submitUpdatedRequestClicked = true;
      this.hearingsService.navigateAction(action);
    } else if (action === ACTION.SUBMIT) {
      if (!HearingsUtils.checkHearingConsistency(this.hearingRequestMainModel, this.serviceHearingValuesModel)) {
        this.hearingsService.recordAction('submit');
        this.hearingsService.recordValidationFailure('case-context-mismatch');
        this.showMismatchErrorMessage = true;
        this.validationErrors = { id: 'reload-error-message', message: HearingsUtils.DISCREPANCY_MESSAGE_LIST };
        window.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
      } else {
        this.submitRequestFailed = false;
        this.hearingsService.hearingRequestForSubmitValid = true;
        this.hearingsService.navigateAction(action);
      }
    } else {
      // if we are submitting and awaiting backend process
      this.hearingsService.hearingRequestForSubmitValid = false;
      this.hearingsService.navigateAction(action);
    }
  }

  public buttonDisabled(action: ACTION): boolean {
    if (action === ACTION.CONTINUE) {
      return this.hearingsService.hearingRequestContinueDisabled;
    }
    if (action === ACTION.VIEW_EDIT_SUBMIT || action === ACTION.SUBMIT) {
      return this.hearingsService.hearingRequestForSubmitValid && !this.submitRequestFailed;
    }
    return false;
  }

  public get isCreateEditSummary(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_CREATE_EDIT_SUMMARY;
  }

  public get isViewEditSummary(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_VIEW_EDIT_SUMMARY;
  }

  public get isViewSummary(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_VIEW_SUMMARY;
  }

  public get isEditSummary(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_EDIT_SUMMARY;
  }

  public get isViewEditReason(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_CHANGE_REASON;
  }

  public get isConfirmationPage(): boolean {
    return this.pageFlow.getCurrentPage() === HearingRequestPageRouteNames.HEARING_CONFIRMATION;
  }

  public get isChildPage(): boolean {
    return (
      !this.isCreateEditSummary &&
      !this.isViewEditSummary &&
      !this.isViewSummary &&
      !this.isEditSummary &&
      !this.isViewEditReason &&
      !this.isConfirmationPage
    );
  }

  public ngOnDestroy(): void {
    this.hearingStateSub?.unsubscribe();
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingRequest());
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingRequestToCompare());
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingValues());
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingConditions());
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingActuals());
    this.hearingStore.dispatch(new fromHearingStore.ResetHearingLinks());
    this.hearingsService.propertiesUpdatedAutomatically = { pageless: {}, withinPage: {} };
    this.hearingsService.propertiesUpdatedOnPageVisit = null;
  }
}
