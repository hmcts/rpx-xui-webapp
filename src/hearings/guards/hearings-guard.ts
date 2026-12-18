import { CurrentUserService, safeJsonParse } from '@hmcts/ccd-case-ui-toolkit';
import { Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { combineLatest, Observable, of } from 'rxjs';
import { filter, map, switchMap, take } from 'rxjs/operators';
import * as fromAppStore from '../../app/store';
import { Utils } from '../../cases/utils/utils';
import * as fromHearingStore from '../store';
import { UserRole } from '../../app/models';
import { HearingJurisdictionConfigService } from 'src/app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { PRIMARY_OUTLET, Router } from '@angular/router';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';
import { HearingValuesCaseContext } from '../models/hearingValuesStateData';

@Injectable()
export class HearingsGuard {
  public static DEFAULT_URL: string = 'cases';
  public userRoles$: Observable<string[]>;

  constructor(
    protected readonly appStore: Store<fromAppStore.State>,
    protected readonly hearingJurisdictionConfigService: HearingJurisdictionConfigService,
    protected readonly hearingStore: Store<fromAppStore.State>,
    protected readonly router: Router,
    protected readonly sessionStorageService: SessionStorageService
  ) {
    this.userRoles$ = CurrentUserService.selectUserDetails(this.appStore, fromAppStore.getUserDetails).pipe(
      map((userDetails) => userDetails.userInfo.roles)
    );
  }

  public canActivateChild(): Observable<boolean> {
    // Submission clears hearing values before navigating to confirmation.
    return this.hasMatchedPermissions(false);
  }

  public hasMatchedPermissions(requireHearingValues: boolean = true): Observable<boolean> {
    return this.hearingStore.select(fromHearingStore.caseInfoSelector).pipe(
      take(1),
      switchMap((caseInfo) => {
        const origin = this.getJourneyCase(caseInfo);
        if (
          !origin ||
          origin.caseReference !== caseInfo?.caseReference ||
          origin.jurisdictionId !== caseInfo?.jurisdictionId ||
          origin.caseType !== caseInfo?.caseType
        ) {
          const navigation = this.router.getCurrentNavigation();
          if (origin && this.router.navigated && navigation?.trigger === 'popstate' && this.getLinkedJourney().length) {
            return this.restoreLinkedJourney(origin, requireHearingValues);
          }
          this.returnToHearings(origin);
          return of(false);
        }
        const hearingValues$ = requireHearingValues
          ? this.hearingStore.select(fromHearingStore.serviceHearingValueSelector)
          : of(true);
        return hearingValues$.pipe(
          switchMap((hearingValueModel) => {
            if (hearingValueModel) {
              return this.hearingJurisdictionConfigService.getHearingJurisdictionsConfig().pipe(
                map((jurisdictionsConfig) => {
                  const hasMatchedJurisdiction = jurisdictionsConfig.some((featureVariation) =>
                    Utils.hasMatchedJurisdictionAndCaseType(featureVariation, caseInfo.jurisdictionId, caseInfo.caseType)
                  );
                  if (hasMatchedJurisdiction) {
                    const navigation = this.router.getCurrentNavigation();
                    if (navigation) {
                      // Angular saves extras.state with this history entry after the
                      // guards succeed. Preserve other state, including actuals caseId.
                      navigation.extras.state = {
                        ...navigation.extras.state,
                        hearingCaseInfo: {
                          caseReference: origin.caseReference,
                          jurisdictionId: origin.jurisdictionId,
                          caseType: origin.caseType,
                        },
                      };
                    }
                  } else {
                    void this.router.navigate([HearingsGuard.DEFAULT_URL]);
                  }
                  return hasMatchedJurisdiction;
                })
              );
            }
            this.returnToHearings(origin);
            return of(false);
          }),
          map((result) => !!result)
        );
      })
    );
  }

  private getJourneyCase(caseInfo: HearingValuesCaseContext): HearingValuesCaseContext | null {
    const navigation = this.router.getCurrentNavigation();
    const routeCaseId = this.getLinkedJourney()[2]?.path;
    const state = navigation?.extras.state ?? (!this.router.navigated ? window.history.state : null);
    const historyCase = state?.hearingCaseInfo;
    // A route case ID is authoritative. Never reuse another case's history or session context.
    for (const candidate of [historyCase, caseInfo]) {
      if (this.isCaseContext(candidate) && (!routeCaseId || candidate.caseReference === routeCaseId)) {
        return candidate;
      }
    }
    if (routeCaseId) {
      const stored = safeJsonParse<{ caseId?: string; jurisdiction?: string; caseType?: string }>(
        this.sessionStorageService.getItem('caseInfo'),
        null
      );
      const candidate = { caseReference: stored?.caseId, jurisdictionId: stored?.jurisdiction, caseType: stored?.caseType };
      if (candidate.caseReference === routeCaseId && this.isCaseContext(candidate)) {
        return candidate;
      }
    }
    // Without a route ID or history origin, the latest session case is ambiguous.
    return null;
  }

  private getLinkedJourney() {
    const navigation = this.router.getCurrentNavigation();
    const segments = (navigation?.finalUrl ?? navigation?.initialUrl)?.root.children[PRIMARY_OUTLET]?.segments ?? [];
    return segments[0]?.path === 'hearings' && ['link', 'manage-links'].includes(segments[1]?.path) ? segments : [];
  }

  private restoreLinkedJourney(origin: HearingValuesCaseContext, requireHearingValues: boolean): Observable<boolean> {
    const segments = this.getLinkedJourney();
    return combineLatest([this.userRoles$, this.hearingJurisdictionConfigService.getHearingJurisdictionsConfig()]).pipe(
      take(1),
      switchMap(([roles, configurations]) => {
        const allowed =
          roles.includes(UserRole.HearingManager) &&
          configurations?.some((configuration) =>
            Utils.hasMatchedJurisdictionAndCaseType(configuration, origin.jurisdictionId, origin.caseType)
          );
        if (!allowed) {
          void this.router.navigate([HearingsGuard.DEFAULT_URL]);
          return of(false);
        }
        // Back keeps the linking page. Load its case afresh instead of rendering
        // another case's values, linked cases or hearing group.
        this.hearingStore.dispatch(new fromHearingStore.ResetHearingValues());
        this.hearingStore.dispatch(new fromHearingStore.ResetHearingLinks());
        this.hearingStore.dispatch(new fromHearingStore.StoreJurisdictionAndCaseRef(origin));
        this.hearingStore.dispatch(new fromHearingStore.ResetHearingList());
        this.hearingStore.dispatch(new fromHearingStore.LoadAllHearings(origin.caseReference));
        this.hearingStore.dispatch(new fromHearingStore.LoadHearingValues(origin));
        if (segments[1].path === 'manage-links') {
          this.hearingStore.dispatch(
            new fromHearingStore.LoadLinkedHearingGroup({
              groupId: segments[3].path,
              hearingId: segments[4].path,
              caseId: origin.caseReference,
            })
          );
        }
        return this.hearingStore.select(fromHearingStore.getHearingValues).pipe(
          filter((values) => !!values.serviceHearingValuesModel || !!values.lastError),
          take(1),
          switchMap((values) => {
            if (values.lastError) {
              this.returnToHearings(origin);
              return of(false);
            }
            return this.hasMatchedPermissions(requireHearingValues);
          })
        );
      })
    );
  }

  private returnToHearings(origin: HearingValuesCaseContext | null): void {
    if (origin) {
      void this.router.navigate(['/cases/case-details', origin.jurisdictionId, origin.caseType, origin.caseReference], {
        fragment: 'Hearings',
      });
    } else {
      void this.router.navigate([HearingsGuard.DEFAULT_URL]);
    }
  }

  private isCaseContext(context: HearingValuesCaseContext): boolean {
    return (
      typeof context?.caseReference === 'string' &&
      /^\d{16}$/.test(context.caseReference) &&
      typeof context.jurisdictionId === 'string' &&
      !!context.jurisdictionId.trim() &&
      typeof context.caseType === 'string' &&
      !!context.caseType.trim()
    );
  }
}
