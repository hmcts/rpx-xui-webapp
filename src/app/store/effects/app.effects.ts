import { Injectable } from '@angular/core';
import { CurrentUserService } from '../../services/user/current-user.service';
import { RoleService } from '@hmcts/rpx-xui-common-lib';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { of } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { AuthService } from '../../../app/services/auth/auth.service';
import { SessionStorageService } from '../../../app/services/session-storage/session-storage.service';
import { TermsConditionsService } from '../../../app/services/terms-and-conditions/terms-and-conditions.service';
import { AppConfigService } from '../../services/config/configuration.services';
import { UserService } from '../../services/user/user.service';
import * as fromActions from '../actions';

@Injectable()
export class AppEffects {
  private static readonly MAX_SESSION_ROLE_ASSIGNMENTS = 1000;

  constructor(
    private readonly actions$: Actions,
    private readonly configurationServices: AppConfigService,
    private readonly authService: AuthService,
    private readonly termsService: TermsConditionsService,
    private readonly userService: UserService,
    private readonly sessionStorageService: SessionStorageService,
    private readonly roleService: RoleService
  ) {}

  public config = createEffect(() =>
    this.actions$.pipe(
      ofType(fromActions.APP_LOAD_CONFIG),
      switchMap(() => {
        return this.configurationServices.load().pipe(
          map((config) => new fromActions.LoadConfigSuccess(config)),
          catchError((error) => of(new fromActions.LoadConfigFail(error)))
        );
      })
    )
  );

  public featureToggleConfig = createEffect(() =>
    this.actions$.pipe(
      ofType(fromActions.LOAD_FEATURE_TOGGLE_CONFIG),
      switchMap(() => {
        // TODO: this should be replaced by the feature toggle service once its ready.
        // EXUI-3967 - should be done as part of separate ticket
        return this.termsService.isTermsConditionsFeatureEnabled().pipe(
          map((isTandCFeatureToggleEnabled) => new fromActions.LoadFeatureToggleConfigSuccess(isTandCFeatureToggleEnabled)),
          catchError((error) => of(new fromActions.LoadFeatureToggleConfigFail(error)))
        );
      })
    )
  );

  public setConfig = createEffect(
    () =>
      this.actions$.pipe(
        ofType(fromActions.APP_LOAD_CONFIG_SUCCESS),
        map(() => {
          this.configurationServices.setConfiguration();
        })
      ),
    { dispatch: false }
  );

  public logout = createEffect(
    () =>
      this.actions$.pipe(
        ofType(fromActions.LOGOUT),
        map(() => {
          console.log('call Signout auth service.');
          this.authService.signOut();
        })
      ),
    { dispatch: false }
  );

  public logoutAndRedirect = createEffect(
    () =>
      this.actions$.pipe(
        ofType(fromActions.IDLE_USER_LOGOUT),
        map(() => {
          this.authService.logOutAndRedirect();
        })
      ),
    { dispatch: false }
  );

  public loadTermsConditions$ = createEffect(() =>
    this.actions$.pipe(
      ofType(fromActions.LOAD_TERMS_CONDITIONS),
      switchMap(() => {
        return this.termsService.getTermsConditions().pipe(
          map((doc) => new fromActions.LoadTermsConditionsSuccess(doc)),
          catchError(() => of(new fromActions.Go({ path: ['/service-down'] })))
        );
      })
    )
  );

  public loadUserDetails$ = createEffect(() =>
    this.actions$.pipe(
      ofType(fromActions.LOAD_USER_DETAILS),
      switchMap((action?: { payload: boolean; type: string }) => {
        return this.userService.getUserDetails(action.payload).pipe(
          tap((userDetails) =>
            CurrentUserService.setUserDetails(this.sessionStorageService, {
              ...userDetails,
              // Keep the complete assignments in memory; Web Storage has a small quota.
              roleAssignmentInfo: userDetails.roleAssignmentInfo?.slice(0, AppEffects.MAX_SESSION_ROLE_ASSIGNMENTS),
            })
          ),
          tap((userDetails) => (this.roleService.roles = userDetails?.userInfo?.roles)),
          map((userDetails) => new fromActions.LoadUserDetailsSuccess(userDetails.roleAssignmentInfo)),
          catchError((err) => of(new fromActions.LoadUserDetailsFail(err)))
        );
      })
    )
  );
}
