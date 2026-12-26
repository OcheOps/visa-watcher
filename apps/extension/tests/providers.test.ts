import { adapterFor } from "../src/providers";
import { readFixture } from "./helpers";

const VFS = "https://visa.vfsglobal.com/nga/en/gbr/book-appointment";
const TLS = "https://visas-uk.tlscontact.com/appointment/ngLOS2gb/12345678";
const US = "https://ais.usvisa-info.com/en-ng/niv/schedule/1234/appointment";

describe("adapterFor", () => {
  it.each([
    [VFS, "vfs"],
    [TLS, "tlscontact"],
    ["https://visas-de.tlscontact.com/visa/ng/ngABV2de/home", "tlscontact"],
    [US, "generic"]
  ])("%s → %s", (url, id) => {
    expect(adapterFor(new URL(url))?.id).toBe(id);
  });

  it("ignores lookalike domains", () => {
    expect(adapterFor(new URL("https://tlscontact.com.evil.example/"))).toBeUndefined();
    expect(adapterFor(new URL("https://eviltlscontact.com/"))).toBeUndefined();
  });
});

describe("VFS Global", () => {
  it("reads the earliest-slot banner", () => {
    expect(readFixture("vfs/earliest-slot.html", VFS)).toEqual({
      kind: "slots",
      slots: [{ provider: "vfs", centre: "Lagos - UK Visa Application Centre", date: "2027-03-14" }]
    });
  });

  it("reads enabled time slots from a calendar", () => {
    expect(readFixture("vfs/calendar.html", VFS)).toEqual({
      kind: "slots",
      slots: [
        { provider: "vfs", centre: "NGA→GBR", date: "2027-02-09", time: "10:00" },
        { provider: "vfs", centre: "NGA→GBR", date: "2027-02-10", time: "13:30" }
      ]
    });
  });

  it("recognises no slots", () => {
    expect(readFixture("vfs/no-slots.html", VFS)).toEqual({ kind: "no_slots" });
  });

  it("treats the login page as session expired, not blocked", () => {
    expect(readFixture("vfs/login.html", VFS)).toEqual({ kind: "session_expired" });
  });
});

describe("TLScontact", () => {
  it("reads available times under their dates, skipping disabled ones", () => {
    expect(readFixture("tlscontact/slots.html", TLS)).toEqual({
      kind: "slots",
      slots: [
        { provider: "tlscontact", centre: "Lagos", date: "2027-02-03", time: "08:15" },
        { provider: "tlscontact", centre: "Lagos", date: "2027-02-03", time: "11:45" },
        { provider: "tlscontact", centre: "Lagos", date: "2027-02-04", time: "09:30" }
      ]
    });
  });

  it("recognises no slots despite a curly apostrophe", () => {
    expect(readFixture("tlscontact/no-slots.html", TLS)).toEqual({ kind: "no_slots" });
  });

  it("reports a Cloudflare challenge as blocked", () => {
    expect(readFixture("tlscontact/cloudflare.html", TLS)).toEqual({ kind: "blocked" });
  });

  it("reports an expired session", () => {
    expect(readFixture("tlscontact/session-expired.html", TLS)).toEqual({ kind: "session_expired" });
  });

  it("does not mistake a non-booking page for availability", () => {
    expect(readFixture("tlscontact/dashboard.html", TLS)).toEqual({ kind: "unrecognized" });
  });
});

describe("real captures (logged out, 2026-12-26)", () => {
  // These are what headless Chrome got from the live portals. Real users can be served the same pages
  // when a portal rate-limits or bans their network, and must be told rather than silently paused.
  it("VFS JSON 403 bot block → blocked", () => {
    expect(readFixture("vfs/real-403-bot-block-20261226.html", "https://visa.vfsglobal.com/nga/en/gbr/login")).toEqual({ kind: "blocked" });
  });

  it("US portal nginx 403 → blocked", () => {
    expect(readFixture("generic/real-403-forbidden-20261226.html", "https://ais.usvisa-info.com/en-ng/niv/users/sign_in")).toEqual({ kind: "blocked" });
  });

  it("TLScontact Cloudflare 1005 ASN ban → blocked", () => {
    expect(readFixture("tlscontact/real-cloudflare-1005-20261226.html", "https://visas-de.tlscontact.com/")).toEqual({ kind: "blocked" });
  });

  it("a 404 page with background reCAPTCHA v3 is an error, not a CAPTCHA", () => {
    expect(readFixture("tlscontact/real-404-invisible-recaptcha-20261226.html", "https://www.tlscontact.com/en/uk-visa-complaints-refunds/")).toMatchObject({ kind: "error" });
  });
});

describe("CAPTCHA detection", () => {
  it("ignores invisible reCAPTCHA v3 on a booking page", () => {
    expect(readFixture("tlscontact/slots-with-invisible-recaptcha.html", TLS)).toMatchObject({ kind: "slots" });
  });

  it("ignores a hidden Turnstile widget", () => {
    expect(readFixture("vfs/turnstile-hidden.html", VFS)).toMatchObject({ kind: "slots" });
  });

  it("doesn't treat words containing booking terms as booking context", () => {
    const doc = new DOMParser().parseFromString("<body><p>We store information on your terminal. Scheduler-free zone.</p></body>", "text/html");
    expect(adapterFor(new URL(TLS))!.read(doc, new URL(TLS))).toEqual({ kind: "unrecognized" });
  });

  it("flags a visible reCAPTCHA checkbox", () => {
    expect(readFixture("vfs/visible-recaptcha.html", VFS)).toEqual({ kind: "blocked" });
  });
});

describe("US AIS (generic)", () => {
  it("recognises no appointments", () => {
    expect(readFixture("generic/us-no-appointments.html", US)).toEqual({ kind: "no_slots" });
  });

  it("flags a possible change when the message disappears", () => {
    expect(readFixture("generic/us-changed.html", US)).toEqual({ kind: "maybe_available" });
  });
});
