import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const TRACE_RESPONSE_HEADER = 'x-trace-id';
export const TRACEPARENT_HEADER = 'traceparent';
export const REQUEST_ID_HEADER = 'x-request-id';

// version "00", 32 hex trace id, 16 hex parent id, 2 hex flags. Version "ff" is invalid per the W3C spec.
const TRACEPARENT_PATTERN = /^([\da-f]{2})-([\da-f]{32})-([\da-f]{16})-([\da-f]{2})$/;
const REQUEST_ID_PATTERN = /^[\w.-]{8,64}$/;
const ZERO_TRACE_ID = '0'.repeat(32);
const ZERO_SPAN_ID = '0'.repeat(16);

export interface ParsedTraceparent {
  version: string;
  traceId: string;
  parentId: string;
  flags: string;
}

export interface TraceStore {
  /** Identifier as presented to the caller and written to logs (32 hex when taken from traceparent). */
  traceId: string;
  /** Always a valid W3C trace id, used when propagating downstream. */
  w3cTraceId: string;
  /** Sampled flags to forward downstream. */
  flags: string;
  /** Coarse, non-identifying attributes added while the request is processed. */
  jurisdiction?: string;
}

const storage = new AsyncLocalStorage<TraceStore>();

/** Returns the parsed header, or undefined when it is missing or malformed. Never throws. */
export function parseTraceparent(value: unknown): ParsedTraceparent | undefined {
  if (typeof value !== 'string' || value.length !== 55) {
    return undefined;
  }
  const match = TRACEPARENT_PATTERN.exec(value.toLowerCase());
  if (!match) {
    return undefined;
  }
  const [, version, traceId, parentId, flags] = match;
  if (version === 'ff' || traceId === ZERO_TRACE_ID || parentId === ZERO_SPAN_ID) {
    return undefined;
  }
  // Only version 00 has a fixed length; future versions may add fields, which the length check above rejects.
  if (version !== '00') {
    return undefined;
  }
  return { version, traceId, parentId, flags };
}

export function generateTraceId(): string {
  return randomBytes(16).toString('hex');
}

export function generateSpanId(): string {
  return randomBytes(8).toString('hex');
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function resolveTraceStore(headers: Record<string, string | string[] | undefined>): TraceStore {
  const parsed = parseTraceparent(firstHeader(headers[TRACEPARENT_HEADER]));
  if (parsed) {
    return { traceId: parsed.traceId, w3cTraceId: parsed.traceId, flags: parsed.flags };
  }
  const requestId = firstHeader(headers[REQUEST_ID_HEADER]);
  if (typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)) {
    // A request id is not a W3C trace id, so derive a stable one for downstream propagation.
    const w3cTraceId = createHash('sha256').update(requestId).digest('hex').slice(0, 32);
    return { traceId: requestId, w3cTraceId, flags: '01' };
  }
  const generated = generateTraceId();
  return { traceId: generated, w3cTraceId: generated, flags: '01' };
}

export function getTraceStore(): TraceStore | undefined {
  return storage.getStore();
}

export function getTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}

export function runWithTrace<T>(store: TraceStore, fn: () => T): T {
  return storage.run(store, fn);
}

/** Builds a traceparent header for an outbound call within the current request, or undefined outside one. */
export function buildOutboundTraceparent(): string | undefined {
  const store = storage.getStore();
  return store ? `00-${store.w3cTraceId}-${generateSpanId()}-${store.flags}` : undefined;
}

export function setTraceJurisdiction(jurisdiction: string | undefined): void {
  const store = storage.getStore();
  if (store && jurisdiction && !store.jurisdiction) {
    store.jurisdiction = jurisdiction;
  }
}

export const traceContextMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const store = resolveTraceStore(req.headers);
  res.setHeader(TRACE_RESPONSE_HEADER, store.traceId);
  storage.run(store, () => {
    // Bind the response lifecycle so later listeners see the trace.
    (res as any).locals = (res as any).locals || {};
    res.locals.traceStore = store;
    next();
  });
};
