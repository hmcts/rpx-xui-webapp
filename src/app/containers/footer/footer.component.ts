import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { CurrentUserService } from '@hmcts/ccd-case-ui-toolkit';
import { select, Store } from '@ngrx/store';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { AppConstants, getTermsAndConditionsHref } from '../../app.constants';
import { DeploymentEnvironmentEnum } from '../../enums/deployment-environment-enum';
import { UserDetails } from '../../models/user-details.model';
import { EnvironmentService } from '../../shared/services/environment.service';
import * as fromRoot from '../../store';
import { Helper, Navigation, NavigationItems } from './footer.model';

@Component({
  standalone: false,
  selector: 'exui-app-footer',
  templateUrl: './footer.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./footer.component.scss'],
})
export class FooterComponent implements OnInit {
  public helpData: Helper = AppConstants.FOOTER_DATA;
  public navigationData: Navigation = AppConstants.FOOTER_DATA_NAVIGATION;
  public userEmail$: Observable<string>;

  constructor(
    private readonly store: Store<fromRoot.State>,
    private readonly environmentService: EnvironmentService
  ) {}

  public ngOnInit() {
    if (this.environmentService.getDeploymentEnv() !== DeploymentEnvironmentEnum.PROD) {
      this.userEmail$ = CurrentUserService.selectUserDetails(this.store, fromRoot.getUserDetails).pipe(
        map((userDetails: UserDetails) => userDetails?.userInfo?.email)
      );
    }

    const tAndCNavItem = this.getNavigationItemForTandC(this.navigationData.items);
    if (tAndCNavItem) {
      this.store.pipe(select(fromRoot.getIsTermsAndConditionsFeatureEnabled)).subscribe((isEnabled) => {
        tAndCNavItem.href = getTermsAndConditionsHref(isEnabled);
      });
    }
  }

  public getNavigationItemForTandC(navigationItems: NavigationItems[]): NavigationItems {
    let navItem: NavigationItems = null;
    navigationItems.forEach((currentNavItem) => {
      if (currentNavItem.text === 'Terms and conditions') {
        navItem = currentNavItem;
      }
    });
    return navItem;
  }
}
