import { adapterFor } from "../src/providers";
import { readFixture } from "./helpers";

const VFS = "https://visa.vfsglobal.com/nga/en/gbr/book-appointment";
const TLS = "https://uk.tlscontact.com/appointment/ngLOS2gb/12345678";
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

describe("US AIS (generic)", () => {
  it("recognises no appointments", () => {
    expect(readFixture("generic/us-no-appointments.html", US)).toEqual({ kind: "no_slots" });
  });

  it("flags a possible change when the message disappears", () => {
    expect(readFixture("generic/us-changed.html", US)).toEqual({ kind: "maybe_available" });
  });
});
