import { NextResponse, type NextRequest } from "next/server";

// Optimistic redirects only: real authorization happens in the API on every request.
export function proxy(req: NextRequest) {
  const signedIn = req.cookies.has("vw_session");
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/dashboard") && !signedIn) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  if ((pathname === "/login" || pathname === "/signup") && signedIn && !req.nextUrl.searchParams.has("expired")) {
    return NextResponse.redirect(new URL("/dashboard", req.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/login", "/signup"]
};
