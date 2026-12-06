import { expect } from 'chai';
import * as log4js from 'log4js';
import 'mocha';
import {
  classifyRole,
  configureTelemetry,
  emitEvent,
  getBufferSize,
  getEventsForTrace,
  LOG_EVENTS,
  redact,
  toRouteTemplate,
} from './events';
import { formatJsonLine } from './jsonLayout';
import { RingBuffer } from './ringBuffer';
import { runWithTrace } from './traceContext';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

describe('structured events', () => {
  afterEach(() => configureTelemetry({}));

  it('defines the enumerated event set', () => {
    expect([...LOG_EVENTS]).to.deep.equal([
      'http.inbound',
      'http.outbound',
      'auth.session',
      'feature_flag.eval',
      'error.unhandled',
      'cache',
      'startup',
    ]);
  });

  describe('RingBuffer', () => {
    it('is bounded and keeps the newest entries in order', () => {
      const buffer = new RingBuffer<number>(3);
      [1, 2, 3, 4, 5].forEach((n) => buffer.push(n));
      expect(buffer.size).to.equal(3);
      expect(buffer.toArray()).to.deep.equal([3, 4, 5]);
    });

    it('rejects an invalid capacity', () => {
      expect(() => new RingBuffer(0)).to.throw(RangeError);
    });
  });

  describe('redaction', () => {
    it('drops anything that is not an allowed field', () => {
      const event = redact('c', 'http.outbound', 'info', {
        service: 'ccd-data-store',
        status: 200,
        body: { caseId: '1234567890123456' },
        authorization: 'Bearer abc',
        caseId: '1234567890123456',
        taskId: 'task-1',
        url: 'http://x/cases/1234567890123456',
      } as any);
      expect(Object.keys(event).sort()).to.deep.equal(['category', 'event', 'level', 'service', 'status', 'ts']);
      expect(JSON.stringify(event)).to.not.contain('1234567890123456').and.not.contain('Bearer');
    });

    it('rejects unsafe free-text values for token fields and jurisdictions', () => {
      const event = redact('c', 'http.inbound', 'info', {
        error_code: 'has spaces and a case 1234567890123456',
        jurisdiction: 'IA; DROP',
        role: 'x'.repeat(200),
      });
      expect(event).to.not.have.any.keys('error_code', 'jurisdiction', 'role');
    });

    it('upper-cases a valid jurisdiction and never emits a raw role name', () => {
      expect(redact('c', 'http.inbound', 'info', { jurisdiction: 'ia' }).jurisdiction).to.equal('IA');
      expect(classifyRole(['caseworker-ia-iacjudge', 'caseworker'])).to.equal('judicial');
      expect(classifyRole(['pui-case-manager'])).to.equal('professional');
      expect(classifyRole(['caseworker-sscs'])).to.equal('caseworker');
      expect(classifyRole(undefined)).to.equal('none');
    });

    it('turns raw paths into route templates', () => {
      expect(toRouteTemplate('/api/cases/1234567890123456/events?token=abc')).to.equal('/api/cases/:id/events');
      expect(toRouteTemplate('/api/task/3a1c2b4d-1111-2222-3333-444455556666/claim')).to.equal('/api/task/:id/claim');
      expect(toRouteTemplate('/api/user/details')).to.equal('/api/user/details');
      expect(toRouteTemplate('/api/cases/:caseId')).to.equal('/api/cases/:caseId');
      expect(toRouteTemplate(undefined)).to.equal('unknown');
    });

    it('takes the trace id from the active request', () => {
      runWithTrace({ traceId: TRACE, w3cTraceId: TRACE, flags: '01' }, () => {
        expect(redact('c', 'startup', 'info', {}).trace_id).to.equal(TRACE);
      });
    });
  });

  describe('emitEvent', () => {
    const sink = () => {
      const lines: any[] = [];
      return { lines, info: (m: any) => lines.push(m), error: (m: any) => lines.push(m) };
    };

    it('does nothing when neither JSON logging nor test telemetry is on', () => {
      const s = sink();
      expect(emitEvent(s, 'c', 'startup')).to.equal(undefined);
      expect(s.lines).to.have.length(0);
      expect(getBufferSize()).to.equal(0);
    });

    it('buffers but does not log when only test telemetry is on', () => {
      configureTelemetry({ testTelemetry: true });
      const s = sink();
      emitEvent(s, 'c', 'http.inbound', { trace_id: TRACE, status: 200 });
      expect(s.lines).to.have.length(0);
      expect(getEventsForTrace(TRACE)).to.have.length(1);
    });

    it('logs but does not buffer when only JSON logging is on', () => {
      configureTelemetry({ json: true });
      const s = sink();
      emitEvent(s, 'c', 'http.inbound', { trace_id: TRACE });
      expect(s.lines).to.have.length(1);
      expect(getBufferSize()).to.equal(0);
    });

    it('bounds the buffer and filters by trace id', () => {
      configureTelemetry({ testTelemetry: true, capacity: 5 });
      const s = sink();
      for (let i = 0; i < 12; i++) {
        emitEvent(s, 'c', 'http.inbound', { trace_id: i % 2 ? 'trace-odd-aaaa' : 'trace-even-aaa', status: 200 + i });
      }
      expect(getBufferSize()).to.equal(5);
      const odd = getEventsForTrace('trace-odd-aaaa');
      expect(odd.map((e) => e.status)).to.deep.equal([207, 209, 211]);
      expect(getEventsForTrace('nope-nope-nope')).to.deep.equal([]);
    });
  });

  describe('JSON layout', () => {
    const logEvent = (data: any[]) =>
      ({
        data,
        startTime: new Date('2026-01-02T03:04:05.000Z'),
        categoryName: 'outgoing',
        level: { levelStr: 'ERROR' },
      }) as unknown as log4js.LoggingEvent;

    it('writes one JSON object per line with the documented fields', () => {
      const structured = redact('inbound', 'http.inbound', 'info', {
        trace_id: TRACE,
        route: '/api/user/details',
        status: 200,
        duration_ms: 12.4,
        error_code: 'E_HTTP_500',
        role: 'caseworker',
        jurisdiction: 'IA',
      });
      const line = formatJsonLine(logEvent([structured]));
      expect(line).to.not.contain('\n');
      const parsed = JSON.parse(line);
      expect(parsed).to.include({
        level: 'info',
        category: 'inbound',
        event: 'http.inbound',
        trace_id: TRACE,
        route: '/api/user/details',
        status: 200,
        duration_ms: 12,
        error_code: 'E_HTTP_500',
        role: 'caseworker',
        jurisdiction: 'IA',
      });
      expect(parsed.ts).to.match(/^\d{4}-\d\d-\d\dT/);
    });

    it('does not carry the text of free-form log lines into JSON output', () => {
      const parsed = JSON.parse(formatJsonLine(logEvent(['user 1234567890123456 token abc'])));
      expect(parsed).to.include({ event: 'app.log', category: 'outgoing', level: 'error' });
      expect(JSON.stringify(parsed)).to.not.contain('1234567890123456');
    });
  });
});
