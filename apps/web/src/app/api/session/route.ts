import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, apiUrl } from "@/lib/server/session";
import { clientIp, isHttps, isSameOrigin } from "@/lib/server/request";

function forwardHeaders(req: NextRequest): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  const ip = clientIp(req.headers);
  if (ip) h["X-Forwarded-For"] = ip;
  return h;
}

/** Sign in or create an account; the API token goes into an httpOnly cookie, never to page JS. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req.headers)) {
    return NextResponse.json({ error: { code: "forbidden", message: "cross-origin request" } }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { mode?: string; email?: string; password?: string } | null;
  const mode = body?.mode === "register" ? "register" : "login";

  const res = await fetch(`${apiUrl()}/v1/auth/${mode}`, {
    method: "POST",
    headers: forwardHeaders(req),
    body: JSON.stringify({ email: body?.email ?? "", password: body?.password ?? "", client: "web", name: "Web dashboard" }),
    cache: "no-store"
  }).catch(() => null);

  if (!res) {
    return NextResponse.json({ error: { code: "unavailable", message: "Can't reach the Visa Watcher server. Try again shortly." } }, { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return NextResponse.json(data, { status: res.status });

  (await cookies()).set(SESSION_COOKIE, data.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps(req.url, req.headers),
    path: "/",
    expires: new Date(data.expires_at)
  });
  return NextResponse.json({ user: data.user }, { status: res.status });
}

export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req.headers)) {
    return NextResponse.json({ error: { code: "forbidden", message: "cross-origin request" } }, { status: 403 });
  }
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await fetch(`${apiUrl()}/v1/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  }
  jar.delete(SESSION_COOKIE);
  return new NextResponse(null, { status: 204 });
}
