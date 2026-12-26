# Fixtures

**These are synthetic pages**, written to match the wording and layout the adapters expect
(e.g. VFS's "Earliest available slot for … is : DD-MM-YYYY" banner, TLScontact's time-slot grid).
They test the detection logic, not the real portals.

They must be replaced or joined by real captures before relying on an adapter. To capture:

1. Log in to the portal and open the appointment page.
2. Chrome → `Ctrl+S` → "Webpage, HTML only" (or DevTools → Elements → copy `<html>` outer HTML).
3. **Remove personal data**: names, passport numbers, emails, phone numbers, reference numbers, cookies/tokens in inline scripts.
4. Save as `fixtures/<provider>/<state>-real-YYYYMMDD.html` and add a case to `providers.test.ts`.

Capture each of: slots available, no slots, logged out / session expired, CAPTCHA page.
