# Trace ids, structured logs and test telemetry

All of this is additive. With the defaults below the only visible change is an `x-trace-id` response header and the trace id in the text log line.

## Trace id

`api/lib/telemetry/traceContext.ts` is registered first in `api/application.ts`. For each request it:

1. accepts a valid W3C `traceparent` (`00-<32 hex>-<16 hex>-<2 hex>`; all-zero ids and malformed values are ignored), otherwise
2. accepts an `x-request-id` matching `[A-Za-z0-9._-]{8,64}`, otherwise
3. generates a 128-bit id.

The id is held in `AsyncLocalStorage` (`getTraceId()`), returned as `x-trace-id`, and written to the text log layout (`%X{traceId}`, `-` outside a request).

The outbound interceptor (`api/lib/interceptors.ts`) adds `traceparent` to calls whose host is one of the URLs under the `services` config section. Other hosts never receive it, and an existing `traceparent` is not overwritten.

## Structured events

Set `LOG_FORMAT=json` to write one JSON object per line instead of the text layout (default `text`).

| Field          | Notes                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ts`           | ISO 8601                                                                                                           |
| `level`        | `info`, `error`, ...                                                                                               |
| `category`     | log4js category                                                                                                    |
| `event`        | one of `http.inbound`, `http.outbound`, `auth.session`, `feature_flag.eval`, `error.unhandled`, `cache`, `startup` |
| `trace_id`     | see above                                                                                                          |
| `route`        | route template (`/api/cases/:id/events`), never the raw path or query                                              |
| `status`       | HTTP status                                                                                                        |
| `duration_ms`  |                                                                                                                    |
| `error_code`   | stable code: `E_HTTP_<status>` inbound, `E_UPSTREAM_<status>` outbound                                             |
| `role`         | coarse class only: `judicial`, `professional`, `citizen`, `caseworker`, `other`, `none`                            |
| `jurisdiction` | validated jurisdiction id when known                                                                               |

Outbound events also carry `service` (first host label), `method` and `retries` when the client reports one.

Only these fields can appear: `redact()` in `api/lib/telemetry/events.ts` drops everything else, so request or response bodies, headers, tokens, query strings, case ids, task ids and raw role names are never written. Free-text log lines still go through log4js; in JSON mode they are written as `event: "app.log"` with no message text.

`http.inbound`, `http.outbound` and `startup` are emitted today. The remaining event names are reserved for call sites to adopt through `emitEvent`.

Structured events are produced only when `LOG_FORMAT=json` or `TEST_TELEMETRY_ENABLED=true`.

## Test telemetry

| Variable                 | Default | Purpose                                                                                  |
| ------------------------ | ------- | ---------------------------------------------------------------------------------------- |
| `LOG_FORMAT`             | `text`  | `json` for the JSON layout                                                               |
| `TEST_TELEMETRY_ENABLED` | `false` | enables the server ring buffer, `GET /api/_test/log-slice` and the browser buffer        |
| `TEST_TELEMETRY_SECRET`  | empty   | shared secret for the log slice endpoint; with no secret the endpoint always answers 401 |

It must be `false` in production and in every deployed chart (`charts/xui-webapp/values.yaml` sets it explicitly).

**Server.** A 2,000 event in-memory ring buffer holds the redacted events. `GET /api/_test/log-slice?trace_id=<id>` with header `x-test-telemetry-secret: <secret>` returns `{ trace_id, events }` for that trace. It answers 404 with an empty body when disabled, 401 for a missing or wrong secret (constant-time comparison), 400 for a missing or malformed `trace_id`. It is mounted before the user session middleware because the caller is a test harness, not a user.

**Browser.** The Angular app asks `/api/configuration?configurationKey=testTelemetryEnabled`. Only when that is `true` does it expose `window.__xuiTelemetry` (`events()`, `clear()`), a 200 event buffer fed by route timing, error banners (`code` is a slug of the static banner title, long digit runs masked), the session timeout dialog, failed same-origin API calls (method, route template, status) and unhandled exceptions (error name only). Without the flag nothing is recorded and the global does not exist.
