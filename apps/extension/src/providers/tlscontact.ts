import { collapse, containsAny } from "../core/text";
import type { PageReading } from "../core/types";
import { detectInterruption, extractTimeSlots, GENERIC_NO_SLOTS_PHRASES, hasBookingContext, pageContext, type PageContext } from "./common";
import type { ProviderAdapter } from "./types";

const TLS_NO_SLOTS = [
  ...GENERIC_NO_SLOTS_PHRASES,
  "we currently don't have any appointment slots available",
  "no slots are currently available",
  "fully booked"
];

// TLScontact centre codes look like "ngLOS2gb": origin country, city code, destination country.
const CENTRE_CODE_RE = /\b([a-z]{2}[A-Z]{3}\d?[a-z]{2})\b/;
const CENTRE_LABEL_RE = /^(?:visa )?(?:application )?cent(?:re|er)\s*:\s*(.{2,60})$/i;

function centreName(ctx: PageContext): string {
  const labelled = ctx.doc.querySelector("[data-centre], [data-center]");
  const attr = labelled?.getAttribute("data-centre") ?? labelled?.getAttribute("data-center");
  if (attr) return attr.trim();
  for (const node of ctx.doc.querySelectorAll("p, span, div, li, label, dd, h2, h3")) {
    const m = CENTRE_LABEL_RE.exec(collapse(node.textContent ?? ""));
    if (m) return m[1]!.trim();
  }
  const fromUrl = CENTRE_CODE_RE.exec(ctx.url.pathname + ctx.url.search)?.[1];
  return fromUrl ?? ctx.url.hostname;
}

export const tlscontact: ProviderAdapter = {
  id: "tlscontact",
  name: "TLScontact",
  matches: url => url.hostname === "tlscontact.com" || url.hostname.endsWith(".tlscontact.com"),
  read(doc, url): PageReading {
    const ctx = pageContext(doc, url);
    const interruption = detectInterruption(ctx);
    if (interruption) return interruption;

    if (containsAny(ctx.lower, TLS_NO_SLOTS)) return { kind: "no_slots" };

    const slots = extractTimeSlots(doc, "tlscontact", centreName(ctx));
    if (slots.length) return { kind: "slots", slots };

    return hasBookingContext(ctx) ? { kind: "maybe_available" } : { kind: "unrecognized" };
  }
};
