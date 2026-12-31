import { A11yModule } from '@angular/cdk/a11y';
import { CommonModule } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, RouterOutlet, RoutesRecognized } from '@angular/router';
import {
  CookieService,
  ExuiCommonLibModule,
  FeatureToggleService,
  GoogleTagManagerService,
  TimeoutNotificationsService,
} from '@hmcts/rpx-xui-common-lib';
import { Store } from '@ngrx/store';
import { RpxTranslationModule } from 'rpx-xui-translation';
import { of, throwError } from 'rxjs';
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

  describe('session dialog focus', () => {
    let previousElement: HTMLButtonElement;

    beforeEach(async () => {
      spyOn(AppComponent.prototype, 'ngOnInit');
      timeoutNotificationService.reset = jasmine.createSpy('reset');
      await TestBed.configureTestingModule({
        declarations: [AppComponent],
        imports: [
          CommonModule,
          A11yModule,
          RouterOutlet,
          ExuiCommonLibModule,
          RpxTranslationModule.forRoot({
            baseUrl: '/api/translation',
            debounceTimeMs: 300,
            validity: { days: 1 },
            testMode: true,
          }),
        ],
        providers: [
          provideHttpClient(),
          provideRouter([]),
          { provide: Store, useValue: store },
          { provide: GoogleTagManagerService, useValue: googleTagManagerService },
          { provide: TimeoutNotificationsService, useValue: timeoutNotificationService },
          { provide: Router, useValue: router },
          { provide: Title, useValue: title },
          { provide: FeatureToggleService, useValue: featureToggleService },
          { provide: LoggerService, useValue: loggerService },
          { provide: AuthService, useValue: authService },
          { provide: CookieService, useValue: cookieService },
          { provide: EnvironmentService, useValue: environmentService },
          { provide: SessionStorageService, useValue: sessionStorageService },
          { provide: InitialisationSyncService, useValue: initialisationSyncService },
        ],
      }).compileComponents();
      previousElement = document.createElement('button');
      document.body.appendChild(previousElement);
      previousElement.focus();
    });

    afterEach(() => {
      TestBed.resetTestingModule();
      previousElement.remove();
    });

    it('captures focus once per opening and restores it when Stay signed in closes the dialog', async () => {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.detectChanges();

      for (let opening = 0; opening < 2; opening++) {
        fixture.componentInstance.updateTimeoutModal('2 minutes', true);
        fixture.detectChanges();
        await fixture.whenStable();

        const staySignedIn = fixture.nativeElement.querySelector('.stay-signed-in-button') as HTMLButtonElement;
        const signOut = fixture.nativeElement.querySelector('.govuk-button--secondary') as HTMLButtonElement;
        expect(document.activeElement).toBe(staySignedIn);

        signOut.focus();
        fixture.componentInstance.updateTimeoutModal('1 minute', true);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(document.activeElement).toBe(signOut);

        staySignedIn.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(fixture.nativeElement.querySelector('xuilib-session-dialog')).toBeNull();
        expect(document.activeElement).toBe(previousElement);
      }
      expect(timeoutNotificationService.reset).toHaveBeenCalledTimes(2);
    });

    it('wraps focus at both dialog boundaries', async () => {
      const fixture = TestBed.createComponent(AppComponent);
      fixture.componentInstance.updateTimeoutModal('2 minutes', true);
      fixture.detectChanges();
      await fixture.whenStable();

      const host = fixture.nativeElement.querySelector('xuilib-session-dialog') as HTMLElement;
      const anchors = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.cdk-focus-trap-anchor');
      const dialog = host.querySelector('dialog');
      const signOut = host.querySelector('.govuk-button--secondary');

      // Native Tab navigation reaches these CDK sentinels at each boundary.
      anchors[1].focus();
      expect(document.activeElement).toBe(dialog);
      anchors[0].focus();
      expect(document.activeElement).toBe(signOut);
    });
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
