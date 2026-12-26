import { MAX_DELAY_MIN, nextDelayMs } from "../src/core/backoff";

const noJitter = () => 0.5;

describe("nextDelayMs", () => {
  it("uses the interval when healthy", () => {
    expect(nextDelayMs(5, 0, noJitter)).toBe(5 * 60_000);
  });

  it("doubles per consecutive failure", () => {
    expect(nextDelayMs(5, 1, noJitter)).toBe(10 * 60_000);
    expect(nextDelayMs(5, 3, noJitter)).toBe(40 * 60_000);
  });

  it("caps at the maximum", () => {
    expect(nextDelayMs(5, 10, noJitter)).toBe(MAX_DELAY_MIN * 60_000);
  });

  it("enforces a minimum interval", () => {
    expect(nextDelayMs(0, 0, noJitter)).toBe(60_000);
  });

  it("applies at most ±10% jitter", () => {
    expect(nextDelayMs(10, 0, () => 0)).toBe(9 * 60_000);
    expect(nextDelayMs(10, 0, () => 0.999999)).toBeCloseTo(11 * 60_000, -2);
  });
});
