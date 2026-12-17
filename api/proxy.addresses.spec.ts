import { expect } from 'chai';
import * as express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import * as sinon from 'sinon';
import * as configuration from './configuration';
import * as auth from './lib/middleware/auth';
import { initProxy } from './proxy.config';

describe('Address proxy', () => {
  const servers: Server[] = [];

  async function listen(app: express.Express): Promise<string> {
    const server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  afterEach(async () => {
    sinon.restore();
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          })
      )
    );
  });

  for (const { status, accessTokenCookie } of [
    { status: 200 },
    { status: 502, accessTokenCookie: 'accessToken=fixture-access==' },
  ]) {
    it(`proxies an authenticated lookup and returns safe JSON on HTTP ${status}`, async () => {
      const upstream = express();
      const body = JSON.stringify({
        organisation: '<script>alert(1)</script>',
        results: [{ DPA: { POSTCODE: 'E1 1AA', ADDRESS: 'Fixture address' } }],
      });
      const upstreamRequest = sinon.spy();
      upstream.get('/addresses', (req, res) => {
        upstreamRequest(req.query.postcode, req.get('authorization'), req.get('cookie'), req.get('x-xsrf-token'));
        res.status(status).type('html').send(body);
      });
      const upstreamUrl = await listen(upstream);
      sinon.stub(configuration, 'getConfigValue').returns(upstreamUrl);
      // Model the webapp's session-to-bearer boundary without a live IdAM dependency.
      const webappCookies = 'xui-webapp=fixture-session; XSRF-TOKEN=fixture-xsrf';
      const signedInCookies = accessTokenCookie ? `${webappCookies}; ${accessTokenCookie}` : webappCookies;
      const authorize = sinon.stub(auth, 'default').callsFake((req, res, next) => {
        if (req.get('cookie') !== signedInCookies) {
          res.sendStatus(401);
          return;
        }
        req.headers.Authorization = 'Bearer fixture-bearer';
        next();
      });

      const app = express();
      initProxy(app);
      const baseUrl = await listen(app);
      const url = `${baseUrl}/api/addresses?postcode=E1`;
      const anonymous = await fetch(url);
      expect(anonymous.status).to.equal(401);
      await anonymous.text();
      expect(upstreamRequest.called).to.be.false;

      const response = await fetch(url, { headers: { cookie: signedInCookies, 'x-xsrf-token': 'fixture-xsrf' } });

      expect(authorize.callCount).to.equal(2);
      expect(upstreamRequest.calledOnceWithExactly('E1', 'Bearer fixture-bearer', accessTokenCookie, undefined)).to.be.true;
      expect(response.status).to.equal(status);
      expect(response.headers.get('content-type')).to.equal('application/json; charset=utf-8');
      expect(response.headers.get('x-content-type-options')).to.equal('nosniff');
      expect(await response.text()).to.equal(body);
    });
  }
});
