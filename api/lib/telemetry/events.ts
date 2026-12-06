import { getTraceId, getTraceStore } from './traceContext';
import { RingBuffer } from './ringBuffer';

/** The complete, closed set of structured events. */
export const LOG_EVENTS = [
  'http.inbound',
  'http.outbound',
  'auth.session',
  'feature_flag.eval',
  'error.unhandled',
  'cache',
  'startup',
] as const;
export type LogEvent = (typeof LOG_EVENTS)[number];

export const RING_BUFFER_CAPACITY = 2000;

/**
 * The only fields an event may carry. Anything else passed to emit is dropped, which is what keeps
 * bodies, tokens, headers, query strings and case identifiers out of structured output.
 */
export interface StructuredEvent {
  ts: string;
  level: string;
  category: string;
  event: LogEvent;
  trace_id?: string;
  route?: string;
  method?: string;
  service?: string;
  status?: number;
  duration_ms?: number;
  error_code?: string;
  retries?: number;
  role?: string;
  jurisdiction?: string;
  outcome?: string;
}

export type EventFields = Partial<Omit<StructuredEvent, 'ts' | 'level' | 'category' | 'event'>>;

const SAFE_TOKEN = /^[\w.:-]{1,64}$/;
const SAFE_JURISDICTION = /^[A-Za-z\d_-]{1,40}$/;
const SAFE_ROUTE = /^[\w/:.{}*+-]{1,200}$/;

let jsonLogsEnabled = false;
let telemetryEnabled = false;
let buffer = new RingBuffer<StructuredEvent>(RING_BUFFER_CAPACITY);

export function configureTelemetry(options: { json?: boolean; testTelemetry?: boolean; capacity?: number }): void {
  jsonLogsEnabled = !!options.json;
  telemetryEnabled = !!options.testTelemetry;
  buffer = new RingBuffer<StructuredEvent>(options.capacity ?? RING_BUFFER_CAPACITY);
}

export const isJsonLogging = (): boolean => jsonLogsEnabled;
export const isTestTelemetryEnabled = (): boolean => telemetryEnabled;
/** Structured events are only produced when something will consume them. */
export const structuredEventsWanted = (): boolean => jsonLogsEnabled || telemetryEnabled;

function token(value: unknown): string | undefined {
  return typeof value === 'string' && SAFE_TOKEN.test(value) ? value : undefined;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined;
}

export function sanitiseJurisdiction(value: unknown): string | undefined {
  return typeof value === 'string' && SAFE_JURISDICTION.test(value) ? value.toUpperCase() : undefined;
}

/** Replaces identifier-looking path segments so a route is always a template, never a raw path. */
export function toRouteTemplate(path: string | undefined): string {
  if (!path) {
    return 'unknown';
  }
  const pathOnly = path.split(/[?#]/)[0];
  const segments = pathOnly.split('/').map((segment) => {
    if (!segment || segment.startsWith(':') || segment.includes('*')) {
      return segment;
    }
    // numeric ids (including 16-digit case references), uuids, long hex/opaque tokens, anything mixing digits and letters
    if (/^\d+$/.test(segment) || /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(segment)) {
      return ':id';
    }
    if (/^[\w-]{20,}$/.test(segment) || (/\d/.test(segment) && /[a-z]/i.test(segment) && segment.length > 8)) {
      return ':id';
    }
    return segment;
  });
  const template = segments.slice(0, 12).join('/');
  return SAFE_ROUTE.test(template) ? template : 'unknown';
}

/** Coarse role class. Raw role names are never emitted. */
export function classifyRole(roles: unknown): string {
  const list = Array.isArray(roles) ? roles.filter((r): r is string => typeof r === 'string').map((r) => r.toLowerCase()) : [];
  if (!list.length) {
    return 'none';
  }
  if (list.some((r) => r.includes('judiciary') || r.includes('judge') || r.startsWith('judicial'))) {
    return 'judicial';
  }
  if (list.some((r) => r.startsWith('pui-') || r.includes('solicitor') || r.includes('organisation'))) {
    return 'professional';
  }
  if (list.some((r) => r.includes('citizen') || r === 'letter-holder')) {
    return 'citizen';
  }
  if (list.some((r) => r.includes('caseworker'))) {
    return 'caseworker';
  }
  return 'other';
}

export function redact(
  category: string,
  event: LogEvent,
  level: string,
  fields: EventFields,
  now: Date = new Date()
): StructuredEvent {
  const store = getTraceStore();
  const out: StructuredEvent = {
    ts: now.toISOString(),
    level: token(level) ?? 'info',
    category: token(category) ?? 'unknown',
    event,
  };
  const traceId = token(fields.trace_id) ?? getTraceId();
  if (traceId) out.trace_id = traceId;
  if (fields.route !== undefined) out.route = toRouteTemplate(fields.route);
  const method = token(fields.method);
  if (method) out.method = method.toUpperCase();
  const service = token(fields.service);
  if (service) out.service = service;
  const status = finite(fields.status);
  if (status !== undefined) out.status = status;
  const duration = finite(fields.duration_ms);
  if (duration !== undefined) out.duration_ms = duration;
  const errorCode = token(fields.error_code);
  if (errorCode) out.error_code = errorCode;
  const retries = finite(fields.retries);
  if (retries !== undefined) out.retries = retries;
  const role = token(fields.role);
  if (role) out.role = role;
  const jurisdiction = sanitiseJurisdiction(fields.jurisdiction ?? store?.jurisdiction);
  if (jurisdiction) out.jurisdiction = jurisdiction;
  const outcome = token(fields.outcome);
  if (outcome) out.outcome = outcome;
  return out;
}

export interface EventSink {
  info(...messages: any[]): void;
  error(...messages: any[]): void;
}

/**
 * Builds the redacted event, records it for the test telemetry slice and, when JSON logging is on,
 * writes it as the log message for the JSON layout to serialise. Does nothing when neither is enabled.
 */
export function emitEvent(
  sink: EventSink,
  category: string,
  event: LogEvent,
  fields: EventFields = {},
  level: 'info' | 'error' = 'info'
): StructuredEvent | undefined {
  if (!structuredEventsWanted()) {
    return undefined;
  }
  const structured = redact(category, event, level, fields);
  if (telemetryEnabled) {
    buffer.push(structured);
  }
  if (jsonLogsEnabled) {
    sink[level](structured);
  }
  return structured;
}

export function getEventsForTrace(traceId: string): StructuredEvent[] {
  return buffer.toArray().filter((event) => event.trace_id === traceId);
}

export function getBufferSize(): number {
  return buffer.size;
}

export function isStructuredEvent(value: unknown): value is StructuredEvent {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as any).event === 'string' &&
    (LOG_EVENTS as readonly string[]).includes((value as any).event) &&
    typeof (value as any).ts === 'string'
  );
}
