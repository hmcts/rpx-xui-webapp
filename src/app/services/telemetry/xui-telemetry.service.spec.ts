import { TestBed } from '@angular/core/testing';
import { toRouteTemplate, toStableCode, XUI_TELEMETRY_CAPACITY, XuiTelemetry } from './xui-telemetry.service';

describe('XuiTelemetry', () => {
  let service: XuiTelemetry;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(XuiTelemetry);
  });

  it('records nothing and exposes no global while the flag is off', () => {
    const target: Record<string, unknown> = {};
    service.record({ kind: 'route', route: '/cases' });
    expect(service.enabled).toBeFalse();
    expect(service.snapshot()).toEqual([]);
    expect(target['__xuiTelemetry']).toBeUndefined();
  });

  it('exposes window.__xuiTelemetry only once enabled', () => {
    const target: Record<string, any> = {};
    service.enable(target);
    service.record({ kind: 'route', route: '/cases', duration_ms: 12.4 });
    expect(target['__xuiTelemetry'].events().length).toBe(1);
    expect(target['__xuiTelemetry'].events()[0].duration_ms).toBe(12);
    target['__xuiTelemetry'].clear();
    expect(target['__xuiTelemetry'].events()).toEqual([]);
  });

  it('keeps only the most recent events', () => {
    service.enable();
    for (let i = 0; i < XUI_TELEMETRY_CAPACITY + 50; i++) {
      service.record({ kind: 'api_error', status: i });
    }
    const events = service.snapshot();
    expect(events.length).toBe(XUI_TELEMETRY_CAPACITY);
    expect(events[0].status).toBe(50);
    expect(events[events.length - 1].status).toBe(XUI_TELEMETRY_CAPACITY + 49);
  });

  it('drops unsafe values and masks identifiers', () => {
    service.enable();
    service.record({
      kind: 'api_error',
      route: '/api/cases/1234567890123456/events?token=abc',
      code: 'has spaces 123',
      method: 'get',
    });
    const [event] = service.snapshot();
    expect(event.route).toBe('/api/cases/:id/events');
    expect(event.code).toBeUndefined();
    expect(event.method).toBe('GET');
    expect(JSON.stringify(event)).not.toContain('1234567890123456');
  });

  it('builds stable codes from static messages', () => {
    expect(toStableCode('There is a problem')).toBe('there_is_a_problem');
    expect(toStableCode('Case 1234567890123456 failed')).toBe('case_n_failed');
    expect(toStableCode('')).toBeUndefined();
    expect(toRouteTemplate(undefined)).toBe('unknown');
  });
});
