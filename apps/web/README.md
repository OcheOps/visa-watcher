# Visa Watcher dashboard

Next.js 16 (App Router), Tailwind v4, shadcn/ui. Manage watchlists, see live portal status, alert history and notification channels.

```bash
npm install
API_URL=http://localhost:8080 npm run dev   # needs the Go API (make up at the repo root)
npm test && npm run typecheck && npm run lint
```

## How auth works

The browser never holds the API token. `POST /api/session` signs in against the Go API and stores the token in an
httpOnly, SameSite=Lax cookie. Client components call `/api/v1/*`, a relay route that attaches the token and forwards
to the API (`src/app/api/v1/[...path]/route.ts`). State-changing requests must be same-origin; auth and extension-only
endpoints aren't relayed. `src/proxy.ts` only does optimistic redirects; the API authorizes every request.

The relay forwards the browser's IP (rightmost `X-Forwarded-For`) so the API's per-IP rate limits still work: run the
API with `TRUST_PROXY=true` and put the dashboard behind a proxy/load balancer that sets `X-Forwarded-For`.

## Design

"Travel document": warm passport paper, deep green ink, a faint guilloché security print, rubber-stamp statuses
(`components/stamp.tsx`) and a passport-style machine-readable strip per watchlist (`components/mrz.tsx`).
Fonts: Instrument Serif (display), Public Sans (body), JetBrains Mono (dates, codes).
