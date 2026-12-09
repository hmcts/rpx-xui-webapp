import { safeJsonParse } from '@hmcts/ccd-case-ui-toolkit';
import { Injectable } from '@angular/core';
import { select, Store } from '@ngrx/store';
import { Observable, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import * as fromAppStore from '../../app/store';
import { Utils } from '../../cases/utils/utils';
import * as fromHearingReducers from '../store/reducers';
import { HearingJurisdictionConfigService } from 'src/app/services/hearing-jurisdiction-config/hearing-jurisdiction-config.service';
import { Router } from '@angular/router';
import { SessionStorageService } from '../../app/services/session-storage/session-storage.service';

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
    this.userRoles$ = this.appStore
      .pipe(select(fromAppStore.getUserDetails))
      .pipe(map((userDetails) => userDetails.userInfo.roles));
  }

  public hasMatchedPermissions(): Observable<boolean> {
    return this.hearingStore.select(fromHearingReducers.caseInfoSelector).pipe(
      switchMap((caseInfo) => {
        if (!caseInfo?.jurisdictionId || !caseInfo?.caseType) {
          // CaseResolver retains the case reference across refreshes. Use it only
          // for navigation so the case-details route checks access again.
          const storedCaseInfo = safeJsonParse<{ caseId?: string; jurisdiction?: string; caseType?: string }>(
            this.sessionStorageService.getItem('caseInfo'),
            null
          );
          const caseReference = storedCaseInfo?.caseId;
          void this.router.navigate(
            typeof caseReference === 'string' &&
              /^\d{16}$/.test(caseReference) &&
              typeof storedCaseInfo.jurisdiction === 'string' &&
              !!storedCaseInfo.jurisdiction.trim() &&
              typeof storedCaseInfo.caseType === 'string' &&
              !!storedCaseInfo.caseType.trim()
              ? ['/cases/case-details', storedCaseInfo.jurisdiction, storedCaseInfo.caseType, caseReference, 'hearings']
              : [HearingsGuard.DEFAULT_URL]
          );
          return of(false);
        }
        return this.hearingStore.select(fromHearingReducers.serviceHearingValueSelector).pipe(
          switchMap((hearingValueModel) => {
            if (hearingValueModel) {
              return this.hearingJurisdictionConfigService.getHearingJurisdictionsConfig().pipe(
                map((jurisdictionsConfig) => {
                  const hasMatchedJurisdiction = jurisdictionsConfig.some((featureVariation) =>
                    Utils.hasMatchedJurisdictionAndCaseType(featureVariation, caseInfo.jurisdictionId, caseInfo.caseType)
                  );
                  if (!hasMatchedJurisdiction) {
                    void this.router.navigate([HearingsGuard.DEFAULT_URL]);
                  }
                  return hasMatchedJurisdiction;
                })
              );
            }
            void this.router.navigate([
              `/cases/case-details/${caseInfo.jurisdictionId}/${caseInfo.caseType}/${caseInfo.caseReference}/hearings`,
            ]);
            return of(false);
          }),
          map((result) => !!result)
        );
      })
    );
  }
}
