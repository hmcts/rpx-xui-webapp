import { CurrentUserService, CaseTab, CaseView } from '@hmcts/ccd-case-ui-toolkit';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { FeatureToggleService } from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { combineLatest, of, Observable, Subject, BehaviorSubject } from 'rxjs';
import { catchError, filter, map, shareReplay, takeUntil } from 'rxjs/operators';
import { AppUtils } from '../../../app/app-utils';
import { UserRole } from '../../../app/models/user-details.model';
import * as fromRoot from '../../../app/store';
import { AllocateRoleService } from '../../../role-access/services';
import { WAFeatureConfig } from '../../../work-allocation/models/common/service-config.model';
import { WASupportedJurisdictionsService } from '../../../work-allocation/services';
import { Utils } from '../../utils/utils';
import { HearingJurisdictionConfigService } from '../../../app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { LoggerService } from '../../../app/services/logger/logger.service';
import { DeploymentEnvironmentEnum } from '../../../app/enums/deployment-environment-enum';
import { LaunchDarklyDefaultsConstants } from '../../../app/services/ccd-config/launch-darkly-defaults.constants';
import { EnvironmentService } from '../../../app/shared/services/environment.service';

type SpecialTabId = 'tasks' | 'roles-and-access' | 'hearings';

@Component({
  standalone: false,
  selector: 'exui-case-viewer-container',
  templateUrl: './case-viewer-container.component.html',
  styleUrls: ['./case-viewer-container.component.scss'],
})
export class CaseViewerContainerComponent implements OnInit {
  public prependedTabs$: Observable<CaseTab[]>;
  public appendedTabs$: Observable<CaseTab[]>;
  public userRoles$: Observable<string[]>;
  private retryCount: number;
  private readonly destroy$ = new Subject<void>();
  private hearingTabSuppliedByCCD: boolean;
  private readonly caseDetailsSubject = new BehaviorSubject<CaseView | null>(null);
  public readonly caseDetails$ = this.caseDetailsSubject.asObservable();

  private readonly prependedTabs: CaseTab[] = [
    {
      id: 'tasks',
      label: 'Tasks',
      fields: [],
      show_condition: null,
    },
    {
      id: 'roles-and-access',
      label: 'Roles and access',
      fields: [],
      show_condition: null,
    },
  ];

  private readonly appendedTabs: CaseTab[] = [
    {
      id: 'hearings',
      label: 'Hearings',
      fields: [],
      show_condition: null,
    },
  ];

  private deploymentEnv = DeploymentEnvironmentEnum.PROD;
  private waServiceConfig$!: Observable<WAFeatureConfig>;

  constructor(
    private readonly route: ActivatedRoute,
    private readonly store: Store<fromRoot.State>,
    private readonly featureToggleService: FeatureToggleService,
    private readonly allocateRoleService: AllocateRoleService,
    protected readonly hearingJurisdictionConfigService: HearingJurisdictionConfigService,
    private readonly loggerService: LoggerService,
    private readonly waService: WASupportedJurisdictionsService,
    private readonly environmentService: EnvironmentService,
    private readonly router: Router,
    private readonly window: Window
  ) {
    this.userRoles$ = CurrentUserService.selectUserDetails(this.store, fromRoot.getUserDetails).pipe(
      map((userDetails) => userDetails?.userInfo?.roles)
    );

    this.deploymentEnv = this.environmentService.getDeploymentEnv();

    this.waServiceConfig$ = of(LaunchDarklyDefaultsConstants.getWaServiceConfig(this.deploymentEnv)).pipe(shareReplay(1)); // cache for all subscribers
  }

  private get currentCaseDetails(): CaseView {
    return this.caseDetailsSubject.value!;
  }

  private enablePrependedTabs(features: WAFeatureConfig, userRoles: string[], supportedServices: string[]): boolean {
    const caseJurisdiction =
      this.currentCaseDetails && this.currentCaseDetails.case_type && this.currentCaseDetails.case_type.jurisdiction
        ? this.currentCaseDetails.case_type.jurisdiction.id
        : null;
    const caseType = this.currentCaseDetails && this.currentCaseDetails.case_type ? this.currentCaseDetails.case_type.id : null;
    let requiredFeature = false;
    features.configurations.forEach((serviceConfig) => {
      if (serviceConfig.serviceName === caseJurisdiction && serviceConfig.caseTypes.includes(caseType)) {
        // EUI-724 - Needed as separator between WA and non-WA services/case types
        requiredFeature = parseFloat(serviceConfig.releaseVersion) >= 2;
      }
    });
    return (
      requiredFeature &&
      !!(AppUtils.getUserRoleNames(userRoles)?.length > 0) &&
      !!AppUtils.showWATabs(supportedServices, caseJurisdiction, userRoles)
    );
  }

  public ngOnInit(): void {
    this.caseDetailsSubject.next(this.route.snapshot.data.case as CaseView);
    this.checkSuppliedTabsByCCD();
    this.retryCount = 0;
    this.allocateRoleService.manageLabellingRoleAssignment(this.currentCaseDetails.case_id).subscribe();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntil(this.destroy$)
      )
      .subscribe((event: NavigationEnd) => {
        if (
          !event.url.includes(
            `/cases/case-details/${this.currentCaseDetails.case_type.jurisdiction.id}/${this.currentCaseDetails.case_type.id}/${this.currentCaseDetails.case_id}`
          )
        ) {
          // Keep the requested tab and query parameters when reloading another case.
          this.window.location.href = event.url;
        }
      });
    this.userRoles$.pipe(takeUntil(this.destroy$)).subscribe((userRoles) => {
      const noOfUserRoles = userRoles?.length ?? 0;
      if (noOfUserRoles === 0 && this.retryCount < 3) {
        this.retryCount++;
        this.loggerService.log(
          'case-viewer-container - userRoles length is null or undefined or 0 so calling LoadUserDetails. Retry count: ',
          this.retryCount
        );
        this.store.dispatch(new fromRoot.LoadUserDetails(true));
      } else {
        this.setPrependedCaseViewTabs();
        this.setAppendedCaseViewTabs();
      }
    });
  }

  private setPrependedCaseViewTabs(): void {
    combineLatest([this.waServiceConfig$, this.userRoles$, this.waService.getWASupportedJurisdictions()])
      .pipe(
        map(([feature, userRoles, supportedServices]: [WAFeatureConfig, string[], string[]]) => {
          const prependedTabsRequired = this.enablePrependedTabs(feature, userRoles, supportedServices);
          const tabs = prependedTabsRequired
            ? this.prependedTabs.filter((tab) => !this.isTabSuppliedByCCD(tab.id as SpecialTabId))
            : [];

          return { prependedTabsRequired, tabs };
        }),
        catchError((error) => {
          this.loggerService.log('case-viewer-container - Error in setPrependedCaseViewTabs', error);
          return of({ prependedTabsRequired: false, tabs: [] });
        }),
        takeUntil(this.destroy$)
      )
      .subscribe(({ prependedTabsRequired, tabs }) => {
        if (!prependedTabsRequired) {
          this.removeTabsFromTabList(['tasks', 'roles-and-access']);
        }
        this.prependedTabs$ = of(tabs);
      });
  }

  private setAppendedCaseViewTabs(): void {
    combineLatest([this.hearingJurisdictionConfigService.getHearingJurisdictionsConfig(), this.userRoles$])
      .pipe(
        map(([featureVariations, userRoles]) => {
          const jurisdictionId = this.currentCaseDetails.case_type.jurisdiction.id;
          const caseTypeId = this.currentCaseDetails.case_type.id;
          const hasMatchedPermissions = featureVariations.some((featureVariation) =>
            Utils.hasMatchedJurisdictionAndCaseType(featureVariation, jurisdictionId, caseTypeId)
          );
          const hasHearingRole =
            userRoles.includes(UserRole.HearingViewer) ||
            userRoles.includes(UserRole.ListedHearingViewer) ||
            userRoles.includes(UserRole.HearingManager);
          const hearingTabRequired = hasMatchedPermissions && hasHearingRole;

          return {
            tabRequired: hearingTabRequired,
            tabs: hearingTabRequired && !this.isTabSuppliedByCCD('hearings') ? this.appendedTabs : [],
          };
        })
      )
      .subscribe(({ tabRequired, tabs }) => {
        if (!tabRequired) {
          this.removeTabsFromTabList(['hearings']);
          if (this.hearingTabSuppliedByCCD) {
            this.loggerService.log(
              'case-viewer-container - Hearing tab is supplied by CCD and not required by WA feature toggle, so removed from tab list'
            );
          }
        }

        this.appendedTabs$ = of(tabs);
      });
  }

  public ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.caseDetailsSubject.complete();
  }

  private checkSuppliedTabsByCCD(): void {
    this.hearingTabSuppliedByCCD = this.isTabSuppliedByCCD('hearings');
  }

  private isTabSuppliedByCCD(tabId: SpecialTabId): boolean {
    return this.currentCaseDetails.tabs.some((tab) => this.getSpecialTabId(tab) === tabId);
  }

  private getSpecialTabId(tab: CaseTab): SpecialTabId | null {
    const launcherFieldIds = new Set((tab.fields || []).map((field) => field.id?.toLowerCase()));

    if (launcherFieldIds.has('tasklauncher')) {
      return 'tasks';
    }
    if (launcherFieldIds.has('roleslauncher')) {
      return 'roles-and-access';
    }
    if (launcherFieldIds.has('hearingslauncher')) {
      return 'hearings';
    }

    return null;
  }

  private removeTabsFromTabList(tabIds: SpecialTabId[]): void {
    this.caseDetailsSubject.next({
      ...this.currentCaseDetails,
      tabs: this.currentCaseDetails.tabs.filter((tab) => {
        const specialTabId = this.getSpecialTabId(tab);
        return !specialTabId || !tabIds.includes(specialTabId);
      }),
    });
  }
}
