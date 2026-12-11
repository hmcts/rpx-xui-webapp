import { xuiNode } from '@hmcts/rpx-xui-node-lib';
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as express from 'express';
import * as log4js from 'log4js';
import * as sinon from 'sinon';
import '../auth';
import { addReformHealthCheck } from './index';
import * as configuration from '../configuration';
import { FEATURE_OIDC_ENABLED } from '../configuration/references';

async function listen(listener: RequestListener): Promise<{ server: Server; url: string }> {
  const server = createServer(listener).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port };
}

describe('OIDC startup readiness', () => {
  it('keeps readiness available in OAuth2 mode', async () => {
    const sandbox = sinon.createSandbox();
    sandbox.stub(configuration, 'showFeature').callThrough().withArgs(FEATURE_OIDC_ENABLED).returns(false);
    const app = express();
    addReformHealthCheck(app);
    const webapp = await listen(app);

    try {
      const response = await fetch(webapp.url + '/health/readiness');
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: 'UP' });
    } finally {
      sandbox.restore();
      await new Promise<void>((resolve) => webapp.server.close(() => resolve()));
    }
  });

  it('stays unready during an IdAM outage and enables login after discovery recovers', async function () {
    this.timeout(40_000);
    const sandbox = sinon.createSandbox();
    sandbox.stub(configuration, 'showFeature').callThrough().withArgs(FEATURE_OIDC_ENABLED).returns(true);
    const warnings = sandbox.spy(Object.getPrototypeOf(log4js.getLogger('auth')), 'warn');
    const startupWarnings = () =>
      warnings.args.filter(([message]) => message === 'OIDC strategy initialisation failed; retrying');
    const sessions = await mkdtemp(join(tmpdir(), 'xui-oidc-test-'));
    let discoveryRequests = 0;
    let stalledConnectionClosed = false;

    const idam = await listen((_req, res) => {
      discoveryRequests++;
      if (discoveryRequests === 1) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'temporarily_unavailable', error_description: 'sensitive-response-fixture' }));
        return;
      }
      if (discoveryRequests === 2) {
        res.once('close', () => {
          stalledConnectionClosed = true;
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write('{');
        return;
      }

      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          issuer: idam.url,
          authorization_endpoint: idam.url + '/authorize',
          token_endpoint: idam.url + '/token',
          jwks_uri: idam.url + '/jwks',
          token_endpoint_auth_methods_supported: ['client_secret_post'],
        })
      );
    });
    const app = express();
    addReformHealthCheck(app);
    const webapp = await listen(app);

    try {
      const readiness = () => fetch(webapp.url + '/health/readiness');
      assert.equal((await readiness()).status, 500, 'OIDC must be registered before readiness succeeds');

      app.use(
        xuiNode.configure({
          auth: {
            oidc: {
              authorizationURL: idam.url + '/authorize',
              tokenURL: idam.url + '/token',
              clientID: 'local-readiness-test',
              clientSecret: 'local-test-value',
              callbackURL: '/oauth2/callback',
              logoutURL: idam.url + '/logout',
              scope: 'openid',
              useRoutes: true,
              sessionKey: 'local-readiness-test',
              discoveryEndpoint: idam.url + '/.well-known/openid-configuration',
              issuerURL: idam.url,
              responseTypes: ['code'],
              tokenEndpointAuthMethod: 'client_secret_post',
            },
          },
          session: {
            fileStore: {
              cookie: { httpOnly: true, secure: false },
              name: 'local-readiness-test',
              secret: 'local-session-test-value',
              resave: false,
              saveUninitialized: false,
              fileStoreOptions: { filePath: sessions },
            },
          },
        }) as unknown as express.RequestHandler
      );

      const deadline = Date.now() + 32_000;
      while (discoveryRequests < 2 && Date.now() < deadline) {
        await delay(50);
      }
      assert.ok(discoveryRequests >= 2, 'XUI must retry discovery after IdAM returns 503');
      assert.deepEqual(startupWarnings(), [
        ['OIDC strategy initialisation failed; retrying', { reason: 'http-error', status: 503 }],
      ]);
      assert.equal((await readiness()).status, 500);
      assert.equal((await fetch(webapp.url + '/health/liveness')).status, 200);

      while (discoveryRequests < 3 && Date.now() < deadline) {
        await delay(100);
      }
      assert.ok(discoveryRequests >= 3, 'XUI must retry after IdAM stalls mid-response');
      assert.ok(stalledConnectionClosed, 'XUI must close the stalled connection');
      assert.deepEqual(startupWarnings(), [
        ['OIDC strategy initialisation failed; retrying', { reason: 'http-error', status: 503 }],
        ['OIDC strategy initialisation failed; retrying', { reason: 'discovery-timeout' }],
      ]);

      let status = (await readiness()).status;
      while (status !== 200 && Date.now() < deadline) {
        await delay(100);
        status = (await readiness()).status;
      }
      assert.equal(status, 200);

      const login = await fetch(webapp.url + '/auth/login', { redirect: 'manual' });
      assert.equal(login.status, 302);
      assert.equal(new URL(login.headers.get('location')!).pathname, '/authorize');
    } finally {
      sandbox.restore();
      await Promise.all(
        [webapp.server, idam.server].map(
          (server) =>
            new Promise<void>((resolve) => {
              server.close(() => resolve());
              server.closeAllConnections();
            })
        )
      );
      await rm(sessions, { recursive: true, force: true });
    }
  });
});
