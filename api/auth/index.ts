import { AUTH, AuthOptions, SessionMetadata, oauth2, oidc, xuiNode } from '@hmcts/rpx-xui-node-lib';
import { CookieOptions, NextFunction, Response } from 'express';
import * as moment from 'moment-timezone';
import { authenticationReadinessMiddleware, isStrategyReady, prepareAuthentication } from './startup';
import { getConfigValue, showFeature } from '../configuration';
import {
  COOKIES_TOKEN,
  COOKIES_USER_ID,
  FEATURE_OIDC_ENABLED,
  FEATURE_REDIS_ENABLED,
  FEATURE_SECURE_COOKIE_ENABLED,
  IDAM_SECRET,
  LOGIN_ROLE_MATCHER,
  MICROSERVICE,
  NOW,
  REDIS_CLOUD_URL,
  REDIS_KEY_PREFIX,
  REDIS_TTL,
  S2S_SECRET,
  SERVICES_IDAM_API_URL,
  SERVICES_IDAM_CLIENT_ID,
  SERVICES_IDAM_ISS_URL,
  SERVICES_IDAM_LOGIN_URL,
  SERVICES_IDAM_OAUTH_CALLBACK_URL,
  SERVICE_S2S_PATH,
  SESSION_SECRET,
  SYSTEM_USER_NAME,
  SYSTEM_USER_PASSWORD,
} from '../configuration/references';
import { client } from '../lib/appInsights';
import * as log4jui from '../lib/log4jui';
import { EnhancedRequest } from '../lib/models';

const logger = log4jui.getLogger('auth');
const POST_AUTH_ROLE_DENIED_EVENT = 'ManageCasePostAuthRoleDenied';

interface AccessDeniedDetails {
  allowRolesRegex?: string;
  roles?: string[];
  userinfo?: {
    roleCategory?: string;
    roles?: string[];
  };
}

const getUserRoles = (details?: AccessDeniedDetails): string[] => details?.roles || details?.userinfo?.roles || [];

const isCitizenUser = (details?: AccessDeniedDetails): boolean => {
  const roleCategory = details?.userinfo?.roleCategory?.toLowerCase();
  const roles = getUserRoles(details);

  return roleCategory === 'citizen' || roles.some((role) => role.toLowerCase() === 'citizen');
};

export const successCallback = (req: EnhancedRequest, res: Response, next: NextFunction) => {
  const { user } = req.session.passport;
  const { userinfo } = user;
  const { accessToken } = user.tokenset;
  const cookieToken = getConfigValue(COOKIES_TOKEN);
  const cookieUserId = getConfigValue(COOKIES_USER_ID);
  const cookieOptions: CookieOptions = {
    sameSite: 'strict',
    httpOnly: true,
    secure: showFeature(FEATURE_SECURE_COOKIE_ENABLED),
  };

  logger.info('Setting session and cookies');

  res.cookie(cookieUserId, userinfo.uid, cookieOptions);
  res.cookie(cookieToken, accessToken, cookieOptions);

  if (!req.isRefresh) {
    return res.redirect('/');
  }
  next();
};

export const failureCallback = (req: EnhancedRequest, res: Response) => {
  const errorMsg = `Auth Error: ${res.locals.message}`;

  logger.warn(errorMsg);

  if (client) {
    client.trackEvent({ name: errorMsg });
  }
};

export const accessDeniedCallback = (
  _req: EnhancedRequest,
  _res: Response,
  _next: NextFunction,
  details?: AccessDeniedDetails
) => {
  const requiredRoleMatcher = details?.allowRolesRegex || '';

  logger.warn(`Post-auth role denied: user has no role matching ${requiredRoleMatcher}`);

  if (client) {
    client.trackEvent({
      name: POST_AUTH_ROLE_DENIED_EVENT,
      properties: {
        isCitizen: isCitizenUser(details),
        requiredRoleMatcher,
        roles: getUserRoles(details).join(','),
      },
    });
  }
};

xuiNode.on(AUTH.EVENT.AUTHENTICATE_SUCCESS, successCallback);
xuiNode.on(AUTH.EVENT.AUTHENTICATE_FAILURE, failureCallback);
xuiNode.on(AUTH.EVENT.AUTHENTICATE_ACCESS_DENIED, accessDeniedCallback);

export const isAuthenticationReady = (): boolean => isStrategyReady(showFeature(FEATURE_OIDC_ENABLED) ? oidc : oauth2);

export const requireAuthenticationReady = authenticationReadinessMiddleware(isAuthenticationReady);

export const getXuiNodeMiddleware = () => {
  const idamWebUrl = getConfigValue(SERVICES_IDAM_LOGIN_URL);
  const authorizationUrl = `${idamWebUrl}/login`;
  const secret = getConfigValue(IDAM_SECRET);
  const idamClient = getConfigValue(SERVICES_IDAM_CLIENT_ID);
  const issuerUrl = getConfigValue(SERVICES_IDAM_ISS_URL);
  const idamApiPath = getConfigValue(SERVICES_IDAM_API_URL);
  const s2sSecret = getConfigValue(S2S_SECRET);
  const tokenUrl = `${getConfigValue(SERVICES_IDAM_API_URL)}/oauth2/token`;
  const userName = getConfigValue(SYSTEM_USER_NAME);
  const password = getConfigValue(SYSTEM_USER_PASSWORD);

  const routeCredential = {
    password,
    routes: [
      '/workallocation/caseworker',
      '/api/role-access/roles/getJudicialUsers',
      '/workallocation/getJudicialUsers',
      '/workallocation/caseworker/getUsersByServiceName',
      '/workallocation/caseworker/getUsersByIdamIds',
      '/workallocation/caseworker/getUserByIdamId',
      '/api/prd/judicial/searchJudicialUserByPersonalCodes',
      '/api/prd/judicial/searchJudicialUserByIdamId',
    ],
    scope: 'openid profile roles manage-user create-user search-user',
    userName,
  };

  //TODO: we can move these out into proper config at some point to tidy up even further
  // EXUI-3967 - above needs to be looked at further as unclear on best approach at this time
  const options: AuthOptions = {
    allowRolesRegex: getConfigValue(LOGIN_ROLE_MATCHER),
    authorizationURL: authorizationUrl,
    callbackURL: getConfigValue(SERVICES_IDAM_OAUTH_CALLBACK_URL),
    clientID: idamClient,
    clientSecret: secret,
    discoveryEndpoint: `${idamWebUrl}/o/.well-known/openid-configuration`,
    issuerURL: issuerUrl,
    logoutURL: idamApiPath,
    responseTypes: ['code'],
    routeCredential,
    scope: 'profile openid roles manage-user create-user search-user',
    sessionKey: 'xui-webapp',
    tokenEndpointAuthMethod: 'client_secret_post',
    tokenURL: tokenUrl,
    useRoutes: true,
    ssoLogoutURL: `${idamWebUrl}/o/endSession`,
  };

  const cookie = {
    httpOnly: true,
    sameSite: 'Lax',
    secure: showFeature(FEATURE_SECURE_COOKIE_ENABLED),
  };
  const baseStoreOptions: SessionMetadata = {
    cookie,
    getAuthenticatedSessionExpiry: (signedInAt) => moment.tz(signedInAt, 'Europe/London').add(1, 'day').startOf('day').valueOf(),
    name: 'xui-webapp',
    resave: false,
    saveUninitialized: false,
    secret: getConfigValue(SESSION_SECRET),
  };

  const redisStoreOptions = {
    redisStore: {
      ...baseStoreOptions,
      ...{
        redisStoreOptions: {
          redisCloudUrl: getConfigValue(REDIS_CLOUD_URL),
          redisKeyPrefix: getConfigValue(REDIS_KEY_PREFIX),
          redisTtl: getConfigValue(REDIS_TTL),
        },
      },
    },
  };

  const fileStoreOptions = {
    fileStore: {
      ...baseStoreOptions,
      ...{
        fileStoreOptions: {
          filePath: getConfigValue(NOW) ? '/tmp/sessions' : '.sessions',
        },
      },
    },
  };

  const nodeLibOptions = {
    auth: {
      s2s: {
        microservice: getConfigValue(MICROSERVICE),
        s2sEndpointUrl: `${getConfigValue(SERVICE_S2S_PATH)}/lease`,
        s2sSecret: s2sSecret.trim(),
      },
    },
    session: showFeature(FEATURE_REDIS_ENABLED) ? redisStoreOptions : fileStoreOptions,
  };

  const type = showFeature(FEATURE_OIDC_ENABLED) ? 'oidc' : 'oauth2';
  nodeLibOptions.auth[type] = options;
  logger._logger.info('Setting XuiNodeLib options');
  prepareAuthentication(type === 'oidc' ? oidc : oauth2, logger);
  return xuiNode.configure(nodeLibOptions);
};
