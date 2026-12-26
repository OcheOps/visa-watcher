# Fixtures

## Real captures (`real-*.html`)

Public, logged-out pages fetched once from the live portals on 2026-12-26 with headless Chrome, then stripped of
scripts/styles with IPs and tokens redacted. No portal offers a staging environment, so this is the closest we get
without an account. They cover the "something is in the way" states:

| File | What the portal served | Expected |
|---|---|---|
| `vfs/real-403-bot-block-*.html` | JSON `{"code":"403214"}` bot block | `blocked` |
| `generic/real-403-forbidden-*.html` | nginx 403 | `blocked` |
| `tlscontact/real-cloudflare-1005-*.html` | Cloudflare "Access denied" (ASN ban) | `blocked` |
| `tlscontact/real-404-invisible-recaptcha-*.html` | 404 page with background reCAPTCHA v3 and a cookie banner | `error` |

Bugs these found: invisible reCAPTCHA counted as a CAPTCHA (would have paused every check on sites that use it),
JSON/nginx 403s read as "not a booking page" (silent pause, no alert), and "termin" matching "terminal" (a 404 page
read as "slot may be available").

## Synthetic pages

**The rest are synthetic pages**, written to match the wording and layout the adapters expect
(e.g. VFS's "Earliest available slot for … is : DD-MM-YYYY" banner, TLScontact's time-slot grid).
They test the detection logic, not the real portals.

They must be replaced or joined by real captures before relying on an adapter. To capture:

1. Log in to the portal and open the appointment page.
2. Chrome → `Ctrl+S` → "Webpage, HTML only" (or DevTools → Elements → copy `<html>` outer HTML).
3. **Remove personal data**: names, passport numbers, emails, phone numbers, reference numbers, cookies/tokens in inline scripts.
4. Save as `fixtures/<provider>/<state>-real-YYYYMMDD.html` and add a case to `providers.test.ts`.

Capture each of: slots available, no slots, logged out / session expired, CAPTCHA page.
