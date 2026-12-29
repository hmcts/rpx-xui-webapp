import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FocusService } from '@hmcts/ccd-case-ui-toolkit/core';
import { Store } from '@ngrx/store';
import { Observable } from 'rxjs';
import { AppTitleModel } from '../../models/app-title.model';
import { UserNavModel } from '../../models/user-nav.model';
import * as fromRoot from '../../store';
import { NavItemsModel } from './../../models/nav-item.model';

@Component({
  standalone: false,
  selector: 'exui-header',
  templateUrl: './header.component.html',
})
export class HeaderComponent {
  @Input() public navItems: NavItemsModel[];
  @Input() public title: AppTitleModel;
  @Input() public userNav: UserNavModel;
  @Input() public backgroundColor: string;
  @Input() public logo: string;
  @Input() public logoIsUsed: boolean = false;
  @Input() public showNavItems: Observable<boolean>;
  @Input() public currentUrl: string;
  @Input() public decorate16DigitCaseReferenceSearchBoxInHeader: boolean;
  @Output() public navigate = new EventEmitter<string>();

  private static contentHash: string = '#content';

  constructor(
    public store: Store<fromRoot.State>,
    public readonly focusService: FocusService
  ) {}

  public onNavigate(event) {
    this.emitNavigate(event, this.navigate);
  }

  /**
   * Emits Sign Out event to the parent.
   */
  public emitNavigate(event: any, emitter: EventEmitter<string>) {
    emitter.emit(event);
  }

  public getSkipToMainContentUrl(): string {
    const url = this.currentUrl || (typeof window !== 'undefined' ? window.location.pathname : '');
    return url.split('#')[0] + HeaderComponent.contentHash;
  }

  /**
   * Moves focus into the main content when the skip link is activated, as GOV.UK Frontend's skip link does.
   * <main id="content"> is not focusable by default, so without this, focus stays on the link and, on pages with
   * nothing focusable in main (error and static pages), the next Tab lands in the footer.
   */
  public focusMainContent(): void {
    const target = typeof document !== 'undefined' ? document.getElementById(HeaderComponent.contentHash.slice(1)) : null;
    if (!target) {
      return;
    }
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
      target.classList.add('govuk-skip-link-focused-element');
      target.addEventListener(
        'blur',
        () => {
          target.removeAttribute('tabindex');
          target.classList.remove('govuk-skip-link-focused-element');
        },
        { once: true }
      );
    }
    target.focus();
  }

  /**
   * @param url to test
   * @return true if the given url will navigate to the main content
   */
  public static isSkipToMainContent(url: string): boolean {
    return url?.endsWith(HeaderComponent.contentHash);
  }
}
