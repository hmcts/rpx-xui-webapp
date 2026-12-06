import * as bodyParser from 'body-parser';
import * as compression from 'compression';
import * as cookieParser from 'cookie-parser';
import * as express from 'express';
import { existsSync, readFileSync } from 'fs';
import helmet from 'helmet';
import * as path from 'path';
import { csp, SECURITY_POLICY } from '@hmcts/rpx-xui-node-lib';
import amRoutes from './accessManagement/routes';
import { getXuiNodeMiddleware } from './auth';
import { getConfigValue, showFeature } from './configuration';
import {
  DYNATRACE_CDN,
  FEATURE_DYNATRACE_ENABLED,
  FEATURE_HELMET_ENABLED,
  FEATURE_COMPRESSION_ENABLED,
  HELMET,
  PROTOCOL,
  SESSION_SECRET,
} from './configuration/references';
import * as health from './health';
import * as log4jui from './lib/log4jui';
import { JUILogger } from './lib/models';
import { appInsights } from './lib/appInsights';
import * as tunnel from './lib/tunnel';
import csrf from '@dr.pogodin/csurf';
import openRoutes from './openRoutes';
import { initProxy } from './proxy.config';
import routes from './routes';
import workAllocationRouter from './workAllocation/routes';
import { idamCheck } from './idamCheck';
import { MC_CSP } from './interfaces/csp-config';
import { hearingsTelemetryCorrelation } from './lib/hearings-telemetry-correlation';
import { emitEvent } from './lib/telemetry/events';
import { inboundEventMiddleware } from './lib/telemetry/inbound';
import { default as testTelemetryRouter } from './lib/telemetry/testTelemetryRouter';
import { traceContextMiddleware } from './lib/telemetry/traceContext';

const PERMISSIONS_POLICY = 'geolocation=(), camera=(), microphone=()';

function resolveStaticRoot(): string {
  const buildRoot = path.join(__dirname, '..');
  const browserRoot = path.join(buildRoot, 'browser');
  return existsSync(browserRoot) ? browserRoot : buildRoot;
}

function loadIndexHtml(staticRoot: string): string {
  // production build output
  let p = path.join(staticRoot, 'index.html');
  if (!existsSync(p)) {
    // running from sources - use the template inside src/
    p = path.join(__dirname, '..', 'src', 'index.html');
  }
  return readFileSync(p, 'utf8');
}

const staticRoot = resolveStaticRoot();
const indexHtmlRaw = loadIndexHtml(staticRoot);

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function getDynatraceCdn(): string | null {
  if (!showFeature(FEATURE_DYNATRACE_ENABLED)) {
    return null;
  }

  return getConfigValue<string>(DYNATRACE_CDN)?.trim() || null;
}

function injectTemplateValues(html: string, nonce: string): string {
  return html.replaceAll('{{dynatraceCdn}}', escapeHtmlAttribute(getDynatraceCdn() ?? '')).replaceAll(/{{cspNonce}}/g, nonce);
}

export async function createApp() {
  const app = express();
  app.use(traceContextMiddleware);
  app.use(inboundEventMiddleware);
  app.use(hearingsTelemetryCorrelation);
  app.use(appInsights);

  const logger: JUILogger = log4jui.getLogger('Application');
  if (showFeature(FEATURE_HELMET_ENABLED)) {
    const helmetConfig = getConfigValue(HELMET);
    if (helmetConfig && typeof helmetConfig === 'object') {
      app.use(helmet(helmetConfig)); // use the configured rules
    } else {
      app.use(helmet()); // fall back to Helmet defaults
    }
    app.use(helmet.noSniff());
    app.use(helmet.frameguard({ action: 'deny' }));
    app.use(helmet.referrerPolicy({ policy: ['origin'] }));
    app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
    app.use(helmet.hidePoweredBy());
    app.use(helmet.hsts({ maxAge: 28800000 }));
    const cspMiddleware = csp({
      defaultCsp: SECURITY_POLICY,
      ...MC_CSP,
    }) as unknown as express.RequestHandler;
    app.use(cspMiddleware);
    app.use((req, res, next) => {
      res.setHeader('X-Robots-Tag', 'noindex');
      res.setHeader('Cache-Control', 'no-cache, no-store, max-age=0, must-revalidate, proxy-revalidate');
      res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
      next();
    });
    app.get('/robots.txt', (req, res) => {
      res.type('text/plain');
      res.send('User-agent: *\nDisallow: /');
    });
    app.get('/sitemap.xml', (req, res) => {
      res.type('text/xml');
      res.send('User-agent: *\nDisallow: /');
    });
    app.disable('x-powered-by');
    app.disable('X-Powered-By');
  }

  const cookieParserMiddleware = cookieParser(getConfigValue(SESSION_SECRET)) as unknown as express.RequestHandler;
  app.use(cookieParserMiddleware);

  if (showFeature(FEATURE_COMPRESSION_ENABLED)) {
    app.use(compression());
  }

  // TODO: remove tunnel and configurations
  // EXUI-3967 - the above ask requires further investigation and testing on production environments
  tunnel.init();
  /**
   * Add Reform Standard health checks.
   */
  health.addReformHealthCheck(app);

  // Answers 404 unless TEST_TELEMETRY_ENABLED is set; authenticated by its own shared secret, not a user session.
  app.use('/api/_test', testTelemetryRouter);

  const xuiNodeMiddleware = await getXuiNodeMiddleware();
  app.use(xuiNodeMiddleware as unknown as express.RequestHandler);

  // applyProxy needs to be used before bodyParser
  initProxy(app);

  app.use(bodyParser.json({ limit: '5mb' }));
  app.use(bodyParser.urlencoded({ limit: '5mb', extended: true }));

  app.use('/am', amRoutes);
  app.use('/api', routes);
  app.use('/external', openRoutes);
  app.use('/workallocation', workAllocationRouter);
  const csrfMiddleware = csrf({
    cookie: { key: 'XSRF-TOKEN', httpOnly: false, secure: true, path: '/' },
    ignoreMethods: ['GET'],
  }) as unknown as express.RequestHandler;
  app.use(csrfMiddleware);
  // Serve /index.html through the same nonce injector
  // This is to ensure that <MC URL>/index.html works with CSP
  app.get('/index.html', (req, res) => {
    const html = injectTemplateValues(indexHtmlRaw, res.locals.cspNonce as string);
    res.type('html').set('Cache-Control', 'no-store, max-age=0').send(html);
  });
  // runs for every incoming request in the order middleware are declared
  app.use(express.static(staticRoot, { index: false }));
  // Catch-all handler for every URL that the static middleware didn’t serve
  app.use('/{*splat}', (req, res) => {
    const html = injectTemplateValues(indexHtmlRaw, res.locals.cspNonce as string);
    res.type('html').set('Cache-Control', 'no-store, max-age=0').send(html);
  });

  logger.info(`Started up using ${getConfigValue(PROTOCOL)}`);
  emitEvent(logger, 'Application', 'startup', { outcome: 'ready' });

  new Promise(idamCheck).then(() => 'IDAM is up and running');

  return app;
}
