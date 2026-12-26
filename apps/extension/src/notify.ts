import type { Alert } from "./core/engine";
import type { Slot } from "./core/types";

function describeSlots(slots: Slot[]): string {
  const sorted = [...slots].sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
  const first = sorted[0]!;
  const when = first.time ? `${first.date} ${first.time}` : first.date;
  const more = sorted.length > 1 ? ` (+${sorted.length - 1} more)` : "";
  return `${first.centre}: ${when}${more}`;
}

export function notificationFor(alert: Alert, host: string): chrome.notifications.NotificationCreateOptions {
  const base = { type: "basic" as const, iconUrl: "icons/icon128.png" };
  switch (alert.kind) {
    case "slots":
      return {
        ...base,
        title: "Visa slot available!",
        message: describeSlots(alert.slots) + (alert.watches.length ? `\nMatches: ${alert.watches.join(", ")}` : ""),
        priority: 2,
        requireInteraction: true
      };
    case "maybe_available":
      return {
        ...base,
        title: "Visa slot may be available",
        message: `The "no appointments" message is gone on ${host}. Check the page.`,
        priority: 2,
        requireInteraction: true
      };
    case "session_expired":
      return {
        ...base,
        title: "VisaWatch: log in again",
        message: `Your session on ${host} has expired. Monitoring is paused for this tab until you log back in.`,
        priority: 1
      };
    case "blocked":
      return {
        ...base,
        title: "VisaWatch: needs you",
        message: `${host} is showing a CAPTCHA or bot check. Complete it yourself; monitoring is paused for this tab.`,
        priority: 1
      };
    case "failing":
      return {
        ...base,
        title: "VisaWatch: monitoring failing",
        message: `${host} failed ${alert.failures} checks in a row (${alert.reason}). Backing off.`,
        priority: 0
      };
  }
}
