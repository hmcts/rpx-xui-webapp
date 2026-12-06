import * as log4js from 'log4js';
import { getTraceId } from './traceContext';
import { isStructuredEvent } from './events';

export const JSON_LAYOUT_TYPE = 'xuiJson';
/** Bucket for free-text log lines in JSON mode. Their text is deliberately not carried over. */
export const LEGACY_LOG_EVENT = 'app.log';

let registered = false;

export function formatJsonLine(loggingEvent: log4js.LoggingEvent): string {
  const first = loggingEvent.data?.[0];
  if (isStructuredEvent(first)) {
    return JSON.stringify(first);
  }
  const traceId = getTraceId();
  return JSON.stringify({
    ts: new Date(loggingEvent.startTime).toISOString(),
    level: String(loggingEvent.level?.levelStr ?? 'INFO').toLowerCase(),
    category: loggingEvent.categoryName,
    event: LEGACY_LOG_EVENT,
    ...(traceId ? { trace_id: traceId } : {}),
  });
}

export function registerJsonLayout(): void {
  if (!registered) {
    log4js.addLayout(JSON_LAYOUT_TYPE, () => formatJsonLine);
    registered = true;
  }
}

/** Returns a copy of the log4js config with every appender switched to the JSON layout. */
export function withJsonLayout<T extends { appenders?: Record<string, any> }>(config: T): T {
  registerJsonLayout();
  const appenders = Object.fromEntries(
    Object.entries(config.appenders ?? {}).map(([name, appender]) => [name, { ...appender, layout: { type: JSON_LAYOUT_TYPE } }])
  );
  return { ...config, appenders };
}
