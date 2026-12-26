export type ProviderId = "vfs" | "tlscontact" | "generic";

export interface Slot {
  provider: ProviderId;
  centre: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
  /** HH:MM, when the page shows individual times */
  time?: string;
}

/**
 * What a provider adapter concluded about the page it was given.
 * Only `slots`, `no_slots` and `maybe_available` are successful checks;
 * everything else is either something the user must fix or a monitoring failure.
 */
export type PageReading =
  | { kind: "slots"; slots: Slot[] }
  | { kind: "no_slots" }
  /** The no-slots message is gone but the adapter couldn't read actual dates. */
  | { kind: "maybe_available" }
  | { kind: "session_expired" }
  /** CAPTCHA, bot check or rate limit. Needs a human; we never try to get past it. */
  | { kind: "blocked" }
  | { kind: "error"; reason: string }
  /** Not a booking page, e.g. the user navigated to a dashboard or FAQ. */
  | { kind: "unrecognized" };

export type ReadingKind = PageReading["kind"];

export const SUCCESS_KINDS: ReadonlySet<ReadingKind> = new Set(["slots", "no_slots", "maybe_available"]);

export interface Watch {
  id: string;
  label: string;
  provider: ProviderId | "any";
  /** Case-insensitive substring match against the slot's centre. */
  centre?: string;
  /** Ignore slots before this date (YYYY-MM-DD). */
  earliest?: string;
  /** Deadline: ignore slots after this date (YYYY-MM-DD). Set it to your current appointment to only hear about earlier ones. */
  latest?: string;
  enabled: boolean;
}

export interface Settings {
  intervalMin: number;
  autoRefresh: boolean;
}

export const DEFAULT_SETTINGS: Settings = { intervalMin: 5, autoRefresh: true };
