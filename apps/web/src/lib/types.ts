// Shapes returned by the Go API (see docs/api.md).

export type Provider = "vfs" | "tlscontact" | "generic";
export type WatchProvider = Provider | "any";

export type MonitorStatus =
  | "slots"
  | "no_slots"
  | "maybe_available"
  | "session_expired"
  | "blocked"
  | "error"
  | "unrecognized";

export type AlertKind = "slots" | "maybe_available" | "session_expired" | "blocked" | "failing" | "monitor_stale";

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface Watchlist {
  id: string;
  label: string;
  provider: WatchProvider;
  centre: string | null;
  earliest: string | null;
  latest: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export type WatchlistInput = Pick<Watchlist, "label" | "provider" | "centre" | "earliest" | "latest" | "enabled">;

export interface Monitor {
  id: string;
  session_id: string;
  provider: Provider;
  host: string;
  url: string;
  status: MonitorStatus;
  detail: string | null;
  consecutive_failures: number;
  checked_at: string;
  next_check_at: string | null;
  stale: boolean;
}

export interface Slot {
  provider: Provider;
  centre: string;
  date: string;
  time?: string;
}

export interface Alert {
  id: string;
  monitor_id: string | null;
  kind: AlertKind;
  payload: {
    provider?: Provider;
    host?: string;
    url?: string;
    slots?: Slot[];
    watches?: string[];
    failures?: number;
    reason?: string;
    last_checked_at?: string;
  };
  created_at: string;
  deliveries: { channel: "email" | "telegram"; status: "pending" | "sending" | "sent" | "failed" | "dead"; sent_at: string | null }[];
}

export interface Channel {
  id: string;
  kind: "email" | "telegram";
  target: string;
  enabled: boolean;
  created_at: string;
}

export interface SessionInfo {
  id: string;
  client: "web" | "extension";
  name: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
}
