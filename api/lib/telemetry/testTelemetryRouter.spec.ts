import { expect } from 'chai';
import * as express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import 'mocha';
import * as sinon from 'sinon';
import * as configuration from '../../configuration';
import { configureTelemetry, emitEvent } from './events';
import { router, secretsMatch } from './testTelemetryRouter';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

describe('GET /api/_test/log-slice', () => {
  let server: Server;
  let base: string;
  let sandbox: sinon.SinonSandbox;
  let flag: boolean;
  let secret: string;

  beforeEach(async () => {
    sandbox = sinon.createSandbox();
    flag = true;
    secret = 'shared-secret-value';
    sandbox.stub(configuration, 'showFeature').callsFake(() => flag);
    sandbox.stub(configuration, 'getConfigValue').callsFake(() => secret as any);
    configureTelemetry({ testTelemetry: true });
    emitEvent({ info: () => undefined, error: () => undefined }, 'inbound', 'http.inbound', { trace_id: TRACE, status: 200 });
    emitEvent({ info: () => undefined, error: () => undefined }, 'inbound', 'http.inbound', {
      trace_id: 'other-trace-1234',
      status: 500,
    });
    const app = express();
    app.use('/api/_test', router);
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/_test/log-slice`;
  });

  afterEach(async () => {
    sandbox.restore();
    configureTelemetry({});
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns 404 when disabled, even with a valid secret', async () => {
    flag = false;
    const res = await fetch(`${base}?trace_id=${TRACE}`, { headers: { 'x-test-telemetry-secret': secret } });
    expect(res.status).to.equal(404);
    expect(await res.text()).to.equal('');
  });

  it('returns 401 without or with a wrong secret', async () => {
    expect((await fetch(`${base}?trace_id=${TRACE}`)).status).to.equal(401);
    const wrong = await fetch(`${base}?trace_id=${TRACE}`, { headers: { 'x-test-telemetry-secret': 'wrong' } });
    expect(wrong.status).to.equal(401);
  });

  it('returns 401 when no secret is configured, even if an empty header is sent', async () => {
    secret = '';
    const res = await fetch(`${base}?trace_id=${TRACE}`, { headers: { 'x-test-telemetry-secret': '' } });
    expect(res.status).to.equal(401);
  });

  it('returns only the requested trace to an authorised caller', async () => {
    const res = await fetch(`${base}?trace_id=${TRACE}`, { headers: { 'x-test-telemetry-secret': secret } });
    expect(res.status).to.equal(200);
    expect(res.headers.get('cache-control')).to.equal('no-store');
    const body = await res.json();
    expect(body.trace_id).to.equal(TRACE);
    expect(body.events).to.have.length(1);
    expect(body.events[0]).to.include({ event: 'http.inbound', status: 200, trace_id: TRACE });
  });

  it('rejects a missing or malformed trace_id', async () => {
    const headers = { 'x-test-telemetry-secret': secret };
    expect((await fetch(base, { headers })).status).to.equal(400);
    expect((await fetch(`${base}?trace_id=a%20b`, { headers })).status).to.equal(400);
  });

  describe('secretsMatch', () => {
    it('compares in constant time without failing on length differences', () => {
      expect(secretsMatch('abc', 'abc')).to.equal(true);
      expect(secretsMatch('abc', 'abcd')).to.equal(false);
      expect(secretsMatch(undefined, 'abc')).to.equal(false);
      expect(secretsMatch('', '')).to.equal(false);
    });
  });
});
