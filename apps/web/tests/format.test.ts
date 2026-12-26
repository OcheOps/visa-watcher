import { describe, expect, it } from "vitest";
import { formatDate, monitorState, mrzLines, relativeTime, windowText } from "@/lib/format";

describe("formatDate", () => {
  it("formats ISO dates without timezone drift", () => {
    expect(formatDate("2027-02-03")).toBe("Wed 3 Feb 2027");
    expect(formatDate("2027-12-31")).toBe("Fri 31 Dec 2027");
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2027-01-01T12:00:00Z");
  it.each([
    ["2027-01-01T11:59:50Z", "just now"],
    ["2027-01-01T11:57:00Z", "3 minutes ago"],
    ["2027-01-01T12:05:00Z", "in 5 minutes"],
    ["2027-01-01T10:00:00Z", "2 hours ago"],
    ["2026-12-30T12:00:00Z", "2 days ago"]
  ])("%s → %s", (iso, want) => {
    expect(relativeTime(iso, now)).toBe(want);
  });
});

describe("mrzLines", () => {
  it("renders two 44-character lines", () => {
    const [a, b] = mrzLines({ provider: "tlscontact", centre: "Lagos", label: "UK visitor", earliest: null, latest: "2027-03-01", enabled: true });
    expect(a).toHaveLength(44);
    expect(b).toHaveLength(44);
    expect(a.startsWith("V<TLS<LAGOS<<UK<VISITOR")).toBe(true);
    expect(b).toContain("2027-03-01<<ON");
  });
});

describe("windowText / monitorState", () => {
  it("describes date windows plainly", () => {
    expect(windowText({ earliest: null, latest: null })).toBe("Any future date");
    expect(windowText({ earliest: null, latest: "2027-03-01" })).toBe("Before Mon 1 Mar 2027");
  });
  it("lets staleness override status", () => {
    expect(monitorState({ status: "no_slots", stale: true })).toBe("stale");
    expect(monitorState({ status: "no_slots", stale: false })).toBe("no_slots");
  });
});
