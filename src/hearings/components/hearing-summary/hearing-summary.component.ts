import { AfterViewInit, Component, Input, OnDestroy, OnInit, Optional, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { LoadingService } from '@hmcts/ccd-case-ui-toolkit';
import { Store, select } from '@ngrx/store';
import { Observable, Subscription } from 'rxjs';
import { HearingConditions } from '../../models/hearingConditions';
import { HearingSummaryEnum, HearingTemplate, Mode } from '../../models/hearings.enum';
import { Section } from '../../models/section';
import * as fromHearingStore from '../../store';
import { HearingsService } from '../../services/hearings.service';

@Component({
  standalone: false,
  selector: 'exui-hearing-summary',
  templateUrl: './hearing-summary.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./hearing-summary.component.scss'],
})
export class HearingSummaryComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() public template: Section[];
  @Input() public mode: Mode;
  public listingTemplate: string = HearingTemplate.LISTING_INFORMATION;
  public partiesTemplate: string = HearingTemplate.PARTIES_TEMPLATE;
  public hearingState$: Observable<fromHearingStore.State>;
  public validationErrors: { id: string; message: string }[] = [];
  public sub: Subscription;
  public showSpinner$: Observable<boolean>;

  constructor(
    protected readonly hearingStore: Store<fromHearingStore.State>,
    protected readonly router: Router,
    protected readonly route: ActivatedRoute,
    private readonly loadingService: LoadingService,
    @Optional() private readonly hearingsService?: HearingsService
  ) {
    this.hearingState$ = this.hearingStore.pipe(select(fromHearingStore.getHearingsFeatureState));
  }

  public ngOnInit(): void {
    this.showSpinner$ = this.loadingService.isLoading as any;
    const loadingToken = this.loadingService.register();
    this.sub = this.hearingState$.subscribe(
      (state) => {
        if (state.hearingRequest.lastError) {
          const { status } = state.hearingRequest.lastError;
          this.validationErrors = [];
          const errorMessage =
            400 <= status && status < 600 ? HearingSummaryEnum.RequestServiceError : HearingSummaryEnum.BackendError;
          this.validationErrors.push({
            id: 'submit-hearing-error',
            message: errorMessage,
          });
          window.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
        }
        this.loadingService.unregister(loadingToken);
      },
      () => {
        this.loadingService.unregister(loadingToken);
      }
    );
  }

  public ngAfterViewInit(): void {
    this.fragmentFocus();
  }

  public ngOnDestroy(): void {
    if (this.sub) {
      this.sub.unsubscribe();
    }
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

  public changeAnswer(event: MouseEvent, id: string, changeLink: string): void {
    this.hearingsService?.recordAction('change');
    event.preventDefault();

    const hearingCondition: HearingConditions = {
      fragmentId: id,
      mode: this.mode,
    };
    this.hearingStore.dispatch(new fromHearingStore.SaveHearingConditions(hearingCondition));
    this.router.navigateByUrl(changeLink);
  }

  public getDisplayChangeString(string: string): string {
    const strArray = string.split(/(?=[A-Z])/);
    let newString = strArray.join(' ');
    newString = newString.toLowerCase();
    return newString;
  }
}
