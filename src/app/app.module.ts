import { A11yModule } from '@angular/cdk/a11y';
import { provideHttpClient, withInterceptors, withInterceptorsFromDi, withXsrfConfiguration } from '@angular/common/http';
import { APP_INITIALIZER, CUSTOM_ELEMENTS_SCHEMA, ErrorHandler, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule } from '@angular/router';
import { PaymentLibModule } from '@hmcts/ccpay-web-component';
import { CURRENT_USER_DETAILS } from '@hmcts/ccd-case-ui-toolkit';
import {
  CookieService,
  ExuiCommonLibModule,
  FeatureToggleGuard,
  FeatureToggleService,
  FilterService,
  GoogleTagManagerService,
  LaunchDarklyService,
  LoadingService,
  RoleService,
  TimeoutNotificationsService,
} from '@hmcts/rpx-xui-common-lib';
import { NgIdleKeepaliveModule } from '@ng-idle/keepalive';
// ngrx modules - START
import { EffectsModule } from '@ngrx/effects';
import { RouterStateSerializer, StoreRouterConnectingModule } from '@ngrx/router-store';
import { Store, StoreModule } from '@ngrx/store';
import { StoreDevtoolsModule } from '@ngrx/store-devtools';
import { LoggerModule, NGXLogger, NgxLoggerLevel, NGXLoggerMapperService } from 'ngx-logger';
import { RpxTranslationModule } from 'rpx-xui-translation';
import { environment } from '../environments/environment';
import { EnvironmentConfig, ENVIRONMENT_CONFIG } from '../models/environmentConfig.model';
import { initApplication } from './app-initilizer';
// app routes
import { ROUTES, routingConfiguration } from './app.routes';
import { AppComponent } from './containers/app/app.component';
// common provider
import { ProvidersModule } from './providers/providers.module';
import { AcceptTermsService } from './services/acceptTerms/acceptTerms.service';
import { CaseShareService } from './services/case/share-case.service';
import { DefaultErrorHandler } from './services/errorHandler/defaultErrorHandler';
import { ErrorTitleService, initializeErrorTitle } from './services/error-title/error-title.service';
import { JurisdictionService } from './services/jurisdiction/jurisdiction.service';
import { LoggerService } from './services/logger/logger.service';
import { MonitoringService } from './services/logger/monitoring.service';
import { hearingsJourneyInterceptor } from '../hearings/services/hearings-journey.interceptor';
import { HearingsPageTrackingService, initializeHearingsPageTracking } from './services/logger/hearings-page-tracking.service';
import { SharedModule } from './shared/shared.module';
import { effects } from './store/effects';
import { getUserDetails } from './store/selectors/app.selectors';
// ngrx modules - END
// APP store
import { CustomSerializer, reducers } from './store/reducers';
import { InitialisationSyncService } from './services/ccd-config/initialisation-sync-service';

export const STORE_RUNTIME_CHECKS = {
  strictStateImmutability: true,
  strictActionImmutability: true,
};

export function launchDarklyClientIdFactory(envConfig: EnvironmentConfig): string {
  return envConfig.launchDarklyClientId || '';
}

@NgModule({
  declarations: [AppComponent],
  bootstrap: [AppComponent],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [
    A11yModule,
    LoggerModule.forRoot({
      level: NgxLoggerLevel.TRACE,
      disableConsoleLogging: false,
    }),
    BrowserModule,
    BrowserAnimationsModule,
    // Root payment services need this module's HTTP client and logger providers.
    PaymentLibModule,
    ProvidersModule.forRoot(),
    RouterModule.forRoot(ROUTES, routingConfiguration),
    StoreModule.forRoot(reducers, {
      runtimeChecks: STORE_RUNTIME_CHECKS,
    }),
    EffectsModule.forRoot(effects),
    StoreRouterConnectingModule.forRoot(),
    StoreDevtoolsModule.instrument({
      logOnly: environment.production,
      connectInZone: true,
    }),
    SharedModule,
    ExuiCommonLibModule,
    NgIdleKeepaliveModule.forRoot(),
    RpxTranslationModule.forRoot({
      baseUrl: '/api/translation',
      debounceTimeMs: 300,
      validity: {
        days: 1,
      },
      testMode: false,
    }),
  ],
  providers: [
    { provide: CURRENT_USER_DETAILS, useFactory: (store: Store) => store.select(getUserDetails), deps: [Store] },
    NGXLogger,
    NGXLoggerMapperService,
    {
      provide: RouterStateSerializer,
      useClass: CustomSerializer,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initApplication,
      deps: [Store, ENVIRONMENT_CONFIG],
      multi: true,
    },
    MonitoringService,
    {
      provide: APP_INITIALIZER,
      useFactory: initializeHearingsPageTracking,
      deps: [HearingsPageTrackingService],
      multi: true,
    },
    {
      provide: APP_INITIALIZER,
      useFactory: initializeErrorTitle,
      deps: [ErrorTitleService],
      multi: true,
    },
    LoggerService,
    {
      provide: ErrorHandler,
      useClass: DefaultErrorHandler,
    },
    AcceptTermsService,
    CaseShareService,
    { provide: FeatureToggleService, useClass: LaunchDarklyService },
    TimeoutNotificationsService,
    JurisdictionService,
    CookieService,
    FeatureToggleGuard,
    FilterService,
    GoogleTagManagerService,
    LoadingService,
    RoleService,
    InitialisationSyncService,
    { provide: Window, useValue: window },
    provideHttpClient(
      withInterceptors([hearingsJourneyInterceptor]),
      withInterceptorsFromDi(),
      withXsrfConfiguration({
        cookieName: 'XSRF-TOKEN',
        headerName: 'X-XSRF-TOKEN',
      })
    ),
  ],
})
export class AppModule {}
