import * as log4js from 'log4js';
import { getConfigValue } from '../configuration';
import { FEATURE_TEST_TELEMETRY_ENABLED, LOG4_J_CONFIG, LOG_FORMAT, LOGGING } from '../configuration/references';
import { client } from './appInsights';
import { JUILogger } from './models';
import { withTracingUnsuppressed } from './telemetryContext';
import { configureTelemetry } from './telemetry/events';
import { withJsonLayout } from './telemetry/jsonLayout';
import { getTraceId } from './telemetry/traceContext';

// the longest category length we have currently
const maxCatLength = 14;

function readOptional<T>(key: string, fallback: T): T {
  try {
    return getConfigValue<T>(key) ?? fallback;
  } catch {
    return fallback;
  }
}

const jsonLogs = readOptional<string>(LOG_FORMAT, 'text') === 'json';
configureTelemetry({
  json: jsonLogs,
  testTelemetry: readOptional<boolean>(`feature.${FEATURE_TEST_TELEMETRY_ENABLED}`, false) === true,
});

// This is done to mimic log4js calls. The text layout stays the default; LOG_FORMAT=json switches it.
const log4jsConfig = getConfigValue<any>(LOG4_J_CONFIG);
log4js.configure(jsonLogs ? withJsonLayout(log4jsConfig) : log4jsConfig);

function withTrace(logger: log4js.Logger) {
  // log4js reads context synchronously inside the log call, so setting it per call is safe across requests.
  logger.addContext('traceId', getTraceId() ?? '-');
}

export function getLogger(category: string): JUILogger {
  const logger: log4js.Logger = log4js.getLogger(category);
  logger.level = getConfigValue(LOGGING) || 'off';

  const catFormatted = category.padStart(maxCatLength);
  logger.addContext('catFormatted', `${catFormatted} `);

  return {
    _logger: logger,
    debug,
    error,
    info,
    trackRequest,
    warn,
  };
}

function info(...messages: any[]) {
  withTrace(this._logger);
  this._logger.info(...messages);
}

function warn(...messages: any[]) {
  withTrace(this._logger);
  this._logger.warn(...messages);
}

function debug(...messages: any[]) {
  withTrace(this._logger);
  this._logger.debug(...messages);
}

function trackRequest(obj: any) {
  if (client) {
    try {
      withTracingUnsuppressed(() => client.trackRequest(obj));
    } catch (error) {
      this._logger.warn('Failed to track request telemetry', error);
    }
  }
}

function error(...messages: any[]) {
  withTrace(this._logger);
  this._logger.error(...messages);
}
