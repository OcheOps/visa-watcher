import { findDates } from "../core/dates";
import { collapse, containsAny, documentText, normalize } from "../core/text";
import type { PageReading, ProviderId, Slot } from "../core/types";

export const SESSION_EXPIRED_PHRASES = [
  "session expired",
  "session has expired",
  "session timed out",
  "session has timed out",
  "your session is about to expire",
  "please log in again",
  "please login again",
  "please sign in again",
  "sign in to continue",
  "log in to continue",
  "sitzung abgelaufen",
  "session expirée",
  "votre session a expiré",
  "sesión expirada",
  "su sesión ha caducado"
];

export const BLOCKED_PHRASES = [
  "verify you are human",
  "verifying you are human",
  "checking your browser",
  "checking if the site connection is secure",
  "just a moment...",
  "access denied",
  "you have been blocked",
  "too many requests",
  "rate limited",
  "request unsuccessful. incapsula",
  "unusual traffic",
  "error 1015",
  "error 1020"
];

export const ERROR_PHRASES = [
  "page not found",
  "service unavailable",
  "internal server error",
  "bad gateway",
  "gateway timeout",
  "something went wrong",
  "an error occurred",
  "under maintenance",
  "temporarily unavailable"
];

export const GENERIC_NO_SLOTS_PHRASES = [
  "no appointments available",
  "no appointment slots are currently available",
  "no slots available",
  "no slots are available",
  "no available slots",
  "currently no appointments",
  "currently no slots",
  "no available appointments",
  "not available at this time",
  "don't have any appointment slots available",
  "do not have any appointment slots available",
  "aucun rendez-vous n'est actuellement disponible",
  "aucun créneau disponible",
  "es sind momentan keine termine verfügbar",
  "keine termine verfügbar",
  "no hay citas disponibles"
];

export const BOOKING_CONTEXT_WORDS = ["appointment", "schedule", "slot", "termin", "rendez-vous", "créneau", "cita", "booking"];

const CAPTCHA_SELECTORS = [
  "iframe[src*='challenges.cloudflare.com']",
  "iframe[src*='recaptcha']",
  "iframe[src*='hcaptcha']",
  ".g-recaptcha",
  ".h-captcha",
  ".cf-turnstile",
  "#challenge-form",
  "#cf-challenge-running"
].join(",");

export interface PageContext {
  doc: Document;
  url: URL;
  /** Collapsed, original case */
  text: string;
  /** Collapsed, lowercased */
  lower: string;
}

export function pageContext(doc: Document, url: URL): PageContext {
  const text = collapse(documentText(doc));
  return { doc, url, text, lower: text.toLowerCase() };
}

/**
 * Login pages, bot checks and error pages, in that order. A login form is checked first
 * because portals often put a CAPTCHA on the login page itself.
 */
export function detectInterruption(ctx: PageContext): PageReading | null {
  if (!ctx.lower) return { kind: "error", reason: "empty page" };
  if (ctx.doc.querySelector("input[type='password']")) return { kind: "session_expired" };
  if (containsAny(ctx.lower, SESSION_EXPIRED_PHRASES)) return { kind: "session_expired" };
  if (ctx.doc.querySelector(CAPTCHA_SELECTORS) || containsAny(ctx.lower, BLOCKED_PHRASES)) return { kind: "blocked" };
  const errorPhrase = ERROR_PHRASES.find(p => ctx.lower.includes(p));
  if (errorPhrase) return { kind: "error", reason: errorPhrase };
  return null;
}

const TIME_RE = /^\s*([01]?\d|2[0-3])[:.h]([0-5]\d)\s*(?:-\s*\d{1,2}[:.h]\d{2}\s*)?$/;
const SLOT_ELEMENTS = "button, a, [role='button'], [role='option'], [role='gridcell'], label, li";

function isDisabled(el: Element): boolean {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") return true;
  const cls = (el.getAttribute("class") ?? "").toLowerCase();
  return /(^|[\s_-])(disabled|unavailable|booked|full|inactive)([\s_-]|$)/.test(cls);
}

function dateFromAttributes(el: Element): string | null {
  for (const attr of ["data-date", "data-day", "datetime", "aria-label", "title"]) {
    const v = el.getAttribute(attr);
    if (v) {
      const d = findDates(v)[0];
      if (d) return d;
    }
  }
  return null;
}

/** Walk up from a time button until an ancestor names exactly one date. */
function dateForSlot(el: Element): string | null {
  let node: Element | null = el;
  for (let depth = 0; node && depth < 8; depth++, node = node.parentElement) {
    const fromAttr = dateFromAttributes(node);
    if (fromAttr) return fromAttr;
    if (depth === 0) continue;
    const dates = [...new Set(findDates(collapse(node.textContent ?? "")))];
    if (dates.length === 1) return dates[0]!;
    if (dates.length > 1) {
      // Inside a multi-day container: use the nearest date heading before this element.
      return nearestPrecedingDate(el, node);
    }
  }
  return null;
}

function nearestPrecedingDate(el: Element, container: Element): string | null {
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let last: string | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (el.contains(n)) break;
    if (n.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
      const d = findDates(collapse(n.textContent ?? ""))[0];
      if (d) last = d;
    } else break;
  }
  return last;
}

/**
 * Enabled buttons/links whose text is a time (e.g. "09:30"), each paired with the date it
 * sits under. This is the common calendar-plus-time-grid layout booking pages use.
 */
export function extractTimeSlots(doc: Document, provider: ProviderId, centre: string): Slot[] {
  const slots: Slot[] = [];
  const keys = new Set<string>();
  for (const el of doc.querySelectorAll(SLOT_ELEMENTS)) {
    const label = collapse(el.textContent ?? "");
    const m = TIME_RE.exec(label);
    if (!m || isDisabled(el)) continue;
    const date = dateForSlot(el);
    if (!date) continue;
    const time = `${m[1]!.padStart(2, "0")}:${m[2]}`;
    const key = `${date} ${time}`;
    if (keys.has(key)) continue;
    keys.add(key);
    slots.push({ provider, centre, date, time });
  }
  return slots;
}

export function hasBookingContext(ctx: PageContext): boolean {
  return containsAny(ctx.lower, BOOKING_CONTEXT_WORDS);
}

export { normalize };
