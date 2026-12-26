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

## Phase 2 — Backend (next)

- [ ] `services/api` (Go, REST): auth, users, watchlists, alert history; Postgres migrations
- [ ] Extension → API: register device, sync watchlists, post readings (slots only, never cookies)
- [ ] `services/notifier`: idempotent delivery to Telegram Bot API and email (SES), keyed by slot
- [ ] Redis for notification queue and idempotency keys
- [ ] Structured audit log of readings and alerts
- [ ] Tenant isolation tests
- [ ] Docker Compose for local dev

## Phase 3 — Dashboard

- [ ] `apps/web` (Next.js, Tailwind, shadcn/ui): sign up/login, watchlists, monitoring status, alert history

## Phase 4 — Ship

- [ ] Terraform for ECS Fargate, RDS, ElastiCache
- [ ] GitHub Actions deploy pipeline
- [ ] Prometheus metrics + Grafana dashboards
- [ ] Chrome Web Store listing

## Blockers / open questions

1. **No real portal captures.** All adapters are tested against synthetic pages. Needed, per portal, with personal data removed:
   slots available, no slots, logged out, CAPTCHA. Until then the VFS banner wording, TLScontact slot markup and
   centre extraction are informed guesses. See `apps/extension/tests/fixtures/README.md`.
2. **Provider terms.** Confirm each provider's terms on automated page checking before testing against live portals
   at short intervals. Default 5-minute interval is deliberately conservative.
3. **US AIS dates.** The generic adapter can't read dates. A dedicated adapter needs real captures of the
   reschedule page.
4. **UK provider in Nigeria.** Confirm whether UK applications from Lagos/Abuja currently go through TLScontact or VFS, and the exact hostnames.
5. **Repo name.** Repo is still `visawatch-extension`; consider renaming to `visa-watcher` now that it's a monorepo.
