import { findDates } from "../core/dates";
import { containsAny } from "../core/text";
import type { PageReading, Slot } from "../core/types";
import { detectInterruption, extractTimeSlots, GENERIC_NO_SLOTS_PHRASES, hasBookingContext, pageContext } from "./common";
import type { ProviderAdapter } from "./types";

const VFS_NO_SLOTS = [
  ...GENERIC_NO_SLOTS_PHRASES,
  "no appointment slots are currently available",
  "there are no available slots",
  "currently no slots are available"
];

// "Earliest available slot for Lagos - UK Visa Application Centre is : 14-03-2027"
const EARLIEST_RE = /earliest available slot for (.+?) is\s*:?\s*(\S+(?:\s+\S+){0,3})/gi;

/** VFS URLs look like /nga/en/gbr/... : origin country, language, destination country. */
function routeFromUrl(url: URL): string {
  const [from, , to] = url.pathname.split("/").filter(Boolean);
  return from && to ? `${from.toUpperCase()}→${to.toUpperCase()}` : url.hostname;
}

export const vfs: ProviderAdapter = {
  id: "vfs",
  name: "VFS Global",
  matches: url => url.hostname === "visa.vfsglobal.com",
  read(doc, url): PageReading {
    const ctx = pageContext(doc, url);
    const interruption = detectInterruption(ctx);
    if (interruption) return interruption;

    if (containsAny(ctx.lower, VFS_NO_SLOTS)) return { kind: "no_slots" };

    const slots: Slot[] = [];
    for (const m of ctx.text.matchAll(EARLIEST_RE)) {
      const date = findDates(m[2]!)[0];
      if (date) slots.push({ provider: "vfs", centre: m[1]!.trim(), date });
    }

    const fallbackCentre = routeFromUrl(url);
    const timed = extractTimeSlots(doc, "vfs", slots[0]?.centre ?? fallbackCentre);
    const all = [...slots, ...timed];
    if (all.length) return { kind: "slots", slots: all };

    return hasBookingContext(ctx) ? { kind: "maybe_available" } : { kind: "unrecognized" };
  }
};
