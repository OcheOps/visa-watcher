import { evaluate, FAILING_ALERT_AFTER, type EvaluateInput, type TabState } from "../src/core/engine";
import { DEFAULT_SETTINGS, type PageReading, type Slot } from "../src/core/types";

const NOW = new Date(2027, 0, 1, 12).getTime();
const slot: Slot = { provider: "vfs", centre: "Lagos", date: "2027-02-01" };

function run(reading: PageReading, extra: Partial<EvaluateInput> = {}) {
  return evaluate({
    reading,
    provider: "vfs",
    host: "visa.vfsglobal.com",
    url: "https://visa.vfsglobal.com/nga/en/gbr/book-appointment",
    now: NOW,
    watches: [],
    seen: {},
    settings: DEFAULT_SETTINGS,
    random: () => 0.5,
    ...extra
  });
}

function after(reading: PageReading, prev: TabState, extra: Partial<EvaluateInput> = {}) {
  return run(reading, { prev, ...extra });
}

describe("evaluate", () => {
  it("alerts on new qualifying slots and schedules the next check", () => {
    const out = run({ kind: "slots", slots: [slot] });
    expect(out.alerts).toEqual([{ kind: "slots", slots: [slot], watches: [] }]);
    expect(out.state.nextRefreshAt).toBe(NOW + 5 * 60_000);
    expect(out.state.consecutiveFailures).toBe(0);
  });

  it("does not alert again for the same slot", () => {
    const first = run({ kind: "slots", slots: [slot] });
    const second = after({ kind: "slots", slots: [slot] }, first.state, { seen: first.seen, now: NOW + 60_000 });
    expect(second.alerts).toEqual([]);
  });

  it("alerts when an earlier slot appears alongside a known one", () => {
    const first = run({ kind: "slots", slots: [slot] });
    const earlier = { ...slot, date: "2027-01-15" };
    const second = after({ kind: "slots", slots: [slot, earlier] }, first.state, { seen: first.seen });
    expect(second.alerts).toEqual([{ kind: "slots", slots: [earlier], watches: [] }]);
  });

  it("stays quiet about slots outside every watch", () => {
    const out = run(
      { kind: "slots", slots: [slot] },
      { watches: [{ id: "a", label: "Jan only", provider: "any", latest: "2027-01-31", enabled: true }] }
    );
    expect(out.alerts).toEqual([]);
    expect(out.seen).toEqual({});
  });

  it("alerts once when a session expires and stops refreshing", () => {
    const ok = run({ kind: "no_slots" });
    const expired = after({ kind: "session_expired" }, ok.state);
    expect(expired.alerts).toEqual([{ kind: "session_expired" }]);
    expect(expired.state.nextRefreshAt).toBeNull();
    expect(after({ kind: "session_expired" }, expired.state).alerts).toEqual([]);
  });

  it("alerts once on a CAPTCHA and never schedules a reload", () => {
    const out = run({ kind: "blocked" });
    expect(out.alerts).toEqual([{ kind: "blocked" }]);
    expect(out.state.nextRefreshAt).toBeNull();
  });

  it("separates monitoring failures from 'no slots' and backs off", () => {
    let state = run({ kind: "no_slots" }).state;
    const alerts = [];
    for (let i = 1; i <= FAILING_ALERT_AFTER + 1; i++) {
      const out = after({ kind: "error", reason: "page not found" }, state);
      alerts.push(...out.alerts);
      state = out.state;
      expect(state.consecutiveFailures).toBe(i);
      expect(state.nextRefreshAt).toBe(NOW + Math.min(60, 5 * 2 ** i) * 60_000);
    }
    expect(alerts).toEqual([{ kind: "failing", failures: FAILING_ALERT_AFTER, reason: "page not found" }]);
    expect(after({ kind: "no_slots" }, state).state.consecutiveFailures).toBe(0);
  });

  it("alerts once when the no-slots message disappears without readable dates", () => {
    const none = run({ kind: "no_slots" });
    const maybe = after({ kind: "maybe_available" }, none.state);
    expect(maybe.alerts).toEqual([{ kind: "maybe_available" }]);
    expect(after({ kind: "maybe_available" }, maybe.state).alerts).toEqual([]);
  });

  it("does not schedule reloads when auto-refresh is off", () => {
    expect(run({ kind: "no_slots" }, { settings: { intervalMin: 5, autoRefresh: false } }).state.nextRefreshAt).toBeNull();
  });
});
