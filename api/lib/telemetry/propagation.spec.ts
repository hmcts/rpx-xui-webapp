import { expect } from 'chai';
import 'mocha';
import * as sinon from 'sinon';
import * as configuration from '../../configuration';
import { requestInterceptor } from '../interceptors';
import { getServiceHosts, isAllowedPropagationHost, resetServiceHostsCache } from './propagation';
import { runWithTrace } from './traceContext';

const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';

describe('traceparent propagation', () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    resetServiceHostsCache();
    const original = configuration.getConfigValue;
    sandbox
      .stub(configuration, 'getConfigValue')
      .callsFake((ref: string) =>
        ref === 'services' ? ({ ccd: { dataApi: 'http://ccd-data.internal:4452', other: 'not a url' } } as any) : original(ref)
      );
  });

  afterEach(() => {
    sandbox.restore();
    resetServiceHostsCache();
  });

  it('collects hosts from the services config only', () => {
    expect([...getServiceHosts()]).to.deep.equal(['ccd-data.internal:4452']);
    expect(isAllowedPropagationHost('http://ccd-data.internal:4452/cases/1')).to.equal(true);
    expect(isAllowedPropagationHost('http://evil.example.com/')).to.equal(false);
    expect(isAllowedPropagationHost('/relative')).to.equal(false);
  });

  const run = (request: any) =>
    runWithTrace({ traceId: TRACE, w3cTraceId: TRACE, flags: '01' }, () => requestInterceptor(request));

  it('adds traceparent for a configured service host', () => {
    const out = run({ method: 'get', url: 'http://ccd-data.internal:4452/cases', headers: {} });
    expect(out.headers.traceparent).to.match(new RegExp(`^00-${TRACE}-[\\da-f]{16}-01$`));
  });

  it('does not add traceparent for a host that is not a configured service', () => {
    const out = run({ method: 'get', url: 'https://third-party.example.com/x', headers: {} });
    expect(out.headers).to.not.have.property('traceparent');
  });

  it('does not overwrite a traceparent that is already set', () => {
    const existing = `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01`;
    const out = run({ method: 'get', url: 'http://ccd-data.internal:4452/cases', headers: { traceparent: existing } });
    expect(out.headers.traceparent).to.equal(existing);
  });

  it('adds nothing outside a request', () => {
    const out = requestInterceptor({ method: 'get', url: 'http://ccd-data.internal:4452/cases', headers: {} });
    expect(out.headers).to.not.have.property('traceparent');
  });
});
