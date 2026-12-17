import { safeJsonParse } from '@hmcts/ccd-case-ui-toolkit/json-utils';
import { CurrentUserService, AlertService, Jurisdiction, LoadingService } from '@hmcts/ccd-case-ui-toolkit';
import { Location as StateLocation } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, Optional } from '@angular/core';
import { Router } from '@angular/router';
import { FeatureToggleService, FilterService, FilterSetting } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { combineLatest, forkJoin, Observable, of, Subscription } from 'rxjs';
import { debounceTime, filter, map, mergeMap, switchMap } from 'rxjs/operators';
import { HMCTSServiceDetails } from '../../../app/models';
import { SessionStorageService } from '../../../app/services';
import { InfoMessage } from '../../../app/shared/enums/info-message';
import { InfoMessageCommService } from '../../../app/shared/services/info-message-comms.service';
import * as fromActions from '../../../app/store';
import { Actions, Role } from '../../../role-access/models';
import { InfoMessageType } from '../../../role-access/models/enums';
import { AllocateRoleService } from '../../../role-access/services';
import { MyWorkFilterComponent } from '../../components';
import { ListConstants } from '../../components/constants';
import { CaseService, SortOrder } from '../../enums';
import { Case, CaseFieldConfig, CaseServiceConfig, InvokedCaseAction } from '../../models/cases';
import { SortField } from '../../models/common';
import { Location, PaginationParameter, SearchCaseRequest, SortParameter } from '../../models/dtos';
import { LocationDataService, WASupportedJurisdictionsService, WorkAllocationCaseService } from '../../services';
import { JurisdictionsService } from '../../services/juridictions.service';
import { MyWorkFilterReadiness } from '../../services/my-work-filter-readiness.service';
import { handleFatalErrors, servicesMap, setServiceList, WILDCARD_SERVICE_DOWN } from '../../utils';

@Component({
  standalone: false,
  templateUrl: 'work-case-list-wrapper.component.html',
})
export class WorkCaseListWrapperComponent implements OnInit, OnDestroy {
  public specificPage: string = '';
  public showSpinner$: Observable<boolean>;
  public sortedBy: SortField;
  public locations$: Observable<Location[]>;
  public waSupportedJurisdictions$: Observable<string[]>;
  public waSupportedDetailedServices$: Observable<HMCTSServiceDetails[]>;
  public supportedJurisdictions: string[];
  public selectedServices: string[] = [];
  public pagination: PaginationParameter;
  public backUrl: string = null;
  public supportedRoles$: Observable<Role[]>;
  protected allJurisdictions: Jurisdiction[];
  protected allRoles: Role[];
  private pCases: Case[];
  public selectedLocations: string[] = [];

  /**
   * Mock CaseServiceConfig.
   */
  private readonly defaultCaseServiceConfig: CaseServiceConfig = {
    service: CaseService.IAC,
    defaultSortDirection: SortOrder.ASC,
    defaultSortFieldName: 'startDate',
    fields: this.fields,
  };

  private pCasesTotal: number;
  private pUniqueCases: number;
  public routeEventsSubscription: Subscription;

  // subscriptions
  private selectedLocationsSubscription: Subscription;
  private filterReadinessSubscription: Subscription;
  private initialFilterApplied = false;

  /**
   * Take in the Router so we can navigate when actions are clicked.
   */
  constructor(
    protected readonly ref: ChangeDetectorRef,
    protected readonly caseService: WorkAllocationCaseService,
    protected readonly filterService: FilterService,
    protected readonly router: Router,
    protected readonly infoMessageCommService: InfoMessageCommService,
    protected readonly sessionStorageService: SessionStorageService,
    protected readonly alertService: AlertService,
    protected readonly loadingService: LoadingService,
    protected readonly locationService: LocationDataService,
    protected readonly featureToggleService: FeatureToggleService,
    protected readonly waSupportedJurisdictionsService: WASupportedJurisdictionsService,
    protected readonly jurisdictionsService: JurisdictionsService,
    protected readonly rolesService: AllocateRoleService,
    protected readonly httpClient: HttpClient,
    protected store: Store<fromActions.State>,
    protected stateLocation: StateLocation,
    @Optional() protected readonly filterReadiness: MyWorkFilterReadiness | null = null
  ) {}

  public get cases(): Case[] {
    return this.pCases;
  }

  public set cases(value: Case[]) {
    this.pCases = value;
  }

  public get casesTotal(): number {
    return this.pCasesTotal;
  }

  public set casesTotal(value: number) {
    this.pCasesTotal = value;
  }

  public get uniqueCases(): number {
    return this.pUniqueCases;
  }

  public set uniqueCases(value: number) {
    this.pUniqueCases = value;
  }

  public get fields(): CaseFieldConfig[] {
    return [];
  }

  public get caseServiceConfig(): CaseServiceConfig {
    return this.defaultCaseServiceConfig;
  }

  public get emptyMessage(): string {
    return ListConstants.EmptyMessage.Default;
  }

  /**
   * To be overridden.
   */
  public get sortSessionKey(): string {
    return 'sortSessionKey';
  }

  /**
   * To be overridden.
   */
  public get view(): string {
    return 'default';
  }

  public get returnUrl(): string {
    return this.router ? this.router.url : '/mywork';
  }

  /**
   * Flag to indicate whether or not we've arrived here following a bad
   * request with a flag having been set on another route. The flag is
   * passed through the router and so is held in location state.
   */
  private get wasBadRequest(): boolean {
    const state = this.stateLocation.getState() as { badRequest?: boolean } | null;
    return !!state?.badRequest;
  }

  // only used for my work cases, all work cases has its own onInit method
  public ngOnInit(): void {
    this.loadSupportedJurisdictions();
    this.setupCaseWorkers();
    const ready = this.view === ListConstants.View.MyCases ? this.filterReadiness?.ready$ : undefined;
    this.filterReadinessSubscription = (ready ?? of(true)).subscribe(() => {
      this.setSelectedFiltersFromFilterSetting(this.filterService.get(MyWorkFilterComponent.FILTER_NAME));
      this.initialFilterApplied = true;
      this.loadCases();
      if (this.view === ListConstants.View.MyCases) {
        this.addFilterChangeSubscriber();
      }
    });
  }

  public loadSupportedJurisdictions(): void {
    // get supported jurisdictions on initialisation in order to get caseworkers by these services
    const userRoles$ = CurrentUserService.selectUserDetails(this.store, fromActions.getUserDetails).pipe(
      map((userDetails) =>
        userDetails.roleAssignmentInfo
          .filter((role) => role.roleName && role.roleName === 'task-supervisor')
          .map((role) => role.jurisdiction || null)
      )
    );

    // for all case lists other than all work
    const waJurisdictions$ = this.waSupportedJurisdictionsService.getWASupportedJurisdictions();
    this.waSupportedJurisdictions$ = combineLatest([userRoles$, waJurisdictions$]).pipe(
      map((jurisdictions) => {
        const areasOfJurisdiction = jurisdictions[0].includes(null) ? jurisdictions[1] : jurisdictions[0];
        const uniqueJurisdictionsValue = [...new Set(areasOfJurisdiction)];
        return uniqueJurisdictionsValue;
      })
    );

    // for all work cases (need detailed service information)
    const waDetailedJurisdictions$ = this.waSupportedJurisdictionsService.getDetailedWASupportedJurisdictions();
    this.waSupportedDetailedServices$ = combineLatest([userRoles$, waDetailedJurisdictions$]).pipe(
      map((jurisdictions) => {
        const fullServiceDetails = setServiceList(jurisdictions[0], jurisdictions[1]);
        this.supportedJurisdictions = fullServiceDetails.supportedJurisdictions;
        return fullServiceDetails.detailedWAServices;
      })
    );
  }

  public ngOnDestroy(): void {
    this.filterReadinessSubscription?.unsubscribe();
    if (this.selectedLocationsSubscription) {
      this.selectedLocationsSubscription.unsubscribe();
    }
  }

  // only present for my work cases
  public addFilterChangeSubscriber() {
    this.selectedLocationsSubscription = this.filterService
      .getStream(MyWorkFilterComponent.FILTER_NAME)
      .pipe(
        debounceTime(200),
        filter((f: FilterSetting) => f?.hasOwnProperty('fields'))
      )
      .subscribe((f: FilterSetting) => {
        const { selectedLocations, selectedServices } = this.getSelectedFiltersFromFilterSetting(f);
        const filtersChanged =
          !this.listsEqual(selectedLocations, this.selectedLocations) ||
          !this.listsEqual(selectedServices, this.selectedServices);

        this.selectedLocations = selectedLocations;
        this.selectedServices = selectedServices;

        // The if below stops cases reloading when filter is applied with no changes
        // Also stops duplicate calls to the API when initialising the component
        if (filtersChanged) {
          this.doLoad();
        }
      });
  }

  public setupCaseWorkers(): void {
    this.waSupportedJurisdictions$
      .pipe(switchMap((jurisdictions) => this.rolesService.getValidRoles(jurisdictions)))
      .subscribe((roles) => (this.allRoles = roles));
    // Try to get the sort order out of the session.
    const stored = this.sessionStorageService.getItem(this.sortSessionKey);
    if (stored) {
      const parsed = safeJsonParse<{ fieldName: string; order: SortOrder }>(stored, null);
      if (parsed) {
        const { fieldName, order } = parsed;
        this.sortedBy = {
          fieldName,
          order: order as SortOrder,
        };
      }
    }
    if (!this.sortedBy?.fieldName) {
      // Otherwise, set up the default sorting.
      this.sortedBy = {
        fieldName: this.caseServiceConfig.defaultSortFieldName,
        order: this.caseServiceConfig.defaultSortDirection,
      };
    }

    this.pagination = {
      page_number: 1,
      page_size: 25,
    };
  }

  /**
   * Load the cases to display in the component.
   */
  public loadCases(): void {
    if (this.wasBadRequest) {
      this.refreshCases();
    } else {
      this.doLoad();
    }
  }

  /**
   * On the return of the refreshed cases, we throw up a refresh message.
   */
  public refreshCases(): void {
    this.infoMessageCommService.addMessage({
      type: InfoMessageType.INFO,
      message: InfoMessage.LIST_OF_CASES_REFRESHED,
    });
    this.doLoad();
  }

  public performSearch(): Observable<any> {
    const searchRequest = this.getSearchCaseRequestPagination();
    return this.caseService.searchCase({ searchRequest, view: this.view });
  }

  public performSearchPagination(): Observable<any> {
    const searchRequest = this.getSearchCaseRequestPagination();
    if (this.view === 'AllWorkCases') {
      return this.caseService.getCases({ searchRequest, view: this.view });
    } else if (this.view === 'MyCases') {
      return this.caseService.getMyCases({ searchRequest, view: this.view });
    }

    return this.caseService.getMyAccess({ searchRequest, view: this.view });
  }

  /**
   * Get a search case request appropriate to the current view,
   * sort order, etc.
   */
  public getSearchCaseRequestPagination(): SearchCaseRequest {
    return {
      search_parameters: [],
      sorting_parameters: [this.getSortParameter()],
      pagination_parameters: this.getPaginationParameter(),
    };
  }

  public getSortParameter(): SortParameter {
    return {
      sort_by: this.sortedBy.fieldName,
      sort_order: this.sortedBy.order,
    };
  }

  public getPaginationParameter(): PaginationParameter {
    return { ...this.pagination };
  }

  /**
   * We need to sort the Case List based on the fieldName.
   *
   * Following on from this function we will need to retrieve the sorted cases from
   * the WA Api, once we have these then we need to set the cases and fields, and pass
   * these into the CaseListComponent.
   *
   * @param fieldName - ie. 'caseName'
   */
  public onSortHandler(fieldName: string): void {
    let order: SortOrder = SortOrder.ASC;
    if (this.sortedBy.fieldName === fieldName && this.sortedBy.order === SortOrder.ASC) {
      order = SortOrder.DESC;
    }
    this.sortedBy = { fieldName, order };
    this.sessionStorageService.setItem(this.sortSessionKey, JSON.stringify(this.sortedBy));

    this.loadCases();
  }

  /**
   * InvokedCaseAction from the Case List Component, so that we can handle the User's
   * action.
   */
  public onActionHandler(caseAction: InvokedCaseAction): void {
    const actionedCase = caseAction.invokedCase;
    const thisAction = caseAction.action;
    let actionUrl = '';
    if (thisAction.id === Actions.Reallocate) {
      actionUrl = `role-access/allocate-role/${thisAction.id}?caseId=${actionedCase.case_id}&roleCategory=${actionedCase.role_category}&assignmentId=${actionedCase.id}&caseType=${actionedCase.case_type}&jurisdiction=${actionedCase.jurisdictionId}&actorId=${actionedCase.assignee}&typeOfRole=${actionedCase.case_role}`;
    } else if (thisAction.id === Actions.Remove) {
      actionUrl = `role-access/allocate-role/${thisAction.id}?caseId=${actionedCase.case_id}&assignmentId=${actionedCase.id}&caseType=${actionedCase.case_type}&jurisdiction=${actionedCase.jurisdictionId}&typeOfRole=${actionedCase.case_role}`;
    }
    this.router.navigateByUrl(actionUrl, { state: { backUrl: this.backUrl } });
  }

  public onPaginationHandler(pageNumber: number): void {
    this.pagination.page_number = pageNumber;
    this.doLoad();
  }

  // Do the actual load. This is separate as it's called from two methods.
  protected doLoad(): void {
    if (
      this.view === ListConstants.View.MyCases &&
      this.filterReadiness &&
      (!this.initialFilterApplied || this.filterReadiness.blockedReason)
    ) {
      return;
    }

    this.showSpinner$ = this.loadingService.isLoading as any;
    const loadingToken = this.loadingService.register();
    const casesSearch$ = this.performSearchPagination();
    const mappedSearchResult$ = casesSearch$.pipe(
      mergeMap((result) => {
        if (result?.cases) {
          const judicialUserIds = result.cases
            .filter((theCase) => theCase.role_category === 'JUDICIAL')
            .map((thisCase) => thisCase.assignee);
          if (judicialUserIds && judicialUserIds.length > 0 && this.view !== 'MyCases') {
            // may want to determine judicial workers by services in filter
            return this.rolesService.getCaseRolesUserDetails(judicialUserIds, this.selectedServices).pipe(
              switchMap((judicialUserData) => {
                const judicialNamedCases = result.cases.map((judicialCase) => {
                  const currentCase = judicialCase;
                  const theJUser = judicialUserData.find((judicialUser) => judicialUser.sidam_id === judicialCase.assignee);
                  if (theJUser) {
                    currentCase.actorName = theJUser.known_as;
                    return currentCase;
                  }
                  return currentCase;
                });
                result.cases = judicialNamedCases;
                return of(result);
              })
            );
          }

          return of(result);
        }

        return of(result);
      })
    );

    forkJoin([mappedSearchResult$, this.jurisdictionsService.getJurisdictions()]).subscribe(
      (results) => {
        const result = results[0];
        this.allJurisdictions = results[1];
        this.loadingService.unregister(loadingToken);
        this.cases = result.cases;
        this.casesTotal = result.total_records;
        this.uniqueCases = result.unique_cases;
        this.cases.forEach((item) => {
          if (this.allJurisdictions?.find((jur) => jur.id === item.jurisdiction)) {
            item.jurisdiction = this.allJurisdictions.find((jur) => jur.id === item.jurisdiction).name;
          } else if (servicesMap[item.jurisdiction]) {
            item.jurisdiction = servicesMap[item.jurisdiction];
          }
          if (this.allRoles?.find((role) => role.roleId === item.case_role)) {
            item.role = this.allRoles.find((role) => role.roleId === item.case_role).roleName;
          }
        });
        this.ref.detectChanges();
      },
      (error) => {
        this.loadingService.unregister(loadingToken);
        handleFatalErrors(error.status, this.router, WILDCARD_SERVICE_DOWN);
      }
    );
  }

  protected setUpLocationsAndJurisdictions(): void {
    this.loadSupportedJurisdictions();
    this.locations$ = this.waSupportedJurisdictions$.pipe(
      switchMap((jurisdictions) => this.locationService.getLocations(jurisdictions))
    );
  }

  // check lists are equal, regardless of order
  private listsEqual(newList: string[], currentList: string[]): boolean {
    if (newList.length !== currentList.length) {
      return false;
    }
    return newList.every((item) => currentList.includes(item));
  }

  // Set the selected filters from the filter setting on initialisation of the component
  private setSelectedFiltersFromFilterSetting(filterSetting: FilterSetting | null): void {
    if (!filterSetting?.fields) {
      return;
    }
    const { selectedLocations, selectedServices } = this.getSelectedFiltersFromFilterSetting(filterSetting);
    this.selectedLocations = selectedLocations;
    this.selectedServices = selectedServices;
  }

  // Get the selected filters from the filter setting
  private getSelectedFiltersFromFilterSetting(filterSetting: FilterSetting): {
    selectedLocations: string[];
    selectedServices: string[];
  } {
    const locations = filterSetting.fields.find((field) => field.name === 'locations')?.value || [];
    const services = filterSetting.fields.find((field) => field.name === 'services')?.value || [];

    return {
      selectedLocations: locations.map((location) => location.epimms_id),
      selectedServices: services.filter((service) => service !== 'services_all'),
    };
  }
}
