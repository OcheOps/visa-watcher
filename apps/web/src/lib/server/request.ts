// Request helpers shared by the route handlers. Kept free of Next imports so they're unit-testable.

/**
 * Same-origin check for state-changing requests. SameSite=Lax cookies already stop most
 * cross-site POSTs; this closes the rest (and covers PUT/PATCH/DELETE from old browsers).
 */
export function isSameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  if (!origin) return false;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The address the closest proxy saw, to forward to the API for per-IP rate limits. */
export function clientIp(headers: Headers): string | undefined {
  const xff = headers.get("x-forwarded-for");
  if (!xff) return undefined;
  const parts = xff.split(",").map(s => s.trim()).filter(Boolean);
  return parts[parts.length - 1];
}

/** True when the browser reached us over https (directly or via a TLS-terminating proxy). */
export function isHttps(url: string, headers: Headers): boolean {
  return (headers.get("x-forwarded-proto") ?? new URL(url).protocol.replace(":", "")) === "https";
}

const SAFE_SEGMENT = /^[A-Za-z0-9_-]+$/;

/**
 * Paths the browser may reach through the proxy. Auth has its own route (it sets the cookie);
 * readings are extension-only.
 */
export function proxiedPath(segments: string[]): string | null {
  if (!segments.length || !segments.every(s => SAFE_SEGMENT.test(s))) return null;
  const [root] = segments;
  if (!["me", "watchlists", "monitors", "alerts", "channels", "sessions"].includes(root!)) return null;
  return "/v1/" + segments.join("/");
}
