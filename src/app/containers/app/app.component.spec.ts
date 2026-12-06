import { fakeAsync, tick } from '@angular/core/testing';
import { RoutesRecognized } from '@angular/router';
import { of, throwError } from 'rxjs';
import { XuiTelemetry } from '../../services/telemetry/xui-telemetry.service';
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
  let xuiTelemetry: XuiTelemetry;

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
    xuiTelemetry = new XuiTelemetry();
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
      initialisationSyncService,
      xuiTelemetry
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

  it('records the session timeout dialog once when it becomes visible', () => {
    const telemetry = xuiTelemetry;
    telemetry.enable();
    appComponent.updateTimeoutModal('100 seconds', true);
    appComponent.updateTimeoutModal('90 seconds', true);
    expect(telemetry.snapshot().filter((e) => e.kind === 'session_timeout').length).toBe(1);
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
