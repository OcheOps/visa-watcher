import type { Slot, Watch } from "../src/core/types";
import { matchesWatch, qualifyingSlots } from "../src/core/watchlist";

const slot = (date: string, centre = "Lagos - UK Visa Application Centre", provider: Slot["provider"] = "vfs"): Slot => ({ provider, centre, date });
const watch = (w: Partial<Watch>): Watch => ({ id: "w", label: "W", provider: "any", enabled: true, ...w });
const today = "2027-01-01";

describe("matchesWatch", () => {
  it("filters by provider", () => {
    expect(matchesWatch(slot("2027-02-01"), watch({ provider: "tlscontact" }), today)).toBe(false);
    expect(matchesWatch(slot("2027-02-01"), watch({ provider: "vfs" }), today)).toBe(true);
  });

  it("matches centre case-insensitively by substring", () => {
    expect(matchesWatch(slot("2027-02-01"), watch({ centre: "lagos" }), today)).toBe(true);
    expect(matchesWatch(slot("2027-02-01"), watch({ centre: "abuja" }), today)).toBe(false);
  });

  it("applies the date window and deadline inclusively", () => {
    const w = watch({ earliest: "2027-02-01", latest: "2027-02-28" });
    expect(matchesWatch(slot("2027-01-31"), w, today)).toBe(false);
    expect(matchesWatch(slot("2027-02-01"), w, today)).toBe(true);
    expect(matchesWatch(slot("2027-02-28"), w, today)).toBe(true);
    expect(matchesWatch(slot("2027-03-01"), w, today)).toBe(false);
  });

  it("never matches past slots", () => {
    expect(matchesWatch(slot("2026-12-31"), watch({}), today)).toBe(false);
  });

  it("ignores disabled watches", () => {
    expect(matchesWatch(slot("2027-02-01"), watch({ enabled: false }), today)).toBe(false);
  });
});

describe("qualifyingSlots", () => {
  it("accepts every future slot when there are no enabled watches", () => {
    const out = qualifyingSlots([slot("2027-02-01"), slot("2026-12-01")], [watch({ enabled: false })], today);
    expect(out.map(o => o.slot.date)).toEqual(["2027-02-01"]);
  });

  it("reports which watches each slot matched", () => {
    const out = qualifyingSlots(
      [slot("2027-02-01")],
      [watch({ id: "a", label: "Before March", latest: "2027-02-28" }), watch({ id: "b", label: "Abuja", centre: "abuja" })],
      today
    );
    expect(out).toEqual([{ slot: slot("2027-02-01"), watches: ["Before March"] }]);
  });
});
