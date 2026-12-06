import { expect } from 'chai';
import { EventEmitter } from 'node:events';
import 'mocha';
import * as sinon from 'sinon';
import * as configuration from '../../configuration';
import { configureTelemetry, getEventsForTrace } from './events';
import { errorCodeFor, inboundEventMiddleware, routeOf } from './inbound';
import { errorInterceptor, requestInterceptor, successInterceptor } from '../interceptors';
import { runWithTrace } from './traceContext';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

describe('inbound and outbound events', () => {
  afterEach(() => configureTelemetry({}));

  const makeRes = (status: number) => {
    const res: any = new EventEmitter();
    res.statusCode = status;
    res.locals = { traceStore: { traceId: TRACE, w3cTraceId: TRACE, flags: '01', jurisdiction: 'IA' } };
    return res;
  };

  it('records nothing and adds no listener when disabled', () => {
    const res = makeRes(200);
    inboundEventMiddleware({} as any, res, () => undefined);
    expect(res.listenerCount('finish')).to.equal(0);
  });

  it('records one redacted http.inbound event on finish', () => {
    configureTelemetry({ testTelemetry: true });
    const res = makeRes(503);
    const req: any = {
      method: 'GET',
      baseUrl: '/api/cases',
      route: { path: '/:caseId/events' },
      path: '/1234567890123456/events',
      originalUrl: '/api/cases/1234567890123456/events?token=secret',
      session: { passport: { user: { userinfo: { roles: ['caseworker-ia'] } } } },
    };
    inboundEventMiddleware(req, res, () => undefined);
    res.emit('finish');
    const [event] = getEventsForTrace(TRACE);
    expect(event).to.include({
      event: 'http.inbound',
      route: '/api/cases/:caseId/events',
      status: 503,
      error_code: 'E_HTTP_503',
      role: 'caseworker',
      jurisdiction: 'IA',
    });
    expect(JSON.stringify(event)).to.not.contain('1234567890123456').and.not.contain('secret');
  });

  it('templates the path of unmatched requests', () => {
    expect(routeOf({ baseUrl: '', path: '/api/cases/1234567890123456' } as any)).to.equal('/api/cases/1234567890123456');
    configureTelemetry({ testTelemetry: true });
    const res = makeRes(404);
    inboundEventMiddleware({ method: 'GET', baseUrl: '', path: '/cases/1234567890123456' } as any, res, () => undefined);
    res.emit('finish');
    expect(getEventsForTrace(TRACE)[0].route).to.equal('/cases/:id');
    expect(errorCodeFor(makeRes(200), 200)).to.equal(undefined);
  });

  it('logs outbound events without case ids, task ids, urls or bodies', async () => {
    configureTelemetry({ testTelemetry: true });
    const original = configuration.getConfigValue;
    const sandbox = sinon.createSandbox();
    sandbox.stub(configuration, 'getConfigValue').callsFake((ref: string) => (ref === 'services' ? ({} as any) : original(ref)));
    try {
      await runWithTrace({ traceId: TRACE, w3cTraceId: TRACE, flags: '01' }, async () => {
        const request: any = {
          method: 'post',
          url: 'http://ccd-data.internal/case-details/1234567890123456?taskId=task-77&jurisdiction=sscs',
          data: JSON.stringify({ caseId: '1234567890123456', token: 'secret-token' }),
          headers: {},
        };
        const configured = requestInterceptor(request);
        successInterceptor({ config: configured, status: 200 });
        await errorInterceptor({
          config: { ...configured },
          response: { status: 502, data: { caseId: '1234567890123456' } },
        }).catch(() => undefined);
      });
    } finally {
      sandbox.restore();
    }
    const events = getEventsForTrace(TRACE).filter((e) => e.event === 'http.outbound');
    expect(events).to.have.length(2);
    expect(events[0]).to.include({ status: 200, service: 'ccd-data', method: 'POST', jurisdiction: 'SSCS' });
    expect(events[1]).to.include({ status: 502, error_code: 'E_UPSTREAM_502' });
    const serialised = JSON.stringify(events);
    ['1234567890123456', 'task-77', 'secret-token', 'case-details'].forEach((s) => expect(serialised).to.not.contain(s));
  });
});
