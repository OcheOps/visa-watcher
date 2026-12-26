import type { Slot } from "./types";

/** slot key -> last time any tab saw that slot (epoch ms) */
export type SeenStore = Record<string, number>;

/**
 * A slot that disappears for this long and then shows up again is treated as new.
 * Cancelled appointments are often re-released, and those are exactly the ones worth hearing about.
 */
export const REAPPEAR_AFTER_MS = 6 * 60 * 60 * 1000;

export function slotKey(s: Slot): string {
  return [s.provider, s.centre.toLowerCase(), s.date, s.time ?? ""].join("|");
}

export function pruneSeen(seen: SeenStore, now: number): SeenStore {
  const out: SeenStore = {};
  for (const [k, t] of Object.entries(seen)) if (now - t < REAPPEAR_AFTER_MS) out[k] = t;
  return out;
}

/** Returns slots not already in `seen`, and the updated store with every given slot marked as seen now. */
export function markSeen(slots: Slot[], seen: SeenStore, now: number): { fresh: Slot[]; seen: SeenStore } {
  const next = pruneSeen(seen, now);
  const fresh: Slot[] = [];
  for (const s of slots) {
    const k = slotKey(s);
    if (!(k in next) && !fresh.some(f => slotKey(f) === k)) fresh.push(s);
    next[k] = now;
  }
  return { fresh, seen: next };
}
