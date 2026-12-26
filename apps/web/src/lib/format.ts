import type { AlertKind, MonitorStatus, Provider, Slot, Watchlist, WatchProvider } from "./types";

export const PROVIDER_NAMES: Record<WatchProvider, string> = {
  any: "Any portal",
  vfs: "VFS Global",
  tlscontact: "TLScontact",
  generic: "US visa portal"
};

export type Tone = "go" | "calm" | "warn" | "stop" | "quiet";

/** What each monitor state means to the applicant, in plain words, and how loud the stamp is. */
export const STATUS: Record<MonitorStatus | "stale", { stamp: string; tone: Tone; says: string }> = {
  slots: { stamp: "Slot found", tone: "go", says: "Appointments are showing. Open the portal and book." },
  maybe_available: { stamp: "Check now", tone: "go", says: "The “no appointments” message disappeared. Have a look." },
  no_slots: { stamp: "No slots", tone: "calm", says: "Nothing yet. Your browser keeps checking." },
  session_expired: { stamp: "Log in again", tone: "warn", says: "The portal logged you out. Checking is paused until you log back in." },
  blocked: { stamp: "Needs you", tone: "stop", says: "The portal wants a CAPTCHA or security check. Complete it in your browser." },
  error: { stamp: "Check failed", tone: "stop", says: "The page didn’t load properly. The extension will retry more slowly." },
  unrecognized: { stamp: "Not watching", tone: "quiet", says: "The tab isn’t on an appointment page." },
  stale: { stamp: "Browser quiet", tone: "stop", says: "Your browser stopped checking. Is it open on the appointment page?" }
};

export const ALERT_TITLES: Record<AlertKind, string> = {
  slots: "Slot available",
  maybe_available: "Slot may be available",
  session_expired: "Logged out of portal",
  blocked: "Security check needed",
  failing: "Checks failing",
  monitor_stale: "Browser stopped checking"
};

export const ALERT_TONE: Record<AlertKind, Tone> = {
  slots: "go",
  maybe_available: "go",
  session_expired: "warn",
  blocked: "stop",
  failing: "stop",
  monitor_stale: "stop"
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2027-02-03" → "Wed 3 Feb 2027" without timezone drift. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[dow]} ${d} ${MONTHS[m - 1]} ${y}`;
}

export function formatSlot(s: Slot): string {
  return s.time ? `${formatDate(s.date)} · ${s.time}` : formatDate(s.date);
}

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(diff);
  const fmt = (n: number, unit: string) => {
    const v = Math.round(n);
    const label = `${v} ${unit}${v === 1 ? "" : "s"}`;
    return diff < 0 ? `${label} ago` : `in ${label}`;
  };
  if (abs < 45) return diff < 0 ? "just now" : "in a moment";
  if (abs < 3600) return fmt(abs / 60, "minute");
  if (abs < 86400) return fmt(abs / 3600, "hour");
  return fmt(abs / 86400, "day");
}

export function monitorState(m: { status: MonitorStatus; stale: boolean }): MonitorStatus | "stale" {
  return m.stale ? "stale" : m.status;
}

/**
 * Passport-style machine-readable line for a watchlist, e.g.
 * "V<TLS<LAGOS<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<
 *  2027-02-01<<2027-03-01<<ON<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<"
 * Purely decorative; always 44 characters per line, like a real MRZ.
 */
export function mrzLines(w: Pick<Watchlist, "provider" | "centre" | "earliest" | "latest" | "enabled" | "label">): [string, string] {
  const clean = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "<");
  const code = { any: "ANY", vfs: "VFS", tlscontact: "TLS", generic: "USA" }[w.provider];
  const pad = (s: string) => (s + "<".repeat(44)).slice(0, 44);
  const line1 = pad(`V<${code}<${clean(w.centre ?? "ALL<CENTRES")}<<${clean(w.label)}`);
  const line2 = pad(`${w.earliest ?? "<<<<<<<<<<"}<<${w.latest ?? "<<<<<<<<<<"}<<${w.enabled ? "ON" : "OFF"}`);
  return [line1, line2];
}

export function windowText(w: Pick<Watchlist, "earliest" | "latest">): string {
  if (w.earliest && w.latest) return `${formatDate(w.earliest)} → ${formatDate(w.latest)}`;
  if (w.latest) return `Before ${formatDate(w.latest)}`;
  if (w.earliest) return `From ${formatDate(w.earliest)}`;
  return "Any future date";
}

export const providerName = (p?: Provider | WatchProvider) => (p ? PROVIDER_NAMES[p] : "Portal");
