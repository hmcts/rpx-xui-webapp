import { Injectable } from '@angular/core';
import { CurrentUserService } from '@hmcts/ccd-case-ui-toolkit';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { combineLatest, EMPTY, Observable } from 'rxjs';
import { catchError, filter, map, switchMap, take, tap } from 'rxjs/operators';
import { WAVerificationService } from '../../../work-allocation/services';
import { handleFatalErrors, WILDCARD_SERVICE_DOWN } from '../../../work-allocation/utils';
import { AppConstants } from '../../app.constants';
import { UserDetails } from '../../models';
import { HeaderConfigService } from '../../services/header-config/header-config.service';
import * as fromAppStore from '../../store';
import { filterNavigationItemsByAccess } from '../utils/navigation-access.utils';

interface NavigationAccessGuardData {
  accessDeniedRedirectUrl: string;
  requiredNavigationHref: string;
  refreshWASupportedJurisdictions?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class NavigationAccessGuard {
  constructor(
    private readonly router: Router,
    private readonly store: Store<fromAppStore.State>,
    private readonly headerConfigService: HeaderConfigService,
    private readonly waVerificationService: WAVerificationService
  ) {}

  public canActivate(route: ActivatedRouteSnapshot): Observable<boolean> {
    const { accessDeniedRedirectUrl, requiredNavigationHref, refreshWASupportedJurisdictions } =
      route.data as NavigationAccessGuardData;

    return CurrentUserService.selectUserDetails(this.store, fromAppStore.getUserDetails).pipe(
      filter((userDetails: UserDetails) => !!userDetails?.userInfo),
      switchMap((userDetails) => {
        const userRoles = userDetails.userInfo.roles ?? [];
        const waVerification$ = this.waVerificationService.getWAVerification(refreshWASupportedJurisdictions).pipe(
          catchError((error) => {
            // An unavailable response says nothing about the user's eligibility.
            handleFatalErrors(error?.status, this.router, WILDCARD_SERVICE_DOWN);
            return EMPTY;
          })
        );
        return combineLatest([this.headerConfigService.constructHeaderConfig(userRoles), waVerification$]).pipe(
          map(([headerItems, waVerification]) =>
            filterNavigationItemsByAccess(headerItems, userRoles, AppConstants.MENU_FLAGS, {
              userDetails,
              waVerification,
            })
          ),
          map((headerItems) => headerItems.some((item) => item.href === requiredNavigationHref))
        );
      }),
      tap((allowed) => {
        if (!allowed) {
          this.router.navigateByUrl(accessDeniedRedirectUrl);
        }
      }),
      take(1)
    );
  }
}
