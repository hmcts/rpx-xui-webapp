import { expect } from 'chai';
import * as sinon from 'sinon';
import { xuiNode } from '@hmcts/rpx-xui-node-lib';
import * as configuration from '../configuration';
import { FEATURE_REDIS_ENABLED, NOW, REDIS_CLOUD_URL, REDIS_KEY_PREFIX, REDIS_TTL } from '../configuration/references';
import { getXuiNodeMiddleware } from './index';

describe('Auth session store selection', () => {
  let sandbox: sinon.SinonSandbox;
  let config: sinon.SinonStub;
  let feature: sinon.SinonStub;
  let configure: sinon.SinonStub;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
    config = sandbox.stub(configuration, 'getConfigValue').returns('test-value');
    config.withArgs(NOW).returns(false);
    feature = sandbox.stub(configuration, 'showFeature').returns(false);
    configure = sandbox.stub(xuiNode, 'configure').resolves([]);
  });

  afterEach(() => sandbox.restore());

  it('uses local file sessions instead of configured Redis sessions when Redis is disabled', async () => {
    // Store options are built before the Redis feature flag selects the session store.
    config.withArgs(REDIS_CLOUD_URL).returns('redis://test-only');
    config.withArgs(REDIS_KEY_PREFIX).returns('test-prefix');
    config.withArgs(REDIS_TTL).returns(3600);
    await getXuiNodeMiddleware();
    const options = configure.firstCall.args[0];
    expect(options.session.redisStore).to.equal(undefined);
    expect(options.session.fileStore.fileStoreOptions).to.deep.equal({ filePath: '.sessions' });
    expect(options.session.fileStore.cookie.httpOnly).to.equal(true);
    expect(options.session.fileStore.cookie.sameSite).to.equal('Lax');
    expect(options.session.fileStore.saveUninitialized).to.equal(false);
  });

  it('preserves the existing temporary file-store location when NOW is enabled', async () => {
    config.withArgs(NOW).returns(true);
    await getXuiNodeMiddleware();
    expect(configure.firstCall.args[0].session.fileStore.fileStoreOptions).to.deep.equal({ filePath: '/tmp/sessions' });
  });

  it('preserves configured Redis session options when Redis is enabled', async () => {
    feature.withArgs(FEATURE_REDIS_ENABLED).returns(true);
    config.withArgs(REDIS_CLOUD_URL).returns('redis://test-only');
    config.withArgs(REDIS_KEY_PREFIX).returns('test-prefix');
    config.withArgs(REDIS_TTL).returns(3600);
    await getXuiNodeMiddleware();
    const options = configure.firstCall.args[0];
    expect(options.session.fileStore).to.equal(undefined);
    expect(options.session.redisStore.redisStoreOptions).to.deep.equal({
      redisCloudUrl: 'redis://test-only',
      redisKeyPrefix: 'test-prefix',
      redisTtl: 3600,
    });
    expect(options.session.redisStore.cookie.httpOnly).to.equal(true);
    expect(options.session.redisStore.saveUninitialized).to.equal(false);
    const expiry = options.session.redisStore.getAuthenticatedSessionExpiry(Date.parse('2026-07-15T20:00:00Z'));
    expect(expiry).to.equal(Date.parse('2026-07-15T23:00:00Z'));
  });

  it('still fails clearly for a missing secret when Redis is explicitly enabled', () => {
    feature.withArgs(FEATURE_REDIS_ENABLED).returns(true);
    const original = new Error('Redis secret is not configured');
    config.withArgs(REDIS_CLOUD_URL).throws(original);
    expect(() => getXuiNodeMiddleware()).to.throw(original);
    expect(configure.called).to.equal(false);
  });

  describe('Manage Cases session expiry', () => {
    const cases = [
      { name: 'a winter login', signIn: '2026-01-15T20:00:00Z', expiry: '2026-01-16T00:00:00Z' },
      { name: 'a summer login', signIn: '2026-07-15T20:00:00Z', expiry: '2026-07-15T23:00:00Z' },
      { name: 'a login in the last millisecond of a UK day', signIn: '2026-07-15T22:59:59.999Z', expiry: '2026-07-15T23:00:00Z' },
      { name: 'a login at UK midnight', signIn: '2026-07-15T23:00:00Z', expiry: '2026-07-16T23:00:00Z' },
      { name: 'the spring clock change', signIn: '2026-03-29T00:00:00Z', expiry: '2026-03-29T23:00:00Z' },
      { name: 'the autumn clock change', signIn: '2026-10-24T23:00:00Z', expiry: '2026-10-26T00:00:00Z' },
    ];

    for (const { name, signIn, expiry } of cases) {
      it(`expires at the next UK midnight for ${name}`, async () => {
        await getXuiNodeMiddleware();
        const { getAuthenticatedSessionExpiry } = configure.firstCall.args[0].session.fileStore;
        expect(getAuthenticatedSessionExpiry(Date.parse(signIn))).to.equal(Date.parse(expiry));
      });
    }

    it('expires at UK midnight when the server is already on the next calendar day', async () => {
      const originalTimezone = process.env.TZ;
      const signedInAt = Date.parse('2026-07-15T22:30:00Z');

      try {
        process.env.TZ = 'Asia/Tokyo';
        expect(new Date(signedInAt).getTimezoneOffset()).to.equal(-9 * 60);
        expect(new Date(signedInAt).getDate()).to.equal(16);

        feature.withArgs(FEATURE_REDIS_ENABLED).returns(true);
        await getXuiNodeMiddleware();
        const { getAuthenticatedSessionExpiry } = configure.firstCall.args[0].session.redisStore;
        expect(getAuthenticatedSessionExpiry(signedInAt)).to.equal(Date.parse('2026-07-15T23:00:00Z'));
      } finally {
        if (originalTimezone === undefined) {
          delete process.env.TZ;
        } else {
          process.env.TZ = originalTimezone;
        }
      }
    });
  });
});
