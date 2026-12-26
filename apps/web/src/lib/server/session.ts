import "server-only";
import { cookies } from "next/headers";
import type { User } from "../types";

export const SESSION_COOKIE = "vw_session";

export function apiUrl(): string {
  return (process.env.API_URL ?? "http://localhost:8080").replace(/\/$/, "");
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** The signed-in user, or null if there's no valid session. For server components. */
export async function currentUser(): Promise<User | null> {
  const token = await sessionToken();
  if (!token) return null;
  const res = await fetch(`${apiUrl()}/v1/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json()) as { user: User }).user;
}
