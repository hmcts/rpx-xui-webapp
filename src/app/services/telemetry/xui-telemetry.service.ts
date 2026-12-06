import { Injectable } from '@angular/core';

export const XUI_TELEMETRY_CAPACITY = 200;
export const XUI_TELEMETRY_GLOBAL = '__xuiTelemetry';

export type XuiTelemetryKind = 'route' | 'error_banner' | 'session_timeout' | 'api_error' | 'exception';

export interface XuiTelemetryEvent {
  ts: string;
  kind: XuiTelemetryKind;
  /** Route template, never a raw URL. */
  route?: string;
  /** Stable code or key; never user entered text. */
  code?: string;
  status?: number;
  method?: string;
  duration_ms?: number;
  outcome?: string;
}

const SAFE_TOKEN = /^[\w.:-]{1,80}$/;

/** Replaces identifier-looking segments (numeric, uuid, long or mixed tokens) and drops query/fragment. */
export function toRouteTemplate(path: string | undefined | null): string {
  if (!path) {
    return 'unknown';
  }
  const pathOnly = path.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#;]/)[0];
  const template = pathOnly
    .split('/')
    .map((segment) => {
      if (!segment || segment.startsWith(':')) {
        return segment;
      }
      if (/^\d+$/.test(segment) || /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(segment)) {
        return ':id';
      }
      if (/^[\w-]{20,}$/.test(segment) || (/\d/.test(segment) && /[a-z]/i.test(segment) && segment.length > 8)) {
        return ':id';
      }
      return segment;
    })
    .slice(0, 12)
    .join('/');
  return template || '/';
}

/** Turns a static UI message into a stable key. Long digit runs (case references) are masked. */
export function toStableCode(text: string | undefined | null): string | undefined {
  if (!text) {
    return undefined;
  }
  const code = text
    .replace(/\d{5,}/g, 'n')
    .toLowerCase()
    .replace(/[^a-z\d]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return code || undefined;
}

/**
 * Bounded in-browser event buffer for test runs. Inert unless enable() is called, which only happens when
 * the server reports TEST_TELEMETRY_ENABLED. It has no dependencies so any component can record to it.
 */
@Injectable({ providedIn: 'root' })
export class XuiTelemetry {
  private events: XuiTelemetryEvent[] = [];
  private active = false;

  public get enabled(): boolean {
    return this.active;
  }

  public enable(target?: Record<string, unknown>): void {
    this.active = true;
    if (target) {
      target[XUI_TELEMETRY_GLOBAL] = {
        events: () => this.snapshot(),
        clear: () => this.clear(),
        capacity: XUI_TELEMETRY_CAPACITY,
      };
    }
  }

  public record(event: Omit<XuiTelemetryEvent, 'ts'>): void {
    if (!this.active) {
      return;
    }
    const entry: XuiTelemetryEvent = { ts: new Date().toISOString(), kind: event.kind };
    if (event.route !== undefined) entry.route = toRouteTemplate(event.route);
    if (typeof event.code === 'string' && SAFE_TOKEN.test(event.code)) entry.code = event.code;
    if (typeof event.status === 'number' && Number.isFinite(event.status)) entry.status = event.status;
    if (typeof event.method === 'string' && SAFE_TOKEN.test(event.method)) entry.method = event.method.toUpperCase();
    if (typeof event.duration_ms === 'number' && Number.isFinite(event.duration_ms))
      entry.duration_ms = Math.round(event.duration_ms);
    if (typeof event.outcome === 'string' && SAFE_TOKEN.test(event.outcome)) entry.outcome = event.outcome;
    this.events.push(entry);
    if (this.events.length > XUI_TELEMETRY_CAPACITY) {
      this.events.splice(0, this.events.length - XUI_TELEMETRY_CAPACITY);
    }
  }

  public snapshot(): XuiTelemetryEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  public clear(): void {
    this.events = [];
  }
}
