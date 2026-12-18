import { Component, inject, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { select, Store } from '@ngrx/store';
import { Subscription } from 'rxjs';
import { withLatestFrom } from 'rxjs/operators';
import * as fromHearingStore from '../../store';
import * as hearingActualsActions from '../../store/actions/hearing-actuals.action';
import * as hearingRequestActions from '../../store/actions/hearing-request.action';

import { HearingCancellationService } from '../../services/hearing-cancellation.service';

@Component({
  standalone: false,
  selector: 'exui-hearing-actuals',
  templateUrl: './hearing-actuals.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./hearing-actuals.component.scss'],
})
export class HearingActualsComponent implements OnInit, OnDestroy {
  private readonly hearingCancellation = inject(HearingCancellationService);

  private sub: Subscription;
  private caseInfo: { jurisdictionId?: string; caseType?: string; caseReference?: string };
  private retainHearingRequestOnExit = false;

  public constructor(
    private readonly store: Store<fromHearingStore.State>,
    private readonly route: ActivatedRoute,
    public readonly router: Router
  ) {}

  public ngOnInit(): void {
    const navigationState = this.router.getCurrentNavigation()?.extras?.state ?? history.state;
    this.retainHearingRequestOnExit = !!navigationState?.isFinalisedEditMode;

    this.sub = this.route.params
      .pipe(withLatestFrom(this.store.pipe(select(fromHearingStore.getHearingValuesCaseInfo))))
      .subscribe(([params, caseInfo]) => {
        this.caseInfo = caseInfo;
        this.store.dispatch(new hearingRequestActions.ResetHearingRequest());
        this.store.dispatch(new fromHearingStore.ResetHearingRequestToCompare());
        this.store.dispatch(new fromHearingStore.ResetHearingActuals());
        this.store.dispatch(new fromHearingStore.ResetHearingLinks());
        this.store.dispatch(new fromHearingStore.ResetHearingConditions());
        this.store.dispatch(new hearingActualsActions.SetHearingActualsEditMode(this.retainHearingRequestOnExit));
        const caseRef = caseInfo?.caseReference;
        this.store.dispatch(new hearingRequestActions.LoadHearingRequest({ hearingID: params.id, targetURL: '', caseRef }));
        this.store.dispatch(new hearingActualsActions.GetHearingActuals({ id: params.id, caseRef }));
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
        this.caseInfo?.caseReference,
        'hearings',
      ]);
    });
  }

  public get isConfirmationPage(): boolean {
    return this.router.url.endsWith('/hearing-actuals-confirmation');
  }

  public get isSummaryPage(): boolean {
    return (
      this.router.url.includes('/hearing-actual-add-edit-summary') ||
      this.router.url.includes('/hearing-actual-edit-summary') ||
      this.router.url.includes('/hearing-stage-result') ||
      this.router.url.includes('/actuals-parties/') ||
      this.router.url.includes('/hearing-timing/')
    );
  }

  public ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
    this.store.dispatch(new hearingActualsActions.ResetHearingActuals());
    if (!this.retainHearingRequestOnExit) {
      this.store.dispatch(new hearingRequestActions.ResetHearingRequest());
    }
    this.store.dispatch(new fromHearingStore.ResetHearingRequestToCompare());
    this.store.dispatch(new fromHearingStore.ResetHearingLinks());
    this.store.dispatch(new fromHearingStore.ResetHearingConditions());
  }
}
