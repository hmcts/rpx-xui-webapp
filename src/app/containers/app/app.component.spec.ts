import { Component, EventEmitter, Input, NO_ERRORS_SCHEMA, Output } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, RoutesRecognized } from '@angular/router';
import {
  CookieService,
  FeatureToggleService,
  GoogleTagManagerService,
  TimeoutNotificationsService,
} from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { EMPTY, of, throwError } from 'rxjs';
import { SessionStorageService } from '../../services';
import { AuthService } from '../../services/auth/auth.service';
import { InitialisationSyncService } from '../../services/ccd-config/initialisation-sync-service';
import { LoggerService } from '../../services/logger/logger.service';
import { EnvironmentService } from '../../shared/services/environment.service';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  let environmentService;
  let appComponent: AppComponent;
  let store: any;
  let googleTagManagerService: any;
  let timeoutNotificationService: any;
  let featureToggleService: any;
  let loggerService: any;
  let authService: any;
  let cookieService: any;
  let router: any;
  let title: any;
  let testRoute: RoutesRecognized;
  let sessionStorageService;
  let initialisationSyncService;

  beforeEach(() => {
    store = jasmine.createSpyObj('store', ['pipe', 'dispatch']);
    googleTagManagerService = jasmine.createSpyObj('GoogleTagManagerService', ['init']);
    timeoutNotificationService = jasmine.createSpyObj('TimeoutNotificationsService', [
      'notificationOnChange',
      'initialise',
      'close',
      'reset',
    ]);
    featureToggleService = jasmine.createSpyObj('FeatureToggleService', ['isEnabled', 'getValue', 'initialize']);
    cookieService = jasmine.createSpyObj('CookieService', ['deleteCookieByPartialMatch', 'checkCookie']);
    loggerService = jasmine.createSpyObj('LoggerService', ['enableCookies', 'log']);
    authService = jasmine.createSpyObj('AuthService', ['keepAlive', 'loginRedirect']);
    authService.keepAlive.and.returnValue(of(true));
    environmentService = jasmine.createSpyObj('environmentService', ['config$']);
    sessionStorageService = jasmine.createSpyObj('SessionStorageService', ['setItem']);
    initialisationSyncService = jasmine.createSpyObj('InitialisationSyncService', [
      'waitForInialisation',
      'initialisationComplete',
    ]);
    testRoute = new RoutesRecognized(1, 'test', 'test', {
      url: 'test',
      root: {
        firstChild: {
          data: { title: 'Test' },
          title: 'Test',
          url: [],
          params: {},
          queryParams: {},
          fragment: '',
          outlet: '',
          component: null,
          routeConfig: {},
          root: null,
          parent: null,
          firstChild: null,
          children: [],
          pathFromRoot: [],
          paramMap: null,
          queryParamMap: null,
        },
        data: { title: 'Test' },
        title: 'Test',
        url: [],
        params: {},
        queryParams: {},
        fragment: '',
        outlet: '',
        component: null,
        routeConfig: {},
        root: null,
        parent: null,
        children: [],
        pathFromRoot: [],
        paramMap: null,
        queryParamMap: null,
      },
    });
    router = { events: of(testRoute) };
    title = jasmine.createSpyObj('Title', ['setTitle']);
    appComponent = new AppComponent(
      store,
      googleTagManagerService,
      timeoutNotificationService,
      router,
      title,
      featureToggleService,
      loggerService,
      authService,
      cookieService,
      environmentService,
      sessionStorageService,
      initialisationSyncService
    );
  });

  afterEach(() => {
    appComponent.ngOnDestroy();
  });

  it('Truthy', () => {
    expect(appComponent).toBeTruthy();
  });

  it('Calls title service', () => {
    expect(title.setTitle).toHaveBeenCalled();
  });

  it('signOutHandler', () => {
    appComponent.signOutHandler();
    expect(store.dispatch).toHaveBeenCalledTimes(2);
  });

  it('does not initialise timeoutNotificationsService if already initialised', () => {
    spyOn<any>(appComponent, 'timeoutNotificationServiceInitialised').and.returnValue(true);
    const setupTimeoutNotificationServiceSpy = spyOn<any>(appComponent, 'setupTimeoutNotificationService');
    appComponent.initTimeoutNotificationService(1, 1);
    expect(setupTimeoutNotificationServiceSpy).not.toHaveBeenCalled();
  });

  it('timeoutNotificationEventHandler throw Error for Invalidtype', () => {
    expect(() => appComponent.timeoutNotificationEventHandler({ type: 'something' })).toThrow(
      new Error('Invalid Timeout Notification Event')
    );
  });

  it('timeoutNotificationEventHandler signout', () => {
    const spyModal = spyOn(appComponent, 'updateTimeoutModal');
    appComponent.timeoutNotificationEventHandler({ eventType: 'sign-out' });
    expect(spyModal).toHaveBeenCalledWith('0 seconds', false);
    expect(store.dispatch).toHaveBeenCalledTimes(2);
  });

  it('timeoutNotificationEventHandler updateTimeoutModal', () => {
    const spyModal = spyOn(appComponent, 'updateTimeoutModal');
    appComponent.timeoutNotificationEventHandler({ eventType: 'countdown', readableCountdown: '100 seconds' });
    expect(spyModal).toHaveBeenCalledWith('100 seconds', true);
  });

  it('updateTimeoutModal', () => {
    appComponent.updateTimeoutModal('100 seconds', false);
    expect(appComponent.timeoutModalConfig).toEqual({
      countdown: '100 seconds',
      isVisible: false,
    });
  });

  describe('idle warning dialog focus trap listeners', () => {
    afterEach(() => {
      appComponent.ngOnDestroy();
    });

    it('does not listen on the document while the dialog is closed', () => {
      spyOn(document, 'addEventListener').and.callThrough();
      appComponent.updateTimeoutModal('100 seconds', false);
      expect(document.addEventListener).not.toHaveBeenCalled();
    });

    it('adds the document listeners once when the dialog opens and removes them when it closes', () => {
      spyOn(document, 'addEventListener').and.callThrough();
      spyOn(document, 'removeEventListener').and.callThrough();

      appComponent.updateTimeoutModal('5 minutes', true);
      appComponent.updateTimeoutModal('4 minutes', true);
      expect(document.addEventListener).toHaveBeenCalledWith('keydown', jasmine.any(Function));
      expect(document.addEventListener).toHaveBeenCalledWith('focusin', jasmine.any(Function));
      expect(document.addEventListener).toHaveBeenCalledTimes(2);

      appComponent.updateTimeoutModal(undefined, false);
      expect(document.removeEventListener).toHaveBeenCalledWith('keydown', jasmine.any(Function));
      expect(document.removeEventListener).toHaveBeenCalledWith('focusin', jasmine.any(Function));
      expect(document.removeEventListener).toHaveBeenCalledTimes(2);
    });

    it('removes the document listeners on destroy while the dialog is open', () => {
      spyOn(document, 'removeEventListener').and.callThrough();
      appComponent.updateTimeoutModal('5 minutes', true);

      appComponent.ngOnDestroy();

      expect(document.removeEventListener).toHaveBeenCalledWith('keydown', jasmine.any(Function));
      expect(document.removeEventListener).toHaveBeenCalledWith('focusin', jasmine.any(Function));
    });
  });

  describe('idle warning dialog focus', () => {
    let host: HTMLElement;
    let dialogBox: HTMLElement;
    let staySignedIn: HTMLButtonElement;
    let signOut: HTMLButtonElement;
    let priorFocus: HTMLButtonElement;

    const tab = (shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
      appComponent.onDocumentKeydown(event);
      return event;
    };

    const focusinOn = (target: HTMLElement) => {
      const event = new FocusEvent('focusin');
      Object.defineProperty(event, 'target', { value: target });
      appComponent.onDocumentFocusin(event);
    };

    beforeEach(() => {
      host = document.createElement('div');
      host.innerHTML =
        '<dialog role="dialog" tabindex="0" style="display:block"><button id="stay">Stay signed in</button>' +
        '<button id="out">Sign out</button></dialog>';
      priorFocus = document.createElement('button');
      document.body.append(priorFocus, host);
      dialogBox = host.querySelector('[role="dialog"]');
      staySignedIn = host.querySelector('#stay');
      signOut = host.querySelector('#out');
      (appComponent as any).sessionDialog = { nativeElement: host };
      appComponent.timeoutModalConfig = { countdown: '5 minutes', isVisible: true };
    });

    afterEach(() => {
      host.remove();
      priorFocus.remove();
    });

    it('wraps Tab from the last button to the first', () => {
      signOut.focus();
      const event = tab();
      expect(event.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(staySignedIn);
    });

    it('wraps Shift+Tab from the dialog box to the last button', () => {
      dialogBox.focus();
      const event = tab(true);
      expect(event.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(signOut);
    });

    it('leaves Tab between buttons to the browser', () => {
      staySignedIn.focus();
      expect(tab().defaultPrevented).toBeFalse();
    });

    it('moves Tab from outside the dialog to the first button', () => {
      priorFocus.focus();
      const event = tab();
      expect(event.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(staySignedIn);
    });

    it('moves Shift+Tab from outside the dialog to the last button', () => {
      (document.activeElement as HTMLElement)?.blur();
      const event = tab(true);
      expect(event.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(signOut);
    });

    it('pulls focus back into the dialog when something outside it is focused', () => {
      priorFocus.focus();
      focusinOn(priorFocus);
      expect(document.activeElement).toBe(staySignedIn);
    });

    it('does not trap focus while the dialog is hidden', () => {
      appComponent.timeoutModalConfig = { countdown: '0 seconds', isVisible: false };
      priorFocus.focus();
      expect(tab().defaultPrevented).toBeFalse();
      focusinOn(priorFocus);
      expect(document.activeElement).toBe(priorFocus);
    });

    it('restores focus to the element focused before the dialog opened', () => {
      appComponent.timeoutModalConfig = { countdown: '0 seconds', isVisible: false };
      priorFocus.focus();
      appComponent.updateTimeoutModal('5 minutes', true);
      staySignedIn.focus();
      appComponent.updateTimeoutModal('4 minutes', true);
      appComponent.staySignedInHandler();
      expect(document.activeElement).toBe(priorFocus);
    });
  });

  it('timeoutNotificationEventHandler keepalive', () => {
    const spyModal = spyOn(appComponent, 'updateTimeoutModal');
    appComponent.timeoutNotificationEventHandler({ eventType: 'keep-alive' });
    expect(authService.keepAlive).toHaveBeenCalled();
    expect(spyModal).not.toHaveBeenCalled();
  });

  it('revalidateSessionOnForeground does not redirect when keepalive reports unauthenticated', () => {
    authService.keepAlive.and.returnValue(of(false));

    appComponent.revalidateSessionOnForeground();

    expect(authService.keepAlive).toHaveBeenCalled();
    expect(loggerService.log).toHaveBeenCalledWith('Session invalid after returning to app.');
    expect(authService.loginRedirect).not.toHaveBeenCalled();
  });

  it('revalidateSessionOnForeground does not redirect when keepalive fails', () => {
    authService.keepAlive.and.returnValue(throwError(() => new Error('keepalive failed')));

    appComponent.revalidateSessionOnForeground();

    expect(authService.keepAlive).toHaveBeenCalled();
    expect(loggerService.log).toHaveBeenCalledWith(
      'Failed to revalidate session after returning to app. Leaving user on current page.'
    );
    expect(authService.loginRedirect).not.toHaveBeenCalled();
  });

  it('revalidateSessionOnForeground does not redirect when keepalive succeeds', () => {
    authService.keepAlive.and.returnValue(of(true));

    appComponent.revalidateSessionOnForeground();

    expect(authService.keepAlive).toHaveBeenCalled();
    expect(authService.loginRedirect).not.toHaveBeenCalled();
  });

  it('setupForegroundSessionCheck revalidates on focus', fakeAsync(() => {
    const revalidateSpy = spyOn(appComponent, 'revalidateSessionOnForeground');

    appComponent['setupForegroundSessionCheck']();
    window.dispatchEvent(new Event('focus'));
    tick(201);

    expect(revalidateSpy).toHaveBeenCalledTimes(1);
  }));

  it('setupForegroundSessionCheck revalidates on pageshow', fakeAsync(() => {
    const revalidateSpy = spyOn(appComponent, 'revalidateSessionOnForeground');

    appComponent['setupForegroundSessionCheck']();
    window.dispatchEvent(new Event('pageshow'));
    tick(201);

    expect(revalidateSpy).toHaveBeenCalledTimes(1);
  }));

  it('setupForegroundSessionCheck revalidates on online', fakeAsync(() => {
    const revalidateSpy = spyOn(appComponent, 'revalidateSessionOnForeground');

    appComponent['setupForegroundSessionCheck']();
    window.dispatchEvent(new Event('online'));
    tick(201);

    expect(revalidateSpy).toHaveBeenCalledTimes(1);
  }));

  it('setupForegroundSessionCheck debounces back-to-back resume events', fakeAsync(() => {
    const revalidateSpy = spyOn(appComponent, 'revalidateSessionOnForeground');

    appComponent['setupForegroundSessionCheck']();
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    tick(201);

    expect(revalidateSpy).toHaveBeenCalledTimes(1);
  }));

  it('should call initializeFeature', () => {
    const userInfo = {
      id: '1234',
      forename: 'foreName',
      surname: 'surName',
      email: 'test@email.com',
      active: true,
      roles: ['role1', 'role2'],
      uid: '1234',
    };
    appComponent.initializeFeature(userInfo, 'clientId');
    const featureUser = {
      key: '1234',
      roles: ['role1', 'role2'],
      orgId: '-1',
    };
    expect(featureToggleService.initialize).toHaveBeenCalledWith(featureUser, 'clientId');
  });

  it('should call userDetailsHandler', () => {
    const user = {
      sessionTimeout: {
        idleModalDisplayTime: 60,
        totalIdleTime: 60,
      },
      canShareCases: true,
      userInfo: {
        id: '1234',
        forename: 'foreName',
        surname: 'surName',
        email: 'test@email.com',
        active: true,
        roles: ['role1', 'role2'],
        uid: '1234',
      },
    };
    timeoutNotificationService.notificationOnChange.and.returnValue(of({ eventType: 'keep-alive' }));
    appComponent.userDetailsHandler('clientId', user);

    expect(featureToggleService.initialize).toHaveBeenCalled();
    expect(timeoutNotificationService.initialise).toHaveBeenCalled();
  });

  xit('loadAndListenForUserDetails', () => {
    appComponent.loadAndListenForUserDetails();
    environmentService.config$.and.returnValue(of({ launchDarklyClientId: '4452' }));
    const userDetails = {
      sessionTimeout: {
        idleModalDisplayTime: 23434,
        totalIdleTime: 23,
      },
      canShareCases: false,
      userInfo: {
        id: '1232',
        forename: 'foreName',
        surname: 'surname',
        email: 'email@name.com',
        active: true,
        roles: ['role1', 'rol3'],
        uid: '23435',
      },
    };
    store.pipe.and.returnValue(of(userDetails));
    expect(store.pipe).toHaveBeenCalled();
  });

  describe('cookie actions', () => {
    describe('setCookieBannerVisibility()', () => {
      it('should set isCookieBannerVisible true when there is no cookie and there is a user and cookie banner is feature toggled on', () => {
        featureToggleService.isEnabled.and.returnValue(of(true));
        appComponent.handleCookieBannerFeatureToggle();
        appComponent.setUserAndCheckCookie('dummy');
        expect(appComponent.isCookieBannerVisible).toBeTruthy();
      });

      it('should set isCookieBannerVisible false when there is no cookie and there is no user and cookie banner is feature toggled on', () => {
        featureToggleService.isEnabled.and.returnValue(of(true));
        appComponent.handleCookieBannerFeatureToggle();
        expect(appComponent.isCookieBannerVisible).toBeFalsy();
      });
    });

    describe('setUserAndCheckCookie()', () => {
      it('should call setCookieBannerVisibility', () => {
        const spy = spyOn(appComponent, 'setCookieBannerVisibility');
        appComponent.setUserAndCheckCookie('dummy');
        expect(spy).toHaveBeenCalled();
      });
    });

    describe('handleCookieBannerFeatureToggle()', () => {
      it('should make a call to setCookieBannerVisibility', () => {
        const spy = spyOn(appComponent, 'setCookieBannerVisibility');
        featureToggleService.isEnabled.and.returnValue(of(true));
        appComponent.handleCookieBannerFeatureToggle();
        expect(spy).toHaveBeenCalled();
      });
    });

    describe('notifyAcceptance()', () => {
      it('should make a call to googleTagManagerService', () => {
        appComponent.notifyAcceptance();
        expect(googleTagManagerService.init).toHaveBeenCalled();
      });

      it('should make a call to loggerService', () => {
        appComponent.notifyAcceptance();
        expect(loggerService.enableCookies).toHaveBeenCalled();
      });
    });

    describe('notifyRejection()', () => {
      it('should make a call to cookieService', () => {
        appComponent.notifyRejection();
        expect(cookieService.deleteCookieByPartialMatch).toHaveBeenCalled();
      });
    });
  });

  describe('userDetailsHandler', () => {
    it('should call setUserAndCheckCookie', () => {
      const spy = spyOn(appComponent, 'setUserAndCheckCookie');
      timeoutNotificationService.notificationOnChange.and.returnValue(
        of({
          eventType: 'keep-alive',
        })
      );
      appComponent.userDetailsHandler('ldClientId', {
        sessionTimeout: {
          totalIdleTime: 10,
          idleModalDisplayTime: 100,
        },
        canShareCases: false,
        userInfo: {
          id: 'dummy',
          forename: '',
          surname: '',
          email: '',
          active: true,
          roles: ['role1'],
          uid: 'u234',
        },
      });
      expect(spy).toHaveBeenCalledWith('dummy');
    });
  });
});

// Mirrors the common-lib xuilib-session-dialog structure: projected content inside a role="dialog" box.
@Component({
  selector: 'xuilib-session-dialog',
  standalone: false,
  template: '<dialog role="dialog" tabindex="0" style="display:block"><ng-content></ng-content></dialog>',
})
class SessionDialogStubComponent {
  @Input() public positionTop: string;
  @Output() public close = new EventEmitter<void>();
}

describe('AppComponent idle warning dialog template', () => {
  it('focuses the Stay signed in button when the dialog renders', () => {
    TestBed.configureTestingModule({
      declarations: [AppComponent, SessionDialogStubComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: Store, useValue: { pipe: () => EMPTY, dispatch: jasmine.createSpy('dispatch') } },
        { provide: GoogleTagManagerService, useValue: {} },
        { provide: TimeoutNotificationsService, useValue: jasmine.createSpyObj('TimeoutNotificationsService', ['reset']) },
        { provide: Router, useValue: { events: EMPTY } },
        { provide: Title, useValue: jasmine.createSpyObj('Title', ['setTitle']) },
        { provide: FeatureToggleService, useValue: { isEnabled: () => of(false) } },
        { provide: LoggerService, useValue: {} },
        { provide: AuthService, useValue: {} },
        { provide: CookieService, useValue: {} },
        { provide: EnvironmentService, useValue: {} },
        { provide: SessionStorageService, useValue: {} },
        { provide: InitialisationSyncService, useValue: {} },
      ],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const component = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);

    component.updateTimeoutModal('5 minutes', true);
    fixture.detectChanges();

    const staySignedIn = fixture.nativeElement.querySelector('[role="dialog"] .stay-signed-in-button');
    expect(staySignedIn).not.toBeNull();
    expect(document.activeElement).toBe(staySignedIn);

    fixture.destroy();
    fixture.nativeElement.remove();
  });
});
