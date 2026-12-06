import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject, Inject, Injectable } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
} from '@angular/router';
import { catchError, of, tap } from 'rxjs';
import { toRouteTemplate, XuiTelemetry } from './xui-telemetry.service';

export const TEST_TELEMETRY_CONFIG_KEY = 'testTelemetryEnabled';

function routeTemplateOf(snapshot: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  let current: ActivatedRouteSnapshot | null = snapshot;
  while (current) {
    const path = current.routeConfig?.path;
    if (path) {
      parts.push(path);
    }
    current = current.firstChild;
  }
  return `/${parts.join('/')}`;
}

export function initializeXuiTelemetry(bootstrap: XuiTelemetryBootstrap): () => void {
  // Never blocks application start-up: the flag is resolved in the background.
  return () => bootstrap.start();
}

@Injectable({ providedIn: 'root' })
export class XuiTelemetryBootstrap {
  private started = false;
  private navigationStart = 0;

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
    private readonly telemetry: XuiTelemetry,
    @Inject(Window) private readonly browser: Window
  ) {}

  public start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.http
      .get<boolean>(`api/configuration?configurationKey=${TEST_TELEMETRY_CONFIG_KEY}`)
      .pipe(catchError(() => of(false)))
      .subscribe((enabled) => {
        if (enabled === true) {
          this.activate();
        }
      });
  }

  private activate(): void {
    this.telemetry.enable(this.browser as unknown as Record<string, unknown>);
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.navigationStart = performance.now();
      } else if (event instanceof NavigationEnd) {
        this.telemetry.record({
          kind: 'route',
          route: routeTemplateOf(this.router.routerState.snapshot.root),
          duration_ms: performance.now() - this.navigationStart,
          outcome: 'end',
        });
      } else if (event instanceof NavigationError || event instanceof NavigationCancel) {
        this.telemetry.record({
          kind: 'route',
          route: toRouteTemplate(event.url),
          duration_ms: performance.now() - this.navigationStart,
          outcome: event instanceof NavigationError ? 'error' : 'cancel',
        });
      }
    });
    this.browser.addEventListener('error', (event: ErrorEvent) =>
      this.telemetry.record({ kind: 'exception', code: event.error?.name || 'Error', outcome: 'window_error' })
    );
    this.browser.addEventListener('unhandledrejection', () =>
      this.telemetry.record({ kind: 'exception', code: 'UnhandledRejection', outcome: 'unhandled_rejection' })
    );
  }
}

/** Records failed same-origin API calls (method, route template, status only; never bodies). */
export const xuiTelemetryInterceptor: HttpInterceptorFn = (request, next) => {
  const telemetry = inject(XuiTelemetry);
  if (!telemetry.enabled) {
    return next(request);
  }
  return next(request).pipe(
    tap({
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && !/^https?:\/\//i.test(request.url.replace(window.location.origin, ''))) {
          telemetry.record({
            kind: 'api_error',
            method: request.method,
            route: request.url,
            status: error.status,
            code: `E_HTTP_${error.status}`,
          });
        }
      },
    })
  );
};
