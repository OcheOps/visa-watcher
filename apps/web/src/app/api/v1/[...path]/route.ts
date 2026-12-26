import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, apiUrl } from "@/lib/server/session";
import { clientIp, isSameOrigin, proxiedPath } from "@/lib/server/request";

/**
 * Backend-for-frontend relay: the browser calls /api/v1/*, we attach the bearer token from the
 * httpOnly cookie and forward to the Go API. Keeps the token out of reach of page scripts.
 */
async function relay(req: NextRequest, ctx: RouteContext<"/api/v1/[...path]">) {
  const { path } = await ctx.params;
  const target = proxiedPath(path);
  if (!target) return NextResponse.json({ error: { code: "not_found", message: "not found" } }, { status: 404 });

  if (req.method !== "GET" && !isSameOrigin(req.headers)) {
    return NextResponse.json({ error: { code: "forbidden", message: "cross-origin request" } }, { status: 403 });
  }
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: { code: "unauthorized", message: "signed out" } }, { status: 401 });

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (req.headers.get("content-type")) headers["Content-Type"] = "application/json";
  const ip = clientIp(req.headers);
  if (ip) headers["X-Forwarded-For"] = ip;

  const upstream = await fetch(`${apiUrl()}${target}${req.nextUrl.search}`, {
    method: req.method,
    headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : await req.text(),
    cache: "no-store"
  }).catch(() => null);

  if (!upstream) {
    return NextResponse.json({ error: { code: "unavailable", message: "Can't reach the Visa Watcher server." } }, { status: 502 });
  }
  if (upstream.status === 401) jar.delete(SESSION_COOKIE);
  if (upstream.status === 204) return new NextResponse(null, { status: 204 });
  return new NextResponse(await upstream.text(), {
    status: upstream.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

export { relay as GET, relay as POST, relay as PUT, relay as PATCH, relay as DELETE };
