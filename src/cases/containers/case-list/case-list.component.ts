import { safeJsonParse } from '@hmcts/ccd-case-ui-toolkit/json-utils';
import {
  CurrentUserService,
  CaseEditValidationError,
  CaseState,
  CaseType,
  DefinitionsService,
  Jurisdiction,
  PaginationMetadata,
  SearchResultComponent,
  SearchResultView,
  SearchResultViewItem,
  WindowService,
} from '@hmcts/ccd-case-ui-toolkit';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild, ViewEncapsulation } from '@angular/core';
import { FormGroup } from '@angular/forms';
import { FeatureToggleService } from '@hmcts/rpx-xui-common-lib';
import { SharedCase } from '@hmcts/rpx-xui-common-lib';
import { Store, select } from '@ngrx/store';
import { BehaviorSubject, Observable, Subject, Subscription, combineLatest, of } from 'rxjs';
import { filter, mergeMap, take, takeUntil } from 'rxjs/operators';
import { ErrorMessage } from '../../../app/models';
import { AppConfig } from '../../../app/services/ccd-config/ccd-case.config';
import * as fromRoot from '../../../app/store';
import { OrganisationDetails } from '../../../organisation/models';
import * as fromStore from '../../../organisation/store';
import * as converters from '../../converters/case-converter';
import { ActionBindingModel } from '../../models/create-case-actions.model';
import * as fromCasesFeature from '../../store';
import * as fromCaseList from '../../store/reducers';

const SAVED_QUERY_PARAM_LOC_STORAGE = 'savedQueryParams';
const FORM_GROUP_VAL_LOC_STORAGE = 'workbasket-filter-form-group-value';

/**
 * Entry component wrapper for Case List
 * Smart Component
 * param TBC
 */
@Component({
  standalone: false,
  selector: 'exui-case-list',
  templateUrl: 'case-list.component.html',
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['case-list.component.scss'],
})
export class CaseListComponent implements OnInit, OnDestroy {
  @ViewChild('ccdSearchResult', { static: false }) public ccdSearchResult: SearchResultComponent; // EUI-2906
  public defaults: any;
  public caseListFilterEventsBindings: ActionBindingModel[];
  public fromCasesFeature: any;

  public jurisdiction$: Observable<Jurisdiction>;
  public caseType$: Observable<CaseType>;
  public caseState$: Observable<CaseState[]>;
  public resultView$: Observable<SearchResultView>;
  public paginationMetadata$: Observable<PaginationMetadata>;
  public metadataFields$: Observable<string[]>;
  public caseFilterToggle$: Observable<boolean>;
  public jurisdictionsBehaviourSubject$: BehaviorSubject<Jurisdiction[]> = new BehaviorSubject<Jurisdiction[]>([]);
  public shareCases$: Observable<SharedCase[]>;
  public shareableJurisdictions$: Observable<string[]>;
  private pIsCaseShareVisible$: Observable<boolean>;
  public get isCaseShareVisible$(): Observable<boolean> {
    // This is a getter simply because some unit tests rely on being
    // able to spy on it for mocking.
    return this.pIsCaseShareVisible$;
  }

  public fg: FormGroup;

  public jurisdiction: Jurisdiction;
  public caseType: CaseType;
  public caseState: CaseState[];
  public resultView: SearchResultView;
  public paginationMetadata: PaginationMetadata = new PaginationMetadata();
  public metadataFields: string[];

  public filterSubscription: Subscription;
  public resultSubscription: Subscription;
  public caseFilterToggleSubscription: Subscription;

  public resultsArr: any[] = [];

  public paginationSize: number;
  public selected: any;
  public showFilter: boolean;
  public toggleButtonName: string;
  public state: any;
  public savedQueryParams: any;
  public page: number;
  public paginationSubscription: Subscription;
  public isVisible: boolean;
  public jurisdictions: Jurisdiction[];
  public selectedCases: SearchResultViewItem[] = [];

  public elasticSearchFlag: boolean = true;

  public sortParameters;

  public userDetails: Observable<any>;
  public organisationDetails: Partial<OrganisationDetails>;

  public resultViewIsReady: boolean = false;
  public filterValidationError: ErrorMessage | null = null;
  public caseEditValidationErrors: CaseEditValidationError[] = [];

  private readonly unsubscribe$ = new Subject();
  private invalidatedDeferredInitialApplyFor: string | null = null;

  constructor(
    public store: Store<fromCaseList.State>,
    private readonly orgStore: Store<fromStore.OrganisationState>,
    private readonly appConfig: AppConfig,
    private readonly definitionsService: DefinitionsService,
    private readonly windowService: WindowService,
    private readonly featureToggleService: FeatureToggleService,
    private readonly cd: ChangeDetectorRef
  ) {}

  public async ngOnInit() {
    this.isVisible = false;
    this.page = 1;
    this.resultView = null;
    this.definitionsService.getJurisdictions('read').subscribe(this.jurisdictionsBehaviourSubject$);

    this.jurisdictionsBehaviourSubject$.pipe(takeUntil(this.unsubscribe$)).subscribe((jurisdictions) => {
      this.isVisible = jurisdictions.length > 0;
      this.jurisdictions = jurisdictions;
    });

    this.shareableJurisdictions$ = this.featureToggleService.getValue('shareable-jurisdictions', []);

    this.setCaseListFilterDefaults();

    this.fromCasesFeature = fromCasesFeature;
    this.caseListFilterEventsBindings = [
      { type: 'onApply', action: 'FindCaselistPaginationMetadata' },
      { type: 'onReset', action: 'CaseListReset' },
    ];

    this.paginationSize = this.appConfig.getPaginationPageSize();

    this.jurisdiction$ = this.store.pipe(select(fromCasesFeature.caselistFilterJurisdiction)) as unknown as Observable<any>;
    this.caseType$ = this.store.pipe(select(fromCasesFeature.caselistFilterCaseType)) as unknown as Observable<any>;
    this.caseState$ = this.store.pipe(select(fromCasesFeature.caselistFilterCaseState)) as unknown as Observable<any>;
    this.metadataFields$ = this.store.pipe(select(fromCasesFeature.caselistFilterMetadataFields)) as unknown as Observable<any>;
    this.filterSubscription = combineLatest([
      this.jurisdiction$,
      this.caseType$,
      this.caseState$,
      this.metadataFields$,
    ]).subscribe((result) => this.onFilterSubscriptionHandler(result));

    this.caseFilterToggle$ = this.store.pipe(select(fromCasesFeature.getCaselistFilterToggle)) as unknown as Observable<any>;
    this.caseFilterToggleSubscription = this.caseFilterToggle$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((result: boolean) => this.onToggleHandler(result));

    this.listenToPaginationMetadata();

    this.resultView$ = this.store.pipe(select(fromCasesFeature.caselistFilterResultView)) as unknown as Observable<any>;
    this.resultSubscription = this.resultView$.subscribe((resultView) => this.onResultsViewHandler(resultView));

    this.triggerQuery();

    this.userDetails = CurrentUserService.selectUserDetails(this.store, fromRoot.getUserDetails) as unknown as Observable<any>;
    this.pIsCaseShareVisible$ = combineLatest([this.userDetails, this.shareableJurisdictions$, this.jurisdiction$]).pipe(
      mergeMap((project) => {
        this.cd.detectChanges();
        return of(this.caseShareIsVisible(project));
      })
    );

    this.shareCases$ = this.store.pipe(select(fromCasesFeature.getShareCaseListState)) as unknown as Observable<any>;
    this.shareCases$
      .pipe(takeUntil(this.unsubscribe$))
      .subscribe((shareCases) => (this.selectedCases = converters.toSearchResultViewItemConverter(shareCases)));
    this.getOrganisationDetailsFromStore();
  }

  public listenToPaginationMetadata = () => {
    this.paginationMetadata$ = this.store.pipe(
      select(fromCasesFeature.getCaselistFilterPaginationMetadata)
    ) as unknown as Observable<any>;
    this.paginationSubscription = this.paginationMetadata$.subscribe((paginationMetadata) =>
      this.onPaginationSubscribeHandler(paginationMetadata)
    );
  };

  public doesIdExist(arr = [], id): boolean {
    return arr.some((element) => element.id === id);
  }

  public setCaseListFilterDefaults = () => {
    this.jurisdictionsBehaviourSubject$
      .pipe(
        filter((jurisdictions) => jurisdictions.length > 0),
        take(1)
      )
      .subscribe((jurisdictions) => this.applyCaseListFilterDefaults(jurisdictions));
  };

  public applyCaseListFilterDefaults(jurisdictions: Jurisdiction[]): void {
    this.savedQueryParams = this.getSavedQueryParams();
    if (this.savedQueryParams && !this.areSavedQueryParamsValid(jurisdictions, this.savedQueryParams)) {
      this.clearSavedCaseListFilters();
      this.savedQueryParams = null;
    }
    if (this.savedQueryParams) {
      this.defaults = {
        jurisdiction_id: this.savedQueryParams.jurisdiction,
        case_type_id: this.savedQueryParams['case-type'],
        state_id: null,
      };
    } else if (jurisdictions[0]?.id && jurisdictions[0].caseTypes[0]?.states[0]) {
      this.defaults = {
        jurisdiction_id: jurisdictions[0].id,
        case_type_id: jurisdictions[0].caseTypes[0].id,
        state_id: null,
      };
    }
  }

  public getSavedQueryParams(): any {
    return safeJsonParse(localStorage.getItem(SAVED_QUERY_PARAM_LOC_STORAGE), null);
  }

  public areSavedQueryParamsValid(jurisdictions: Jurisdiction[], savedQueryParams): boolean {
    const jurisdiction = jurisdictions.find((item) => item.id === savedQueryParams?.jurisdiction);

    if (!jurisdiction) {
      return false;
    }

    return jurisdiction.caseTypes?.some((caseType) => caseType.id === savedQueryParams['case-type']) || false;
  }

  public clearSavedCaseListFilters(): void {
    this.windowService.removeLocalStorage(SAVED_QUERY_PARAM_LOC_STORAGE);
    this.windowService.removeLocalStorage(FORM_GROUP_VAL_LOC_STORAGE);
  }

  /**
   * result
   * @param result - [
   * { id: 'PROBATE' },
   * { id: 'GrantOfRepresentation' },
   * { id: 'SolAppUpdated' },
   * ['[CASE_REFERENCE]']
   * ]
   */
  public onFilterSubscriptionHandler = (result) => {
    this.jurisdiction = {
      ...result[0],
    };
    this.caseType = {
      ...result[1],
    };
    this.caseState = this.toCaseStateArray(result[2]);
    this.metadataFields = {
      ...result[3],
    };
  };

  public onToggleHandler = (showFilter) => {
    this.showFilter = showFilter;
    this.toggleButtonName = this.getToggleButtonName(this.showFilter);
  };

  public onResultsViewHandler = (resultView) => {
    if (this.elasticSearchFlag) {
      const paginationDataFromResult: PaginationMetadata = {
        totalResultsCount: resultView.total,
        totalPagesCount: Math.ceil(resultView.total / this.appConfig.getPaginationPageSize()),
      };
      this.onPaginationSubscribeHandler(paginationDataFromResult);
    }

    if (typeof resultView.results !== 'undefined') {
      this.resultViewIsReady = true;
    }

    this.resultsArr = resultView.results;
    this.resultView = {
      ...resultView,
      columns: resultView.columns ? resultView.columns : [],
      results: resultView.results
        ? resultView.results.map((item) => {
            return {
              ...item,
              hydrated_case_fields: null,
            };
          })
        : [],
      hasDrafts: resultView.hasDrafts ? resultView.hasDrafts : () => false,
    };
  };

  /**
   * Handles the return of Pagination Metadata.
   *
   * @param paginationMetadata - {totalPagesCount: 33, totalResultsCount: 811}
   */
  public onPaginationSubscribeHandler = (paginationMetadata) => {
    if (typeof paginationMetadata !== 'undefined' && typeof paginationMetadata.totalPagesCount !== 'undefined') {
      this.paginationMetadata.totalPagesCount = paginationMetadata.totalPagesCount;
      this.paginationMetadata.totalResultsCount = paginationMetadata.totalResultsCount;

      const event = this.getEvent();
      if (event !== null && !this.elasticSearchFlag) {
        this.store.dispatch(new fromCasesFeature.ApplyCaselistFilter(event));
      }
    }
  };

  public getEvent() {
    let formGroupFromLS = null;
    let jurisdictionFromLS = null;
    let caseStateGroupFromLS = null;
    let caseTypeGroupFromLS = null;
    this.setCaseListFilterDefaults();
    if (this.selected) {
      formGroupFromLS = this.selected.formGroup
        ? this.selected.formGroup.value
          ? this.selected.formGroup.value
          : this.selected.formGroup
        : null;
      jurisdictionFromLS = { id: this.selected.jurisdiction.id };
      caseTypeGroupFromLS = { id: this.selected.caseType.id };
      caseStateGroupFromLS = this.toCaseStateArray(this.selected.caseState);
    } else if (this.savedQueryParams) {
      this.savedQueryParams = safeJsonParse(localStorage.getItem(SAVED_QUERY_PARAM_LOC_STORAGE), null);
      formGroupFromLS = safeJsonParse(localStorage.getItem(FORM_GROUP_VAL_LOC_STORAGE), null);
      jurisdictionFromLS = { id: this.savedQueryParams.jurisdiction };
      caseTypeGroupFromLS = { id: this.savedQueryParams['case-type'] };
      caseStateGroupFromLS = this.toCaseStateArray(this.savedQueryParams['case-state']);
    }

    const metadataFieldsGroupFromLS = ['[CASE_REFERENCE]', '[CREATED_DATE]'];

    if (jurisdictionFromLS && caseTypeGroupFromLS && caseStateGroupFromLS && metadataFieldsGroupFromLS) {
      return this.createEvent(
        jurisdictionFromLS,
        caseTypeGroupFromLS,
        caseStateGroupFromLS,
        metadataFieldsGroupFromLS,
        formGroupFromLS,
        this.page,
        this.sortParameters,
        this.selected?.textInputFields
      );
    }

    return null;
  }

  /**
   * createEvent
   *
   * We should think about calling this function makePaginationMetadataQuery as it looks like it's only being used to construct the
   * Case List Pagination Metadata payload?
   */
  public createEvent = (
    jurisdiction,
    caseType,
    caseState,
    metadataFields,
    formGroupValues,
    page,
    sortParameters,
    textInputFields?
  ) => {
    const selected: {
      jurisdiction: Pick<Jurisdiction, 'id'> & Partial<Jurisdiction>;
      caseType: Pick<CaseType, 'id'> & Partial<CaseType>;
      caseState: CaseState[];
      metadataFields: string[];
      formGroup: { value: unknown };
      page: number;
      view: 'WORKBASKET';
      textInputFields?: string[];
    } = {
      jurisdiction,
      caseType,
      caseState: this.toCaseStateArray(caseState),
      metadataFields,
      formGroup: {
        value: formGroupValues ? formGroupValues : {},
      },
      page,
      view: 'WORKBASKET',
    };

    if (Array.isArray(textInputFields)) {
      selected.textInputFields = textInputFields;
    }

    return {
      selected,
      sortParameters,
    };
  };

  private toCaseStateArray(caseState: CaseState | CaseState[] | string): CaseState[] {
    const states = Array.isArray(caseState) ? caseState : caseState ? [caseState] : [];
    return states
      .flatMap((state) => (typeof state === 'string' ? state.split(',').map((id) => ({ id })) : [state]))
      .filter((state) => !!state && !!state.id) as CaseState[];
  }

  /**
   * Display the name seen on the toggle button.
   */
  public getToggleButtonName = (showFilter: boolean): string => (showFilter ? 'Hide Filter' : 'Show Filter');

  public findCaseListPaginationMetadata(event) {
    if (event !== null) {
      this.store.dispatch(new fromCasesFeature.FindCaselistPaginationMetadata(event));
    }
  }

  public getElasticSearchResults(event) {
    if (event !== null) {
      this.store.dispatch(new fromCasesFeature.ApplyCaselistFilterForES(event));
    }
  }

  /**
   * applyChangePage
   *
   * Change the page number and call findCaseListPaginationMetadata()
   * to dispatch an Action to get the Pagination Metadata for the next page.
   */
  public applyChangePage(event) {
    this.page = event.selected.page;
    this.triggerQuery();
  }

  /**
   * applyFilter
   *
   * Change the page number and call findCaseListPaginationMetadata()
   * to dispatch an Action to get the Pagination Metadata for the filter selection.
   */
  public applyFilter(event) {
    const selected = event?.selected;
    const workbasketKey = this.getWorkbasketKey(selected);

    // The toolkit can emit a second automatic initial apply when workbasket definitions load.
    // Ignore it after a user has applied filters for this case type so it cannot reset page or sort.
    if (selected?.init === false && workbasketKey === this.invalidatedDeferredInitialApplyFor) {
      this.invalidatedDeferredInitialApplyFor = null;
      return;
    }

    if (this.caseEditValidationErrors?.length > 0) {
      this.filterValidationError = {
        title: 'There is a problem',
        description: 'Check the form for errors and try again.',
        multiple: true,
        errors: this.caseEditValidationErrors.map((err: CaseEditValidationError) => ({ error: err.message, name: err.id })),
      };
      window.scrollTo(0, 0);
      return;
    }

    if (selected?.init !== false && workbasketKey && !Array.isArray(selected.textInputFields)) {
      this.invalidatedDeferredInitialApplyFor = workbasketKey;
    }

    this.page = event.selected.page;
    this.selected = event.selected;
    // EUI-2906. Reset the sort order when changing the filter.
    this.sortParameters = undefined;
    if (this.ccdSearchResult) {
      // EUI-2906. We also need to reset the sort parameters on the SearchResultComponent.
      this.ccdSearchResult.consumerSortParameters = { column: null, order: null, type: null };
    }
    this.triggerQuery();
  }

  private getWorkbasketKey(selected): string | null {
    const jurisdictionId = selected?.jurisdiction?.id;
    const caseTypeId = selected?.caseType?.id;
    return jurisdictionId && caseTypeId ? JSON.stringify([jurisdictionId, caseTypeId]) : null;
  }

  public toggleFilter() {
    this.store.dispatch(new fromCasesFeature.CaseFilterToggle(!this.showFilter));
  }

  public caseShareIsVisible(project: any[]): boolean {
    const [userDetails, shareableJurisdictions, jurisdiction] = project;
    if (userDetails && shareableJurisdictions && jurisdiction) {
      return userDetails.canShareCases && shareableJurisdictions.includes(jurisdiction.id);
    }
    return false;
  }

  /**
   * getShareableJurisdictions()
   * Gets shareable Jurisdictions observable
   *
   */
  public getShareableJurisdictions(): Observable<string[]> {
    return this.featureToggleService.getValue('shareable-jurisdictions', []);
  }

  public retrieveSelections(event) {
    this.selectedCases = event;
    this.store.dispatch(new fromCasesFeature.SynchronizeStateToStore(converters.toShareCaseConverter(this.selectedCases)));
  }

  public checkIfButtonDisabled(): boolean {
    return this.selectedCases.length === 0;
  }

  public shareCaseSubmit() {
    this.store.dispatch(
      new fromCasesFeature.AddShareCases({
        sharedCases: converters.toShareCaseConverter(this.selectedCases),
      })
    );
  }

  public hasResults(): boolean {
    // With the adjusted change detection mechanism, we need to check that
    // we actually have a result view and it has results.
    return this.resultView && (this.resultView.results || []).length > 0;
  }

  public sort(sortParameters) {
    this.sortParameters = {
      ...this.sortParameters,
      column: sortParameters.column,
      order: sortParameters.order,
      type: sortParameters.type,
    };
    this.getElasticSearchResults(this.getEvent());
  }

  private triggerQuery() {
    if (this.elasticSearchFlag) {
      this.getElasticSearchResults(this.getEvent());
    } else {
      this.findCaseListPaginationMetadata(this.getEvent());
    }
  }

  public ngOnDestroy() {
    if (this.filterSubscription) {
      this.filterSubscription.unsubscribe();
    }
    if (this.resultSubscription) {
      this.resultSubscription.unsubscribe();
    }
    if (this.paginationSubscription) {
      this.paginationSubscription.unsubscribe();
    }
    if (this.caseFilterToggleSubscription) {
      this.caseFilterToggleSubscription.unsubscribe();
    }

    this.unsubscribe$.next(null);
    this.unsubscribe$.complete();
  }

  public getOrganisationDetailsFromStore(): void {
    this.store.dispatch(new fromStore.LoadOrganisation());
    this.orgStore.pipe(select(fromStore.getOrganisationSel)).subscribe((response) => {
      this.organisationDetails = response;
      if (this.organisationDetails?.organisationIdentifier) {
        sessionStorage.setItem('organisationDetails', JSON.stringify(this.organisationDetails));
      }
    });
  }

  public handleValidationErrors(validationErrors: CaseEditValidationError[]) {
    // Handle validation errors from the workbasket filters
    this.caseEditValidationErrors = validationErrors;
    this.filterValidationError = null;
  }
}
