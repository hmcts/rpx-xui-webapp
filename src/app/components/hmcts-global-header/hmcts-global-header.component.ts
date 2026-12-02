import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { CurrentUserService } from '@hmcts/ccd-case-ui-toolkit';
import { Store } from '@ngrx/store';
import { BehaviorSubject, combineLatest, Observable, of } from 'rxjs';
import { map, skipWhile, switchMap } from 'rxjs/operators';
import { UserDetails } from '../../../app/models/user-details.model';
import * as fromAppStore from '../../../app/store';
import * as fromNocStore from '../../../noc/store';
import { SearchStatePersistenceKey } from '../../../search/enums';
import { SearchService } from '../../../search/services/search.service';
import { NavigationItem, UserNavModel } from '../../models';
import { LoggerService } from '../../services/logger/logger.service';
import { AppConstants } from '../../../app/app.constants';
import { filterNavigationItemsByFlags, filterNavigationItemsByRoles } from '../../shared/utils/navigation-access.utils';
import { WAVerificationService } from '../../../work-allocation/services';
import { DecentralisedRedirectService } from '../../../decentralisation/decentralised-redirect.service';

@Component({
  standalone: false,
  selector: 'exui-hmcts-global-header',
  templateUrl: './hmcts-global-header.component.html',
  styleUrls: ['./hmcts-global-header.component.scss'],
})
export class HmctsGlobalHeaderComponent implements OnInit, OnChanges {
  @Input() public set showNavItems(value: boolean) {
    this.showItems = value;
  }

  @Input() public items: NavigationItem[];
  @Input() public headerTitle: { name: string; url: string };
  @Input() public navigation: UserNavModel;
  @Input() public logo: string;
  @Input() public backgroundColor: string;
  @Input() public currentUrl: string;
  @Input() public decorate16DigitCaseReferenceSearchBoxInHeader: boolean;
  @Output() public navigate = new EventEmitter<string>();

  public showItems = false;
  public userValue = true;
  public tab;
  public userDetails$: Observable<UserDetails>;
  public isUserCaseManager$: Observable<boolean>;
  public isGlobalSearchEnabled: boolean;
  /** Where the service name in the header links to. */
  public get serviceUrl(): string {
    return this.logo === 'judicial' || this.logo === 'myhmcts' ? this.headerTitle?.url || '/' : '/';
  }

  public get leftItems(): Observable<NavigationItem[]> {
    return this.menuItems.left.asObservable();
  }

  public get rightItems(): Observable<NavigationItem[]> {
    return this.menuItems.right.asObservable();
  }

  private readonly menuItems = {
    left: new BehaviorSubject<NavigationItem[]>([]),
    right: new BehaviorSubject<NavigationItem[]>([]),
  };

  constructor(
    private readonly appStore: Store<fromAppStore.State>,
    private readonly nocStore: Store<fromNocStore.State>,
    private readonly userService: CurrentUserService,
    private readonly searchService: SearchService,
    private readonly waVerificationService: WAVerificationService,
    private readonly loggerService: LoggerService,
    private readonly decentralisedRedirectService: DecentralisedRedirectService
  ) {}

  public ngOnInit(): void {
    this.userDetails$ = CurrentUserService.selectUserDetails(this.appStore, fromAppStore.getUserDetails);
    this.isUserCaseManager$ = this.userDetails$.pipe(
      skipWhile((details) => !details || !('userInfo' in details)),
      map((details) => details?.userInfo?.roles),
      map((roles) => {
        const givenRoles = [
          'pui-case-manager',
          'caseworker-ia-legalrep-solicitor',
          'caseworker-ia-homeofficeapc',
          'caseworker-ia-respondentofficer',
          'caseworker-ia-homeofficelart',
          'caseworker-ia-homeofficepou',
        ];
        return givenRoles.filter((x) => roles.includes(x)).length > 0;
      })
    );
    this.isGlobalSearchEnabled = AppConstants.MENU_FLAGS['feature-global-search'];
    this.splitAndFilterNavItems(this.items);
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes.items?.currentValue !== changes.items?.previousValue) {
      this.splitAndFilterNavItems(this.items);
    }
  }

  public onEmitEvent(index: number): void {
    this.navigate.emit(this.navigation.items[index].emit);
  }

  public onEmitSubMenu(menuItem: any): void {
    // New menu item page load, do not decorate 16-digit case reference search box with error class
    this.appStore.dispatch(new fromAppStore.Decorate16DigitCaseReferenceSearchBoxInHeader(false));

    // Clear the search parameters from session
    this.searchService.storeState(SearchStatePersistenceKey.SEARCH_PARAMS, null);

    if (menuItem.href === '/noc') {
      this.nocStore.dispatch(new fromNocStore.Reset());
    }
  }

  private splitAndFilterNavItems(items: NavigationItem[]): void {
    items = items || [];
    of(items)
      .pipe(
        switchMap((unfilteredItems) => this.filterNavItemsOnRole(unfilteredItems)),
        switchMap((roleFilteredItems) => this.filterNavItemsOnFlag(roleFilteredItems)),
        map((filteredItems) => this.augmentDecentralisedUrls(filteredItems)),
        map((augmentedItems) => this.splitNavItems(augmentedItems))
      )
      .subscribe((sortedItems) => {
        this.menuItems.left.next(sortedItems.left);
        this.menuItems.right.next(sortedItems.right);
      });
  }

  private augmentDecentralisedUrls(items: NavigationItem[]): NavigationItem[] {
    const userInfo = this.userService.getUserInfo();
    return items?.map((item) => {
      if (item.decentralisedServiceId) {
        item.href = this.decentralisedRedirectService.getUrl(item.decentralisedServiceId, item.href, userInfo);
      }
      return item;
    });
  }

  private splitNavItems(items: NavigationItem[]): { right: NavigationItem[]; left: NavigationItem[] } {
    items = items || [];
    return {
      right: items.filter((item) => item.align && item.align === 'right'),
      left: items.filter((item) => !item.align || item.align !== 'right'),
    };
  }

  private filterNavItemsOnRole(items: NavigationItem[]): Observable<NavigationItem[]> {
    items = items || [];
    const userDetails$ = CurrentUserService.selectUserDetails(this.appStore, fromAppStore.getUserDetails);
    const waVerification$ = this.waVerificationService.getWAVerification();

    return combineLatest([userDetails$, waVerification$]).pipe(
      skipWhile(([userDetails]) => !userDetails || !('userInfo' in userDetails)),
      map(([userDetails, waVerification]) =>
        filterNavigationItemsByRoles(items, userDetails?.userInfo?.roles, {
          userDetails,
          waVerification,
          onRoleMatched: (role, item) =>
            this.loggerService.log(`HmctsGlobalHeaderComponent: matched navigation role ${role} for item ${item.text}`),
        })
      )
    );
  }

  private filterNavItemsOnFlag(items: NavigationItem[]): Observable<NavigationItem[]> {
    return of(filterNavigationItemsByFlags(items, AppConstants.MENU_FLAGS));
  }
}
