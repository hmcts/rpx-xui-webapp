import { expect } from 'chai';
import 'mocha';
import {
  buildOutboundTraceparent,
  getTraceId,
  parseTraceparent,
  resolveTraceStore,
  runWithTrace,
  traceContextMiddleware,
} from './traceContext';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const VALID = `00-${TRACE}-00f067aa0ba902b7-01`;

describe('traceContext', () => {
  describe('parseTraceparent', () => {
    it('accepts a valid header, case-insensitively', () => {
      expect(parseTraceparent(VALID)).to.deep.equal({ version: '00', traceId: TRACE, parentId: '00f067aa0ba902b7', flags: '01' });
      expect(parseTraceparent(VALID.toUpperCase())?.traceId).to.equal(TRACE);
    });

    it('rejects malformed input', () => {
      const bad: unknown[] = [
        undefined,
        null,
        42,
        '',
        'garbage',
        `00-${TRACE}-00f067aa0ba902b7`,
        `00-${TRACE.slice(1)}-00f067aa0ba902b7-01`,
        `00-${'0'.repeat(32)}-00f067aa0ba902b7-01`,
        `00-${TRACE}-${'0'.repeat(16)}-01`,
        `ff-${TRACE}-00f067aa0ba902b7-01`,
        `01-${TRACE}-00f067aa0ba902b7-01`,
        `00-${TRACE}-00f067aa0ba902b7-0g`,
        `00-${TRACE}-00f067aa0ba902b7-01-extra`,
        `${VALID}\n`,
      ];
      bad.forEach((value) => expect(parseTraceparent(value), String(value)).to.equal(undefined));
    });
  });

  describe('resolveTraceStore', () => {
    it('prefers traceparent over x-request-id', () => {
      const store = resolveTraceStore({ traceparent: VALID, 'x-request-id': 'request-1234' });
      expect(store.traceId).to.equal(TRACE);
      expect(store.w3cTraceId).to.equal(TRACE);
    });

    it('falls back to x-request-id and derives a W3C trace id', () => {
      const store = resolveTraceStore({ 'x-request-id': 'request-1234' });
      expect(store.traceId).to.equal('request-1234');
      expect(store.w3cTraceId).to.match(/^[\da-f]{32}$/);
    });

    it('ignores a malformed traceparent and an unsafe request id, generating a trace id', () => {
      const store = resolveTraceStore({ traceparent: 'nope', 'x-request-id': 'bad id with spaces\r\nx: y' });
      expect(store.traceId).to.match(/^[\da-f]{32}$/);
    });
  });

  describe('propagation through AsyncLocalStorage', () => {
    it('is visible across awaits and isolated between concurrent requests', async () => {
      const seen: string[] = [];
      const run = (id: string, delay: number) =>
        runWithTrace({ traceId: id, w3cTraceId: id, flags: '01' }, async () => {
          await new Promise((resolve) => setTimeout(resolve, delay));
          seen.push(`${id}:${getTraceId()}`);
        });
      await Promise.all([run('a'.repeat(32), 15), run('b'.repeat(32), 1)]);
      expect(seen.sort()).to.deep.equal([`${'a'.repeat(32)}:${'a'.repeat(32)}`, `${'b'.repeat(32)}:${'b'.repeat(32)}`]);
      expect(getTraceId()).to.equal(undefined);
    });

    it('builds an outbound traceparent only inside a request', () => {
      expect(buildOutboundTraceparent()).to.equal(undefined);
      runWithTrace({ traceId: TRACE, w3cTraceId: TRACE, flags: '01' }, () => {
        expect(buildOutboundTraceparent()).to.match(new RegExp(`^00-${TRACE}-[\\da-f]{16}-01$`));
      });
    });
  });

  describe('traceContextMiddleware', () => {
    it('sets x-trace-id and makes the id available to downstream handlers', () => {
      const headers: Record<string, string> = {};
      const res: any = { locals: {}, setHeader: (k: string, v: string) => (headers[k] = v) };
      let inside: string | undefined;
      traceContextMiddleware({ headers: { traceparent: VALID } } as any, res, () => {
        inside = getTraceId();
      });
      expect(headers['x-trace-id']).to.equal(TRACE);
      expect(inside).to.equal(TRACE);
    });
  });
});
