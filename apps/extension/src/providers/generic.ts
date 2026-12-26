import { containsAny } from "../core/text";
import type { PageReading } from "../core/types";
import { detectInterruption, extractTimeSlots, GENERIC_NO_SLOTS_PHRASES, hasBookingContext, pageContext } from "./common";
import type { ProviderAdapter } from "./types";

/**
 * Phrase-based check for portals without a dedicated adapter yet (currently the US AIS portal).
 * It can tell "no slots" from "something changed" but usually can't read dates.
 */
export const generic: ProviderAdapter = {
  id: "generic",
  name: "Generic",
  matches: url => url.hostname === "ais.usvisa-info.com",
  read(doc, url): PageReading {
    const ctx = pageContext(doc, url);
    const interruption = detectInterruption(ctx);
    if (interruption) return interruption;
    if (containsAny(ctx.lower, GENERIC_NO_SLOTS_PHRASES)) return { kind: "no_slots" };
    if (!hasBookingContext(ctx)) return { kind: "unrecognized" };
    const slots = extractTimeSlots(doc, "generic", url.hostname);
    return slots.length ? { kind: "slots", slots } : { kind: "maybe_available" };
  }
};
