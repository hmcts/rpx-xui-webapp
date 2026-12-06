import type { NextFunction, Request, RequestHandler, Response } from 'express';
import * as log4jui from '../log4jui';
import { classifyRole, emitEvent, structuredEventsWanted } from './events';
import { TraceStore } from './traceContext';

const logger = log4jui.getLogger('inbound');

/** Route template for a finished request: the matched Express route when there is one, else a sanitised path. */
export function routeOf(req: Request): string {
  const matched = (req as any).route?.path;
  if (typeof matched === 'string') {
    return `${req.baseUrl || ''}${matched}`;
  }
  return `${req.baseUrl || ''}${req.path || ''}`;
}

export function errorCodeFor(res: Response, status: number): string | undefined {
  const explicit = res.locals?.errorCode;
  if (typeof explicit === 'string') {
    return explicit;
  }
  return status >= 400 ? `E_HTTP_${status}` : undefined;
}

/** Emits one http.inbound event per response. Registered after the trace context middleware. */
export const inboundEventMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  if (!structuredEventsWanted()) {
    next();
    return;
  }
  const started = process.hrtime.bigint();
  res.once('finish', () => {
    try {
      const store = res.locals?.traceStore as TraceStore | undefined;
      const status = res.statusCode;
      const roles = (req as any).session?.passport?.user?.userinfo?.roles;
      emitEvent(
        logger,
        'inbound',
        'http.inbound',
        {
          trace_id: store?.traceId,
          route: routeOf(req),
          method: req.method,
          status,
          duration_ms: Number(process.hrtime.bigint() - started) / 1e6,
          error_code: errorCodeFor(res, status),
          role: classifyRole(roles),
          jurisdiction: store?.jurisdiction,
        },
        status >= 500 ? 'error' : 'info'
      );
    } catch {
      // Observability must never affect the response.
    }
  });
  next();
};
