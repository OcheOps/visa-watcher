# Visa Watcher

Visa appointment monitoring for applicants who are tired of refreshing booking portals all day.
Initial focus: Nigeria / West Africa, UK and Schengen applications (VFS Global, TLScontact), with the US portal supported at a basic level.

Visa Watcher runs inside **your own logged-in browser**. Portal credentials and cookies never leave it.
It is **alerting only**: it never books, cancels or reschedules, and never tries to get past CAPTCHAs or bot checks.

## Status

| Part | State |
|---|---|
| `apps/extension` — Chrome extension (MV3, TypeScript) | ✅ Working: provider adapters, watchlists, per-slot dedup, session/CAPTCHA/failure alerts, backoff, tests |
| `services/api`, `services/watcher`, `services/notifier` — Go backend | ✅ Working: accounts, watchlists, readings, server-side dedup, email + Telegram delivery, stale-browser alerts |
| `apps/web` — Next.js dashboard | ✅ Working: sign up/in, live portal status, watchlists, alert history with delivery status, channels, devices |
| Docker / Terraform / ECS / observability | ⏳ Not started (Phase 4) |

See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan and open blockers.

## Backend quick start

```bash
cp .env.example .env     # optional: add a Telegram bot token
make up                  # postgres, redis, mailpit, api, watcher, notifier
curl localhost:8080/readyz
```

- Dashboard: http://localhost:3000
- API: http://localhost:8080 — see [docs/api.md](docs/api.md)
- Captured emails: http://localhost:8025 (Mailpit)
- Tests: `make test` (unit) or `make test-integration` (needs Docker)

Then sign in from the extension popup (server `http://localhost:8080`).

### How the pieces fit

```
extension ──POST /v1/readings──▶ api ──(tx: readings, seen_slots, alerts, deliveries)──▶ Postgres
                                  │
                                  └─XADD delivery ids─▶ Redis stream ─▶ notifier ─▶ email / Telegram
watcher ── every minute: monitors past next_check_at ─▶ monitor_stale alert ─▶ same path
```

- Postgres is the source of truth. Redis only speeds up delivery. If a queue message is lost, the notifier's 15-second sweep still finds the delivery.
- Each delivery is claimed with a lease (`UPDATE … RETURNING`), so two notifiers can't send the same alert.
  Delivery is at-least-once: a crash between "sent" and "marked sent" can repeat one message.
- Readings from one user are serialised with an advisory lock, so two tabs can't both make the same slot "new".
- Only slot data leaves the browser. Portal cookies and credentials never do.

## Extension quick start

```bash
cd apps/extension
npm install
npm test        # unit + fixture tests
npm run build   # outputs dist/
```

Then in Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** → select `apps/extension/dist`.

1. Log in to a supported portal and open its appointment page. Leave the tab open.
2. Optionally add a watch in the toolbar popup (provider, centre, date window, deadline).
   Set the deadline to your current appointment date to only hear about earlier ones.
3. The extension re-reads the page whenever it changes and reloads it on a timer (default 5 min).

### Supported portals

| Portal | Adapter | What it can read |
|---|---|---|
| VFS Global (`visa.vfsglobal.com`) | `vfs` | "Earliest available slot for X is : DD-MM-YYYY" banner; enabled time slots under date headings; no-slots message |
| TLScontact (`*.tlscontact.com`) | `tlscontact` | Enabled time slots grouped by date; centre from page label or URL code; no-slots message |
| US AIS (`ais.usvisa-info.com`) | `generic` | No-slots message vs. "something changed" (no date parsing yet) |

All adapters also detect login pages / expired sessions, CAPTCHA and bot-check pages, and error pages.

⚠️ Adapters are currently validated against **synthetic fixtures** only. See
[apps/extension/tests/fixtures/README.md](apps/extension/tests/fixtures/README.md) for how to add real captures.

### How a check is classified

| Reading | Meaning | Alert | Auto-refresh |
|---|---|---|---|
| `slots` | Dates (and times) read from the page | For each slot not seen in the last 6 h that matches a watch | ✅ |
| `no_slots` | Provider's "no appointments" message | — | ✅ |
| `maybe_available` | No-slots message gone, dates not readable | Once, on change | ✅ |
| `session_expired` | Login form or session-expired message | Once, on change | ⏸ until you log in |
| `blocked` | CAPTCHA / bot check / rate limit | Once, on change | ⏸ until you clear it |
| `error` | Error page or no response after reload | After 3 in a row | ✅ with exponential backoff (max 1 h) |
| `unrecognized` | Not a booking page | — | ⏸ |

## Layout

```
apps/web/            Next.js dashboard (see apps/web/README.md)
apps/extension/
  public/            manifest.json, popup.html, icons (copied into dist/)
  src/core/          pure logic: dates, watchlist, dedup, backoff, engine
  src/providers/     one adapter per portal + shared detectors
  src/background.ts  scheduling, storage, notifications
  src/content.ts     runs the matching adapter on the page
  src/popup.ts       status, watches, settings
  tests/             vitest + HTML fixtures
internal/            Go: detection, store (SQL), httpapi, notifications, queue, auth
services/            Go entry points: api, watcher, notifier
migrations/          SQL schema (applied by the api on start)
docs/                ROADMAP.md, api.md
```
