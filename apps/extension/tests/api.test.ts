import { ApiError, normaliseApiBase, outboxAction, fromServer } from "../src/api";

describe("normaliseApiBase", () => {
  it("keeps only the origin", () => {
    expect(normaliseApiBase(" https://api.example.com/v1/ ")).toBe("https://api.example.com");
  });
  it("allows http only for localhost", () => {
    expect(normaliseApiBase("http://localhost:8080")).toBe("http://localhost:8080");
    expect(() => normaliseApiBase("http://api.example.com")).toThrow(/https/);
  });
});

describe("outboxAction", () => {
  it.each([
    [new TypeError("Failed to fetch"), "retry"],
    [new ApiError(500, "internal", ""), "retry"],
    [new ApiError(429, "rate_limited", ""), "retry"],
    [new ApiError(401, "unauthorized", ""), "signed_out"],
    [new ApiError(422, "validation", ""), "drop"],
    [new ApiError(403, "forbidden", ""), "drop"]
  ])("%s → %s", (err, action) => {
    expect(outboxAction(err)).toBe(action);
  });
});

describe("fromServer", () => {
  it("maps nulls to undefined", () => {
    expect(fromServer({ id: "1", label: "L", provider: "vfs", centre: null, earliest: null, latest: "2027-02-01", enabled: true })).toEqual({
      id: "1", label: "L", provider: "vfs", centre: undefined, earliest: undefined, latest: "2027-02-01", enabled: true
    });
  });
});
