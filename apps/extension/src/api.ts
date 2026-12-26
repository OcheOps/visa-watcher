import type { Slot, Watch } from "./core/types";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface AuthResult {
  token: string;
  user: { id: string; email: string };
}

export interface ServerWatchlist {
  id: string;
  label: string;
  provider: Watch["provider"];
  centre: string | null;
  earliest: string | null;
  latest: string | null;
  enabled: boolean;
}

export interface Channel {
  id: string;
  kind: "email" | "telegram";
  target: string;
  enabled: boolean;
}

export interface ReadingPayload {
  client_reading_id: string;
  provider: string;
  url: string;
  status: string;
  detail?: string;
  slots?: Slot[];
  observed_at: string;
  next_check_at?: string;
}

export function normaliseApiBase(raw: string): string {
  const u = new URL(raw.trim());
  if (u.protocol !== "https:" && !(u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))) {
    throw new Error("API URL must use https (http is only allowed for localhost)");
  }
  return u.origin;
}

/** Host permission pattern Chrome needs before the extension may call this API. */
export const originPattern = (apiBase: string) => `${new URL(apiBase).origin}/*`;

async function request<T>(apiBase: string, path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  const res = await fetch(apiBase + path, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = body?.error ?? {};
    throw new ApiError(res.status, err.code ?? "http_error", err.message ?? `HTTP ${res.status}`);
  }
  return body as T;
}

export const api = {
  register: (apiBase: string, email: string, password: string) =>
    request<AuthResult>(apiBase, "/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, client: "extension", name: "Chrome extension" })
    }),
  login: (apiBase: string, email: string, password: string) =>
    request<AuthResult>(apiBase, "/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, client: "extension", name: "Chrome extension" })
    }),
  logout: (apiBase: string, token: string) => request<void>(apiBase, "/v1/auth/logout", { method: "POST", token }),

  listWatchlists: (apiBase: string, token: string) =>
    request<{ watchlists: ServerWatchlist[] }>(apiBase, "/v1/watchlists", { token }).then(r => r.watchlists),
  createWatchlist: (apiBase: string, token: string, w: Omit<Watch, "id">) =>
    request<ServerWatchlist>(apiBase, "/v1/watchlists", { method: "POST", token, body: JSON.stringify(toServer(w)) }),
  replaceWatchlist: (apiBase: string, token: string, w: Watch) =>
    request<ServerWatchlist>(apiBase, `/v1/watchlists/${w.id}`, { method: "PUT", token, body: JSON.stringify(toServer(w)) }),
  deleteWatchlist: (apiBase: string, token: string, id: string) =>
    request<void>(apiBase, `/v1/watchlists/${id}`, { method: "DELETE", token }),

  postReading: (apiBase: string, token: string, r: ReadingPayload) =>
    request<{ alerts: string[]; duplicate: boolean }>(apiBase, "/v1/readings", { method: "POST", token, body: JSON.stringify(r) }),

  listChannels: (apiBase: string, token: string) =>
    request<{ channels: Channel[]; telegram_available: boolean }>(apiBase, "/v1/channels", { token }),
  telegramLink: (apiBase: string, token: string) =>
    request<{ url: string; expires_at: string }>(apiBase, "/v1/channels/telegram/link", { method: "POST", token })
};

function toServer(w: Omit<Watch, "id">) {
  return {
    label: w.label,
    provider: w.provider,
    centre: w.centre ?? null,
    earliest: w.earliest ?? null,
    latest: w.latest ?? null,
    enabled: w.enabled
  };
}

export function fromServer(w: ServerWatchlist): Watch {
  return {
    id: w.id,
    label: w.label,
    provider: w.provider,
    centre: w.centre ?? undefined,
    earliest: w.earliest ?? undefined,
    latest: w.latest ?? undefined,
    enabled: w.enabled
  };
}

/** What to do with an outbox item after a failed send. */
export function outboxAction(err: unknown): "retry" | "drop" | "signed_out" {
  if (!(err instanceof ApiError)) return "retry"; // network error
  if (err.status === 401) return "signed_out";
  if (err.status === 429 || err.status >= 500) return "retry";
  return "drop"; // 4xx: the server will never accept it
}
