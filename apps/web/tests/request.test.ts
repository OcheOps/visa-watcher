import { describe, expect, it } from "vitest";
import { clientIp, isHttps, isSameOrigin, proxiedPath } from "@/lib/server/request";

const h = (init: Record<string, string>) => new Headers(init);

describe("isSameOrigin", () => {
  it("accepts matching origin and host", () => {
    expect(isSameOrigin(h({ origin: "https://app.example.com", host: "app.example.com" }))).toBe(true);
  });
  it("prefers x-forwarded-host behind a proxy", () => {
    expect(isSameOrigin(h({ origin: "https://app.example.com", host: "web:3000", "x-forwarded-host": "app.example.com" }))).toBe(true);
  });
  it("rejects other origins, missing origin and garbage", () => {
    expect(isSameOrigin(h({ origin: "https://evil.example", host: "app.example.com" }))).toBe(false);
    expect(isSameOrigin(h({ host: "app.example.com" }))).toBe(false);
    expect(isSameOrigin(h({ origin: "null", host: "app.example.com" }))).toBe(false);
  });
});

describe("clientIp", () => {
  it("takes the rightmost (proxy-appended) entry", () => {
    expect(clientIp(h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({}))).toBeUndefined();
  });
});

describe("isHttps", () => {
  it("honours x-forwarded-proto", () => {
    expect(isHttps("http://web:3000/x", h({ "x-forwarded-proto": "https" }))).toBe(true);
    expect(isHttps("http://localhost:3000/x", h({}))).toBe(false);
  });
});

describe("proxiedPath", () => {
  it("allows dashboard resources", () => {
    expect(proxiedPath(["watchlists"])).toBe("/v1/watchlists");
    expect(proxiedPath(["watchlists", "0b6d5c1e-0000-4000-8000-000000000000"])).toBe("/v1/watchlists/0b6d5c1e-0000-4000-8000-000000000000");
    expect(proxiedPath(["channels", "telegram", "link"])).toBe("/v1/channels/telegram/link");
  });
  it("blocks auth, readings, traversal and odd characters", () => {
    expect(proxiedPath(["auth", "login"])).toBeNull();
    expect(proxiedPath(["readings"])).toBeNull();
    expect(proxiedPath(["watchlists", ".."])).toBeNull();
    expect(proxiedPath(["watchlists", "a%2F..%2Fauth"])).toBeNull();
    expect(proxiedPath([])).toBeNull();
  });
});
