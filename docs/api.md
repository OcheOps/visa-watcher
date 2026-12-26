# API reference (v1)

All endpoints take and return JSON. Authenticated endpoints need `Authorization: Bearer <token>`.
Errors look like `{"error": {"code": "validation", "message": "…"}}`. Requests with unknown fields are rejected (400).

## Auth

| Method | Path | Notes |
|---|---|---|
| POST | `/v1/auth/register` | `{email, password, client?: "web"\|"extension", name?}` → 201 `{token, expires_at, user}`. Password 10–72 chars. 10/hour per IP. |
| POST | `/v1/auth/login` | Same body → 200. 20 per 15 min per IP, 10 per 15 min per email. |
| POST | `/v1/auth/logout` | Revokes the current token. 204. |
| GET | `/v1/me` | Current user and session. |
| GET | `/v1/sessions` | Active sessions (web and extension). |
| DELETE | `/v1/sessions/{id}` | Revoke a session, e.g. a lost laptop's extension. |

Web tokens last 30 days, extension tokens 180 days. Only a SHA-256 of each token is stored.

## Watchlists

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/watchlists` | |
| POST | `/v1/watchlists` | `{label, provider?: "any"\|"vfs"\|"tlscontact"\|"generic", centre?, earliest?, latest?, enabled?}`. Dates `YYYY-MM-DD`. Max 50. |
| GET / PUT / DELETE | `/v1/watchlists/{id}` | PUT replaces the whole watchlist. |

A slot qualifies if it matches any enabled watchlist. With none enabled, every future slot qualifies.

## Readings (extension sessions only)

`POST /v1/readings`

```json
{
  "client_reading_id": "uuid — makes retries idempotent",
  "provider": "vfs | tlscontact | generic",
  "url": "https://… (host must belong to the provider)",
  "status": "slots | no_slots | maybe_available | session_expired | blocked | error | unrecognized",
  "detail": "optional, e.g. error reason",
  "slots": [{"centre": "Lagos", "date": "2027-02-03", "time": "08:15"}],
  "observed_at": "RFC 3339, optional (accepted within the last 24 h)",
  "next_check_at": "RFC 3339, optional — when the extension will check again; drives stale detection"
}
```

→ 202 `{monitor_id, duplicate: false, alerts: ["slots"]}`, or 200 with `duplicate: true` for a retry. 600/hour per session.

## Monitors, alerts, channels

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/monitors` | One per (extension session, portal host): last status, next expected check, `stale`. |
| GET | `/v1/alerts?limit=50&before=<RFC3339>` | Newest first, each with per-channel delivery status. |
| GET | `/v1/channels` | Email (created at sign-up) and Telegram, plus `telegram_available`. |
| PATCH | `/v1/channels/{id}` | `{enabled}` |
| DELETE | `/v1/channels/{id}` | |
| POST | `/v1/channels/telegram/link` | → `{code, url, expires_at}`. Open `url` (t.me deep link) and press Start; valid 15 min. |

## Alert kinds

| Kind | Raised when |
|---|---|
| `slots` | A reading contains qualifying slots not seen in the last 6 hours |
| `maybe_available` | Status changes to `maybe_available` |
| `session_expired` / `blocked` | Status changes to one of these |
| `failing` | Third consecutive `error` reading |
| `monitor_stale` | No reading by `next_check_at` + 15 min while the monitor should be active (raised by the watcher) |

## Ops

`GET /healthz` (liveness), `GET /readyz` (database reachable). Each service serves Prometheus metrics on `:9090/metrics`.
