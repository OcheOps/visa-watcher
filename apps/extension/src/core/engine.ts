import { nextDelayMs } from "./backoff";
import { todayIso } from "./dates";
import { markSeen, type SeenStore } from "./dedup";
import { SUCCESS_KINDS, type PageReading, type ProviderId, type ReadingKind, type Settings, type Slot, type Watch } from "./types";
import { qualifyingSlots } from "./watchlist";

export interface TabState {
  provider: ProviderId;
  host: string;
  url: string;
  status: ReadingKind;
  detail?: string;
  checkedAt: number;
  consecutiveFailures: number;
  /** When the background should reload this tab next; null = don't. */
  nextRefreshAt: number | null;
  /** Set when we reload the tab; cleared when the page reports back. */
  awaitingSince?: number;
  slots?: Slot[];
}

export type Alert =
  | { kind: "slots"; slots: Slot[]; watches: string[] }
  | { kind: "maybe_available" }
  | { kind: "session_expired" }
  | { kind: "blocked" }
  | { kind: "failing"; failures: number; reason: string };

export const FAILING_ALERT_AFTER = 3;

/** Reloading won't fix these, and hammering a CAPTCHA page is exactly what we must not do. */
const NO_REFRESH: ReadonlySet<ReadingKind> = new Set(["session_expired", "blocked", "unrecognized"]);

export function refreshable(kind: ReadingKind): boolean {
  return !NO_REFRESH.has(kind);
}

export interface EvaluateInput {
  prev?: TabState;
  reading: PageReading;
  provider: ProviderId;
  host: string;
  url: string;
  now: number;
  watches: Watch[];
  seen: SeenStore;
  settings: Settings;
  random?: () => number;
}

export interface EvaluateOutput {
  state: TabState;
  seen: SeenStore;
  alerts: Alert[];
}

export function evaluate(input: EvaluateInput): EvaluateOutput {
  const { prev, reading, now, settings } = input;
  const alerts: Alert[] = [];
  let seen = input.seen;
  const changed = prev?.status !== reading.kind;

  const failures = SUCCESS_KINDS.has(reading.kind)
    ? 0
    : reading.kind === "error"
      ? (prev?.consecutiveFailures ?? 0) + 1
      : prev?.consecutiveFailures ?? 0;

  switch (reading.kind) {
    case "slots": {
      const qualifying = qualifyingSlots(reading.slots, input.watches, todayIso(now));
      const marked = markSeen(qualifying.map(q => q.slot), seen, now);
      seen = marked.seen;
      if (marked.fresh.length) {
        const labels = new Set<string>();
        for (const q of qualifying) if (marked.fresh.includes(q.slot)) q.watches.forEach(l => labels.add(l));
        alerts.push({ kind: "slots", slots: marked.fresh, watches: [...labels] });
      }
      break;
    }
    case "maybe_available":
      if (changed) alerts.push({ kind: "maybe_available" });
      break;
    case "session_expired":
      if (changed) alerts.push({ kind: "session_expired" });
      break;
    case "blocked":
      if (changed) alerts.push({ kind: "blocked" });
      break;
    case "error":
      if (failures === FAILING_ALERT_AFTER) alerts.push({ kind: "failing", failures, reason: reading.reason });
      break;
  }

  const refresh = settings.autoRefresh && refreshable(reading.kind);

  const state: TabState = {
    provider: input.provider,
    host: input.host,
    url: input.url,
    status: reading.kind,
    detail: reading.kind === "error" ? reading.reason : undefined,
    checkedAt: now,
    consecutiveFailures: failures,
    nextRefreshAt: refresh ? now + nextDelayMs(settings.intervalMin, failures, input.random) : null,
    slots: reading.kind === "slots" ? reading.slots : undefined
  };

  return { state, seen, alerts };
}
