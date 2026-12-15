import { CurrentUserService } from '../../app/services/user/current-user.service';
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '@ngrx/store';
import { Observable } from 'rxjs';
import { filter, map, take, tap } from 'rxjs/operators';
import { UserDetails } from '../../app/models';
import * as fromActions from '../../app/store';
import { RoleCategory } from '@hmcts/rpx-xui-common-lib';

@Injectable()
export class BookingGuard {
  public static readonly defaultUrl: string = '/cases';

  constructor(
    private readonly router: Router,
    private readonly store: Store<fromActions.State>
  ) {}

  public canActivate(): Observable<boolean> {
    const userDetails$ = CurrentUserService.selectUserDetails(this.store, fromActions.getUserDetails);

    return userDetails$.pipe(
      // ignore falsy/partial emissions
      filter((u: any): u is UserDetails => !!u && !!u.userInfo),
      map((user) => {
        const roleCategories = user.userInfo.roleCategories;
        const roles = user.userInfo.roles ?? [];

        const isJudicial = roleCategories?.includes(RoleCategory.JUDICIAL) || roles.includes('caseworker-judge');

        const hasBookable = (user.roleAssignmentInfo ?? []).some((ra: any) => {
          const b = ra?.bookable;
          return b === true || (typeof b === 'string' && b.toLowerCase() === 'true');
        });

        return isJudicial && hasBookable;
      }),
      tap((allowed) => {
        if (!allowed) {
          this.router.navigate([BookingGuard.defaultUrl]);
        }
      }),
      take(1)
    );
  }
}
