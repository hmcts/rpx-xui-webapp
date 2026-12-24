import { safeJsonParse } from '@hmcts/ccd-case-ui-toolkit/json-utils';
import { CurrentUserService, SessionStorageService } from '@hmcts/ccd-case-ui-toolkit';
import { Location as AngularLocation } from '@angular/common';
import { Component, EventEmitter, Input, OnDestroy, OnInit, Optional, Output, ViewEncapsulation } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import {
  BookingCheckType,
  FeatureToggleService,
  FilterConfig,
  FilterError,
  FilterFieldConfig,
  FilterPersistence,
  FilterService,
  FilterSetting,
} from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { EMPTY, Subscription, combineLatest, of, throwError } from 'rxjs';
import { catchError, filter, finalize, map, switchMap, take } from 'rxjs/operators';
import * as _ from 'underscore';
import { ErrorMessage } from '../../../app/models';
import * as fromAppStore from '../../../app/store';
import { Location, LocationByEpimmsModel } from '../../models/dtos';
import Task from '../../models/tasks/task.model';
import { LocationDataService, WASupportedJurisdictionsService, WorkAllocationTaskService } from '../../services';
import { MyWorkFilterReadiness } from '../../services/my-work-filter-readiness.service';
import { TaskTypesService } from '../../services/task-types.service';
import { handleFatalErrors, locationWithinRegion, servicesMap, WILDCARD_SERVICE_DOWN } from '../../utils';

export const LOCATION_ERROR: ErrorMessage = {
  title: 'There is a problem',
  description: 'At least one location is required',
  fieldId: 'myWork',
};

export const BOOKING_LOCATION_ERROR: ErrorMessage = {
  title: 'There is a problem',
  description: 'We could not load all your booking locations. Try again.',
  fieldId: 'booking-location-retry',
};

@Component({
  standalone: false,
  selector: 'exui-my-work-filter',
  templateUrl: './my-work-filter.component.html',
  styleUrls: ['my-work-filter.component.scss'],
  encapsulation: ViewEncapsulation.None,
})
export class MyWorkFilterComponent implements OnInit, OnDestroy {
  public static readonly FILTER_NAME = 'my-work-filter';
  @Input() public persistence: FilterPersistence;
  @Output() public errorChanged: EventEmitter<ErrorMessage> = new EventEmitter();
  public allowTypesOfWorkFilter = true;
  public appStoreSub: Subscription;
  public showFilteredText = false;
  public noDefaultLocationMessage = 'Use the work filter to show tasks and cases based on service, work type and location';
  public error: ErrorMessage;
  public bookingLocationLookupFailed = false;
  public bookingLocationRetryPending = false;
  public filterOptionsReady = false;
  public fieldsConfig: FilterConfig = {
    persistence: 'session',
    id: MyWorkFilterComponent.FILTER_NAME,
    fields: [],
    cancelButtonText: 'Reset to default',
    applyButtonText: 'Apply',
    cancelSetting: null,
    showCancelFilterButton: false,
  };

  public allLocations: string[] = [];
  public defaultLocations: any[] = null;
  public baseLocations: string[] = [];
  public baseLocationServices: string[] = [];
  public defaultTypesOfWork: string[] = [];
  public fieldsSettings: FilterSetting = {
    id: MyWorkFilterComponent.FILTER_NAME,
    fields: [],
  };

  public selectedLocations: string[] = [];
  public bookingLocations: string[] = [];
  public toggleFilter = false;
  public errorSubscription: Subscription;
  private readonly bookingFilterApplied: boolean;
  private readonly bookingHandoffKey: string;
  private routeSubscription: Subscription;
  private subscription: Subscription;
  private selectedLocationsSubscription: Subscription;
  private filterInitializationFailedOnMyAccess = false;
  public hideFilter: boolean;

  /**
   * Accept the SessionStorageService for adding to and retrieving from sessionStorage.
   */
  constructor(
    private readonly route: ActivatedRoute,
    private readonly location: AngularLocation,
    private readonly filterService: FilterService,
    private readonly locationService: LocationDataService,
    private readonly router: Router,
    private readonly taskService: WorkAllocationTaskService,
    private readonly service: WASupportedJurisdictionsService,
    private readonly taskTypesService: TaskTypesService,
    private readonly sessionStorageService: SessionStorageService,
    private readonly appStore: Store<fromAppStore.State>,
    private readonly featureToggleService: FeatureToggleService,
    @Optional() private readonly filterReadiness: MyWorkFilterReadiness | null = null
  ) {
    // The filter can be created after NavigationEnd, when there is no current navigation.
    const navigationState = this.router.getCurrentNavigation()?.extras?.state ?? history.state;
    this.bookingLocations = navigationState?.location?.ids ?? [];
    this.bookingFilterApplied = false;
    if (this.bookingLocations.length) {
      const handoffId = navigationState?.bookingHandoffId ?? crypto.randomUUID();
      this.bookingHandoffKey = `booking-filter-applied:${handoffId}`;
      this.bookingFilterApplied = this.sessionStorageService.getItem(this.bookingHandoffKey) === 'true';
      if (!navigationState?.bookingHandoffId) {
        // Identify the originating entry before asynchronous initialization or a tab change.
        // Completion is stored separately only after the booking filter is persisted.
        history.replaceState({ ...history.state, ...navigationState, bookingHandoffId: handoffId }, '');
      }
    }
    const isMyAccessRoute = (): boolean => {
      let snapshot = this.route.snapshot;
      while (snapshot.firstChild) {
        snapshot = snapshot.firstChild;
      }
      return snapshot.url?.[0]?.path === 'my-access';
    };
    this.hideFilter = isMyAccessRoute();
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => {
      this.hideFilter = isMyAccessRoute();
      if (this.hideFilter) {
        this.toggleFilter = false;
        this.onToggleFilter(this.toggleFilter);
      }
    });
  }

  private static hasBeenFiltered(
    f: FilterSetting,
    cancelSetting: FilterSetting,
    assignedTasks: Task[] | null,
    currentTasks: Task[],
    pathname
  ): boolean {
    const baseLocations = cancelSetting.fields.find((field) => field.name === 'locations');
    const locations = f.fields.find((field) => field.name === 'locations');
    const fieldsNoLocations = f.fields.filter((field) => field.name !== 'locations');
    const cancelFieldsNoLocations = cancelSetting.fields.filter((field) => field.name !== 'locations');
    if (pathname.includes('work/my-work/list')) {
      return Array.isArray(assignedTasks) && assignedTasks.length !== currentTasks.length;
    }
    return (
      !_.isEqual(fieldsNoLocations, cancelFieldsNoLocations) || !MyWorkFilterComponent.hasBaseLocations(locations, baseLocations)
    );
  }

  private static hasBaseLocations(locations, baseLocations): boolean {
    if (!(locations.value && locations.value.length > 0)) {
      return false;
    }
    const result = locations.value.filter((location) =>
      baseLocations.value.find((baseLocation) => _.isEqual(location, baseLocation))
    );
    return result.length >= baseLocations.value.length;
  }

  public ngOnInit(): void {
    // Clear fields to prevent duplication of filter
    this.fieldsConfig.fields = [];

    this.setPersistenceAndDefaultLocations();
    this.setErrors();
    this.loadFilterOptions();
    this.setAllowTypesOfWorkFilter(this.router.url);
    this.routeSubscription = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.setAllowTypesOfWorkFilter(this.router.url);
        this.toggleFilter = false;
        if (this.filterInitializationFailedOnMyAccess && !this.hideFilter) {
          this.filterInitializationFailedOnMyAccess = false;
          this.loadFilterOptions();
        }
      }
    });
  }

  public retryBookingLocations(): void {
    if (!this.bookingLocationLookupFailed || this.bookingLocationRetryPending) {
      return;
    }
    this.bookingLocationRetryPending = true;
    this.loadFilterOptions();
  }

  private loadFilterOptions(): void {
    const applyingBookingAtStart =
      this.bookingLocations.length > 0 &&
      (!this.bookingFilterApplied || !this.filterService.get(MyWorkFilterComponent.FILTER_NAME));
    const recoveringBooking = applyingBookingAtStart || this.bookingLocationRetryPending;
    let locationLookupFailed = false;
    if (applyingBookingAtStart) {
      this.defaultLocations = this.bookingLocations;
    } else if (this.bookingLocations.length && this.bookingFilterApplied) {
      this.defaultLocations = null;
    }
    const canRestoreEarly = !recoveringBooking && !history.state?.location?.id;
    let initialFilterSettled = false;
    const finishRestore = (available: boolean): void => {
      initialFilterSettled = true;
      this.filterReadiness?.finish(available);
    };
    this.subscription = combineLatest([
      this.service.getWASupportedJurisdictions(),
      CurrentUserService.selectUserDetails(this.appStore, fromAppStore.getUserDetails),
    ])
      .pipe(
        take(1),
        switchMap(([supportedServices, userDetails]) => {
          const assignedServices = (userDetails.roleAssignmentInfo ?? [])
            .filter((assignment) => assignment.roleType === 'ORGANISATION')
            .map((assignment) => assignment.jurisdiction);
          const enabledServices = supportedServices.filter(Boolean);
          const eligibleServices = _.intersection(assignedServices, enabledServices).sort();
          if (!enabledServices.length && this.filterReadiness) {
            this.filterReadiness.blockedReason = 'no-enabled-services';
            finishRestore(false);
            return EMPTY;
          }
          if (canRestoreEarly && this.restoreSavedServices(eligibleServices, enabledServices)) {
            finishRestore(true);
          }

          return combineLatest([
            this.taskTypesService.getTypesOfWork(),
            this.taskService.getUsersAssignedTasks().pipe(
              // An ordinary visit can initialize its filter without an assigned-task count for the badge.
              catchError((error) => (canRestoreEarly && !this.bookingFilterApplied ? of(null) : throwError(() => error)))
            ),
            this.locationService.getSpecificLocations(this.defaultLocations, this.baseLocationServices).pipe(
              catchError((error) => {
                locationLookupFailed = true;
                return throwError(() => error);
              })
            ),
            this.featureToggleService.getValue('ServiceNames', servicesMap),
          ]).pipe(
            map(([typesOfWork, assignedTasks, locations, serviceNamesMap]) => ({
              typesOfWork,
              assignedTasks,
              locations,
              serviceNamesMap,
              eligibleServices,
              enabledServices,
            })),
            catchError((error) => {
              // The completed handoff has already released its list. Only the filter panel is affected.
              if (
                initialFilterSettled &&
                this.bookingFilterApplied &&
                !this.hideFilter &&
                error?.status !== 401 &&
                error?.status !== 403
              ) {
                return EMPTY;
              }
              return throwError(() => error);
            })
          );
        }),
        take(1),
        catchError((error) => {
          const accessDenied = error?.status === 401 || error?.status === 403;
          const bookingLookupFailed =
            recoveringBooking && !locationLookupFailed && (error?.status === 500 || error?.status === 503);
          if (((recoveringBooking || this.bookingFilterApplied) && accessDenied) || bookingLookupFailed) {
            handleFatalErrors(error.status, this.router);
            return EMPTY;
          }
          if (recoveringBooking && locationLookupFailed) {
            this.bookingLocationLookupFailed = true;
            this.error = { ...BOOKING_LOCATION_ERROR };
            this.errorChanged.emit(this.error);
            return EMPTY;
          }
          if (this.filterReadiness && this.hideFilter) {
            this.filterInitializationFailedOnMyAccess = true;
            return EMPTY;
          }
          if (this.filterReadiness && !initialFilterSettled) {
            handleFatalErrors(error?.status, this.router, WILDCARD_SERVICE_DOWN);
            return EMPTY;
          }
          return throwError(() => error);
        }),
        finalize(() => (this.bookingLocationRetryPending = false))
      )
      .subscribe(({ typesOfWork, assignedTasks, locations, serviceNamesMap, eligibleServices, enabledServices }) => {
        const savedFilter = this.filterService.get(MyWorkFilterComponent.FILTER_NAME);
        const applyingBooking = this.bookingLocations.length > 0 && (!this.bookingFilterApplied || !savedFilter);
        const resolvedIds = new Set(locations.map((location) => location.epimms_id));
        if (applyingBooking && this.bookingLocations.some((id) => !resolvedIds.has(id))) {
          this.bookingLocationLookupFailed = true;
          this.error = { ...BOOKING_LOCATION_ERROR };
          this.errorChanged.emit(this.error);
          return;
        }
        const savedDuringLookup = this.bookingFilterApplied && applyingBookingAtStart && !applyingBooking;
        if (savedDuringLookup) {
          this.defaultLocations = null;
        }
        this.setUpServicesFilter(eligibleServices, serviceNamesMap);
        this.setUpLocationFilter(savedDuringLookup ? [] : locations);
        this.setUpTypesOfWorkFilter(typesOfWork);
        if (
          savedFilter &&
          this.bookingFilterApplied &&
          !applyingBooking &&
          (savedDuringLookup || this.bookingLocationLookupFailed)
        ) {
          this.filterService.persist(savedFilter, 'memory');
        } else {
          this.persistFirstSetting();
        }
        if (!initialFilterSettled) {
          finishRestore(this.restoreSavedServices(eligibleServices, enabledServices));
        }
        this.subscribeToFilters(assignedTasks);
        this.filterOptionsReady = true;
        if (this.bookingLocationLookupFailed) {
          this.bookingLocationLookupFailed = false;
          this.error = null;
          this.errorChanged.emit(null);
        }
      });
  }

  public ngOnDestroy(): void {
    if (this.appStoreSub && !this.appStoreSub.closed) {
      this.appStoreSub.unsubscribe();
    }

    if (this.subscription && !this.subscription.closed) {
      this.subscription.unsubscribe();
    }

    if (this.selectedLocationsSubscription && !this.selectedLocationsSubscription.closed) {
      this.selectedLocationsSubscription.unsubscribe();
    }

    if (this.errorSubscription && !this.errorSubscription.closed) {
      this.errorSubscription.unsubscribe();
    }

    if (this.routeSubscription) {
      this.routeSubscription.unsubscribe();
    }
  }

  private subscribeToFilters(assignedTasks: Task[] | null): void {
    this.selectedLocationsSubscription = combineLatest([
      this.filterService.getStream(MyWorkFilterComponent.FILTER_NAME),
      this.taskService.currentTasks$,
    ])
      .pipe(
        map(([f, tasks]: [FilterSetting, Task[]]) => {
          if (!f) {
            f = {
              id: MyWorkFilterComponent.FILTER_NAME,
              reset: false,
              fields: this.fieldsConfig.cancelSetting.fields,
            };
          }
          return [f, tasks];
        }),
        filter(([f]: [FilterSetting, Task[]]) => f?.hasOwnProperty('fields'))
      )
      .subscribe(([f, currentTasks]: [FilterSetting, Task[]]) => {
        this.showFilteredText = MyWorkFilterComponent.hasBeenFiltered(
          f,
          this.fieldsConfig.cancelSetting,
          assignedTasks,
          currentTasks,
          this.location.path()
        );
        this.toggleFilter = false;
      });
  }

  private setPersistenceAndDefaultLocations(): void {
    this.fieldsConfig.persistence = this.persistence || 'session';
    const filterService = this.filterService.get(MyWorkFilterComponent.FILTER_NAME);
    const availableLocations =
      filterService && filterService.fields && filterService.fields.find((field) => field.name === 'locations');
    const isLocationsAvailable: boolean = availableLocations && availableLocations.value && availableLocations.value.length > 0;
    const regionLocations = safeJsonParse<any[]>(this.sessionStorageService.getItem('regionLocations'), []);
    const bookableServices = safeJsonParse<string[]>(this.sessionStorageService.getItem('bookableServices'), []);
    // get booking locations
    if (this.bookingLocations.length > 0 && (!this.bookingFilterApplied || !filterService)) {
      this.defaultLocations = this.bookingLocations;
    } else if (history.state?.location?.id) {
      const location: Location = history.state.location;
      this.defaultLocations = [location.id];
    }
    this.appStoreSub = CurrentUserService.selectUserDetails(this.appStore, fromAppStore.getUserDetails).subscribe(
      (userDetails) => {
        const isFeePaidJudgeWithNoBooking: boolean =
          this.bookingLocations.length === 0 &&
          !userDetails.roleAssignmentInfo?.some((p) => p.roleType && p.roleType === 'ORGANISATION' && !p.bookable);
        if (isFeePaidJudgeWithNoBooking) {
          this.sessionStorageService.removeItem(MyWorkFilterComponent.FILTER_NAME);
        } else if (!filterService && !isLocationsAvailable) {
          const baseLocations: string[] = [];
          userDetails.roleAssignmentInfo.forEach((roleAssignment) => {
            const roleJurisdiction = roleAssignment.jurisdiction;
            if (
              roleJurisdiction &&
              roleAssignment.roleType === 'ORGANISATION' &&
              !bookableServices.includes(roleAssignment.jurisdiction) &&
              roleAssignment.baseLocation &&
              roleAssignment.substantive.toLocaleLowerCase() === 'y'
            ) {
              // EUI-7339 - Added to ensure default locations are actually selectable
              if (
                !roleAssignment.region ||
                locationWithinRegion(regionLocations, roleAssignment.region, roleAssignment.baseLocation)
              ) {
                baseLocations.push(roleAssignment.baseLocation);
                this.baseLocationServices = [...this.baseLocationServices, roleAssignment.jurisdiction];
              }
            }
          });
          this.baseLocationServices = Array.from(new Set(this.baseLocationServices));
          this.defaultLocations =
            this.defaultLocations && this.defaultLocations.length > 0
              ? this.defaultLocations
              : Array.from(new Set(baseLocations));
        }
      }
    );
  }

  public get workListBlockedReason(): MyWorkFilterReadiness['blockedReason'] {
    return this.filterReadiness?.blockedReason ?? null;
  }

  private restoreSavedServices(eligibleServices: string[], enabledServices: string[]): boolean {
    const savedFilter = this.filterService.get(MyWorkFilterComponent.FILTER_NAME);
    if (!savedFilter?.fields || !enabledServices.length) {
      return false;
    }

    const savedServices = savedFilter.fields.find((field) => field.name === 'services');
    const savedValues = [savedServices?.value ?? []].flat();
    const savedCodes = savedValues.filter((service) => service !== 'services_all');
    // IDAM roles can open My Work without an eligible assignment. Existing choices can survive, but defaults still come from assignments.
    const allowedSavedServices = eligibleServices.length ? eligibleServices : enabledServices;
    const survivingServices = savedCodes.filter((service) => allowedSavedServices.includes(service));
    if (this.filterReadiness && savedCodes.length && !survivingServices.length && !eligibleServices.length) {
      this.filterReadiness.blockedReason = 'retired-selection';
      return true;
    }
    const allEligibleSelected = eligibleServices.length > 0 && survivingServices.length === eligibleServices.length;
    const staleSelectAll = savedValues.includes('services_all') && !allEligibleSelected;
    if (
      Array.isArray(savedServices?.value) &&
      (savedCodes.length || !eligibleServices.length) &&
      survivingServices.length === savedCodes.length &&
      !staleSelectAll
    ) {
      return true;
    }

    const effectiveServices = survivingServices.length ? survivingServices : eligibleServices;
    const value =
      eligibleServices.length && effectiveServices.length === eligibleServices.length
        ? ['services_all', ...effectiveServices]
        : effectiveServices;
    const fields = savedServices
      ? savedFilter.fields.map((field) => (field === savedServices ? { ...field, value } : field))
      : [...savedFilter.fields, { name: 'services', value }];
    this.filterService.persist({ ...savedFilter, fields }, 'memory');
    return true;
  }

  private persistFirstSetting(): void {
    const savedFilterSetting = this.filterService.get(MyWorkFilterComponent.FILTER_NAME);
    // if there are bookings we have been led to this by or if there is no saved filter
    if ((this.defaultLocations && this.defaultLocations.length > 0) || !savedFilterSetting) {
      this.filterService.persist(this.fieldsSettings, this.fieldsConfig.persistence);
      if (this.bookingLocations.length && this.bookingHandoffKey) {
        this.sessionStorageService.setItem(this.bookingHandoffKey, 'true');
      }
      this.filterService.isInitialSetting = true;
    }
  }

  private setErrors(): void {
    this.errorSubscription = this.filterService.givenErrors.subscribe((errors: FilterError[]) => {
      if (this.bookingLocationLookupFailed) {
        return;
      }
      if (errors) {
        this.error = LOCATION_ERROR;
        this.error.multiple = true;
        this.error.errors = errors;
      } else {
        this.error = null;
      }
      this.errorChanged.emit(this.error);
    });
  }

  private setUpLocationFilter(locations: LocationByEpimmsModel[]): void {
    const field: FilterFieldConfig = {
      name: 'locations',
      options: [],
      title: 'Search for a location by name',
      titleHint: '(optional)',
      locationTitle: 'Leave blank to return all locations available to you.',
      minSelected: null,
      maxSelected: null,
      lineBreakBefore: true,
      findLocationField: 'services',
      displayMinSelectedError: true,
      type: 'find-location',
      enableAddButton: true,
      bookingCheckType: BookingCheckType.BOOKINGS_AND_BASE,
    };
    let baseLocation = null;
    // if there are no booking locations selected then check for base location for salary judge
    if (locations.length === 0 && this.route.snapshot.data?.locations) {
      baseLocation = this.route.snapshot.data.locations;
    }

    this.fieldsSettings.fields = [
      ...this.fieldsSettings.fields,
      {
        name: 'locations',
        value: baseLocation ? baseLocation : locations,
      },
    ];
    this.fieldsConfig.cancelSetting = JSON.parse(JSON.stringify(this.fieldsSettings));
    this.fieldsConfig.fields.push(field);
  }

  private setUpTypesOfWorkFilter(typesOfWork: any[]): void {
    if (!typesOfWork.length) {
      return;
    }
    const field: FilterFieldConfig = {
      name: 'types-of-work',
      options: [
        {
          key: 'types_of_work_all',
          label: 'All work types',
          selectAll: true,
        },
        ...typesOfWork,
      ],
      minSelected: 1,
      maxSelected: null,
      lineBreakBefore: true,
      displayMinSelectedError: true,
      minSelectedError: 'Select a type of work',
      title: 'Types of work',
      type: 'checkbox',
    };
    const defaultFields = typesOfWork.map((typeOfWork) => typeOfWork.key);
    this.fieldsSettings.fields = [
      ...this.fieldsSettings.fields,
      {
        name: 'types-of-work',
        value: ['types_of_work_all', ...defaultFields],
      },
    ];
    this.fieldsConfig.cancelSetting = JSON.parse(JSON.stringify(this.fieldsSettings));
    this.fieldsConfig.fields.push(field);
  }

  private setUpServicesFilter(eligibleServices: string[], serviceNamesMap: { [key: string]: string }): void {
    if (!eligibleServices.length) {
      return;
    }

    const field: FilterFieldConfig = {
      name: 'services',
      options: [
        {
          key: 'services_all',
          label: 'Select all',
          selectAll: true,
        },
        ...eligibleServices.map((service) => {
          return {
            key: service,
            label: serviceNamesMap[service] || service,
          };
        }),
      ],
      minSelected: 1,
      maxSelected: null,
      lineBreakBefore: false,
      displayMinSelectedError: true,
      minSelectedError: 'Select a service',
      title: 'Services',
      type: 'checkbox-large',
    };

    const fieldSetting = this.fieldsSettings.fields.find((f) => f.name === 'services');
    if (fieldSetting) {
      fieldSetting.value = ['services_all', ...eligibleServices];
    } else {
      this.fieldsSettings.fields = [
        ...this.fieldsSettings.fields,
        {
          name: 'services',
          value: ['services_all', ...eligibleServices],
        },
      ];
    }

    this.fieldsConfig.cancelSetting = JSON.parse(JSON.stringify(this.fieldsSettings));
    const fieldConfig = this.fieldsConfig.fields.find((f) => f.name === 'services');
    if (!fieldConfig) {
      this.fieldsConfig.fields.push(field);
    }
  }

  /**
   * Sets the value of the allowTypesOfWorkFilter boolean determined by provided params
   *
   * @param url - the url string to check against
   * @param myCaseUrl - the string to search for in the url
   */
  private setAllowTypesOfWorkFilter(url: string, myCasesUrl = 'my-work/my-cases'): void {
    this.allowTypesOfWorkFilter = !url.includes(myCasesUrl);
  }

  /**
   * Toggles the filter state
   *
   * @param showTypesOfWorkFilter - used to determine whether the types-of-work filters will be displayed
   */
  public onToggleFilter(showTypesOfWorkFilter: boolean): void {
    this.toggleFilter = !this.toggleFilter;
    if (this.toggleFilter) {
      setTimeout(() => {
        const typesOfWorkParentElem = document.getElementById('types-of-work')?.closest('.contain-classes');
        if (typesOfWorkParentElem) {
          (typesOfWorkParentElem as HTMLElement).style.display = showTypesOfWorkFilter ? 'block' : 'none';
        }
      }, 0);
    }
  }
}
