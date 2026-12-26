import { markSeen, REAPPEAR_AFTER_MS } from "../src/core/dedup";
import type { Slot } from "../src/core/types";

const a: Slot = { provider: "tlscontact", centre: "Lagos", date: "2027-02-03", time: "08:15" };
const b: Slot = { ...a, time: "11:45" };

describe("markSeen", () => {
  it("returns only unseen slots", () => {
    const first = markSeen([a], {}, 0);
    expect(first.fresh).toEqual([a]);
    const second = markSeen([a, b], first.seen, 1000);
    expect(second.fresh).toEqual([b]);
  });

  it("dedupes within one reading", () => {
    expect(markSeen([a, { ...a }], {}, 0).fresh).toHaveLength(1);
  });

  it("treats centre case as the same slot", () => {
    const first = markSeen([a], {}, 0);
    expect(markSeen([{ ...a, centre: "LAGOS" }], first.seen, 1).fresh).toEqual([]);
  });

  it("keeps a slot suppressed while it stays visible", () => {
    let seen = markSeen([a], {}, 0).seen;
    for (let t = 1; t <= 10; t++) {
      const r = markSeen([a], seen, t * REAPPEAR_AFTER_MS * 0.5);
      expect(r.fresh).toEqual([]);
      seen = r.seen;
    }
  });

  it("re-alerts when a slot reappears after being gone a while", () => {
    const seen = markSeen([a], {}, 0).seen;
    expect(markSeen([a], seen, REAPPEAR_AFTER_MS + 1).fresh).toEqual([a]);
  });
});
