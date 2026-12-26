# Visa Watcher

Visa appointment monitoring for applicants who are tired of refreshing booking portals all day.
Initial focus: Nigeria / West Africa, UK and Schengen applications (VFS Global, TLScontact), with the US portal supported at a basic level.

Visa Watcher runs inside **your own logged-in browser**. Portal credentials and cookies never leave it.
It is **alerting only**: it never books, cancels or reschedules, and never tries to get past CAPTCHAs or bot checks.

## Status

| Part | State |
|---|---|
| `apps/extension` — Chrome extension (MV3, TypeScript) | ✅ Working: provider adapters, watchlists, per-slot dedup, session/CAPTCHA/failure alerts, backoff, tests |
| `services/api`, `services/watcher`, `services/notifier` — Go backend | ⏳ Not started (Phase 2) |
| `apps/web` — Next.js dashboard | ⏳ Not started (Phase 3) |
| Docker / Terraform / ECS / observability | ⏳ Not started (Phase 4) |

See [docs/ROADMAP.md](docs/ROADMAP.md) for the plan and open blockers.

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
apps/extension/
  public/            manifest.json, popup.html, icons (copied into dist/)
  src/core/          pure logic: dates, watchlist, dedup, backoff, engine
  src/providers/     one adapter per portal + shared detectors
  src/background.ts  scheduling, storage, notifications
  src/content.ts     runs the matching adapter on the page
  src/popup.ts       status, watches, settings
  tests/             vitest + HTML fixtures
docs/ROADMAP.md
```
