import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, NavigationEnd } from '@angular/router';
import { Subject } from 'rxjs';
import { XuiTelemetryBootstrap, xuiTelemetryInterceptor } from './xui-telemetry-bootstrap.service';
import { XuiTelemetry } from './xui-telemetry.service';

describe('XuiTelemetryBootstrap', () => {
  let http: HttpTestingController;
  let telemetry: XuiTelemetry;
  let bootstrap: XuiTelemetryBootstrap;
  let fakeWindow: any;
  let routerEvents: Subject<any>;

  beforeEach(() => {
    fakeWindow = { addEventListener: jasmine.createSpy('addEventListener') };
    routerEvents = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([xuiTelemetryInterceptor])),
        provideHttpClientTesting(),
        { provide: Window, useValue: fakeWindow },
        {
          provide: Router,
          useValue: {
            events: routerEvents,
            routerState: { snapshot: { root: { routeConfig: { path: 'cases' }, firstChild: null } } },
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    telemetry = TestBed.inject(XuiTelemetry);
    bootstrap = TestBed.inject(XuiTelemetryBootstrap);
  });

  afterEach(() => http.verify());

  it('stays inert when the server reports the flag off', () => {
    bootstrap.start();
    http.expectOne('api/configuration?configurationKey=testTelemetryEnabled').flush(false);
    expect(telemetry.enabled).toBeFalse();
    expect(fakeWindow.__xuiTelemetry).toBeUndefined();
    expect(fakeWindow.addEventListener).not.toHaveBeenCalled();
  });

  it('stays inert when the config call fails', () => {
    bootstrap.start();
    http.expectOne('api/configuration?configurationKey=testTelemetryEnabled').flush('x', { status: 500, statusText: 'err' });
    expect(telemetry.enabled).toBeFalse();
  });

  it('exposes the buffer, records route timing and failed API calls when the flag is on', () => {
    bootstrap.start();
    http.expectOne('api/configuration?configurationKey=testTelemetryEnabled').flush(true);
    expect(telemetry.enabled).toBeTrue();
    expect(fakeWindow.__xuiTelemetry).toBeDefined();

    routerEvents.next(new NavigationEnd(1, '/cases/1234567890123456', '/cases/1234567890123456'));
    TestBed.inject(HttpClient)
      .get('/api/user/details')
      .subscribe({ error: () => undefined });
    http.expectOne('/api/user/details').flush({ secret: 'body' }, { status: 403, statusText: 'Forbidden' });

    const events = fakeWindow.__xuiTelemetry.events();
    expect(events[0]).toEqual(jasmine.objectContaining({ kind: 'route', route: '/cases', outcome: 'end' }));
    expect(events[1]).toEqual(
      jasmine.objectContaining({ kind: 'api_error', status: 403, code: 'E_HTTP_403', route: '/api/user/details' })
    );
    expect(JSON.stringify(events)).not.toContain('secret');
    expect(fakeWindow.addEventListener).toHaveBeenCalledWith('error', jasmine.any(Function));
  });

  it('records nothing from the interceptor while disabled', () => {
    TestBed.inject(HttpClient)
      .get('/api/user/details')
      .subscribe({ error: () => undefined });
    http.expectOne('/api/user/details').flush('', { status: 500, statusText: 'err' });
    expect(telemetry.snapshot()).toEqual([]);
  });
});
