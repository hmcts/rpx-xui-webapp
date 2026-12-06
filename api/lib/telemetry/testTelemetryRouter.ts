import { createHash, timingSafeEqual } from 'node:crypto';
import * as express from 'express';
import { getConfigValue, showFeature } from '../../configuration';
import { FEATURE_TEST_TELEMETRY_ENABLED, TEST_TELEMETRY_SECRET } from '../../configuration/references';
import { getEventsForTrace, isTestTelemetryEnabled } from './events';

export const TEST_TELEMETRY_SECRET_HEADER = 'x-test-telemetry-secret';
const TRACE_ID_QUERY = /^[\w.-]{8,64}$/;

/** Constant-time comparison; hashing first means unequal lengths do not leak through timing. */
export function secretsMatch(provided: unknown, expected: unknown): boolean {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected.length) {
    return false;
  }
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function enabled(): boolean {
  try {
    return showFeature(FEATURE_TEST_TELEMETRY_ENABLED) === true && isTestTelemetryEnabled();
  } catch {
    return false;
  }
}

export const router = express.Router();

router.get('/log-slice', (req, res) => {
  if (!enabled()) {
    // Indistinguishable from a route that does not exist.
    res.status(404).end();
    return;
  }
  let secret: string | undefined;
  try {
    secret = getConfigValue<string>(TEST_TELEMETRY_SECRET);
  } catch {
    secret = undefined;
  }
  if (!secretsMatch(req.headers[TEST_TELEMETRY_SECRET_HEADER], secret)) {
    res.status(401).json({ error: 'unauthorised' });
    return;
  }
  const traceId = req.query.trace_id;
  if (typeof traceId !== 'string' || !TRACE_ID_QUERY.test(traceId)) {
    res.status(400).json({ error: 'trace_id is required' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ trace_id: traceId, events: getEventsForTrace(traceId) });
});

export default router;
