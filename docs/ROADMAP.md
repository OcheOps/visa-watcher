# Roadmap

Tracks progress against the Visa Watcher product brief. Last updated 2026-12-26.

## Phase 1 — Extension core ✅

- [x] Restructure into monorepo layout (`apps/extension`)
- [x] TypeScript + esbuild build, vitest + jsdom tests, CI workflow
- [x] Provider adapter interface; adapters for VFS Global, TLScontact, generic (US AIS)
- [x] Date parsing (numeric day-first, EN/FR/DE month names)
- [x] Watchlists: provider, centre, date window, deadline
- [x] Per-slot dedup (re-alert if a slot vanishes for 6 h and returns)
- [x] Distinguish no slots / session expired / blocked / error / not a booking page
- [x] Session-expired and CAPTCHA alerts; no refresh while paused
- [x] Configurable interval, exponential backoff with jitter, skip the tab the user is looking at
- [x] Popup: per-tab status, watch editor, settings

## Phase 2 — Backend ✅

- [x] `services/api` (Go, stdlib router, pgx): register/login, opaque hashed tokens, sessions, watchlists, readings, monitors, alert history, channels
- [x] SQL migrations, applied on API start under an advisory lock
- [x] Server-side detection mirroring the extension engine (watch matching, per-slot dedup with 6 h reappearance, transition alerts)
- [x] Idempotent readings (`client_reading_id`) and alerts (`dedup_key`); per-user advisory lock
- [x] `services/notifier`: Redis stream consumer + DB sweep; claim-by-lease; exponential retry (8 attempts); permanent-error dead-lettering
- [x] Email over SMTP (Mailpit locally; SES SMTP in prod) and Telegram (deep-link `/start` linking via long polling)
- [x] `services/watcher`: "browser stopped reporting" alerts; retention cleanup
- [x] Redis rate limiting (fails open), audit log for auth/session/channel events, Prometheus metrics, JSON logs
- [x] Extension: sign in/create account, readings outbox with retry, server-backed watchlists, Telegram connect
- [x] Integration tests incl. tenant isolation; Docker Compose; backend CI with Postgres/Redis services

### Known limitations (Phase 2)

- No email verification or password reset yet. The email channel goes to the sign-up address unverified.
- Telegram linking uses `getUpdates` long polling: run **one** notifier replica with `TELEGRAM_BOT_TOKEN`, or switch to a webhook before scaling out.
- Delivery is at-least-once (see README).
- "Today" for past-slot filtering uses `DEFAULT_TIMEZONE` (Africa/Lagos), not the user's timezone.

## Phase 3 — Dashboard ✅

- [x] `apps/web` (Next.js 16, Tailwind v4, shadcn/ui), "travel document" visual design
- [x] Sign up / sign in with the API token in an httpOnly cookie; same-origin relay to the API (no token in page JS)
- [x] Overview: live portal status (30 s refresh) with plain-language explanations, latest alerts, getting-started steps
- [x] Watchlists: create/edit/pause/remove, date window + deadline, centre filter
- [x] Alerts: day-grouped history with slot details and per-channel delivery status, pagination
- [x] Settings: email toggle, Telegram connect (deep link + live wait), signed-in devices with remote sign-out
- [x] Security headers, unit tests for request guards/formatting, Docker image, Compose service, CI

## Phase 4 — Ship

- [ ] Terraform for ECS Fargate, RDS, ElastiCache
- [ ] GitHub Actions deploy pipeline
- [ ] Prometheus metrics + Grafana dashboards
- [ ] Chrome Web Store listing

## Blockers / open questions

1. **No real logged-in captures.** Logged-out real pages (403s, Cloudflare ban, 404) are now fixtures and found three bugs (see fixtures README). Slot pages are still synthetic. Needed, per portal, with personal data removed:
   slots available, no slots, logged out, CAPTCHA. Until then the VFS banner wording, TLScontact slot markup and
   centre extraction are informed guesses. See `apps/extension/tests/fixtures/README.md`.
2. **Provider terms.** Confirm each provider's terms on automated page checking before testing against live portals
   at short intervals. Default 5-minute interval is deliberately conservative.
3. **US AIS dates.** The generic adapter can't read dates. A dedicated adapter needs real captures of the
   reschedule page.
4. **UK provider in Nigeria.** `visas-uk.tlscontact.com` exists (TLScontact runs UK visa centres); confirm the Nigeria booking flow lives there. Both adapters stay enabled meanwhile.
5. **Extension distribution.** The dashboard's getting-started steps point at a local build; needs a Chrome Web Store listing (Phase 4).
