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
  "error 1005",
  "error 1015",
  "error 1020",
  "has banned the autonomous system number",
  "403 forbidden",
  "429 too many requests"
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
  "temporarily unavailable",
  "page can't be found",
  "page could not be found",
  "this page doesn't exist",
  "la page demandée n'existe pas",
  "page introuvable",
  "seite nicht gefunden",
  "página no encontrada"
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

// Whole words only: substring matching let "termin" match "terminal" in a cookie banner and turned
// a 404 page into "slot may be available" (found against a real TLScontact page).
const BOOKING_CONTEXT_RE = /(?<![\p{L}\p{N}])(appointments?|schedul(?:e|ed|ing)|reschedul(?:e|ing)|slots?|termine?|terminvereinbarung|rendez-vous|créneaux?|citas?|booking|book an appointment)(?![\p{L}\p{N}])/iu;

/** Full-page interstitials (Cloudflare "Just a moment…" and friends). */
const CHALLENGE_PAGE_SELECTORS = "#challenge-form, #cf-challenge-running, #challenge-stage, #cf-please-wait";

const CAPTCHA_FRAME_SELECTOR = [
  "iframe[src*='recaptcha/api2/anchor']",
  "iframe[src*='recaptcha/api2/bframe']",
  "iframe[src*='recaptcha/enterprise/anchor']",
  "iframe[src*='hcaptcha.com']",
  "iframe[src*='challenges.cloudflare.com']"
].join(",");

function isHidden(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = (node.getAttribute("style") ?? "").replace(/\s+/g, "").toLowerCase();
    if (style.includes("display:none") || style.includes("visibility:hidden")) return true;
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return true;
    const size = node.getAttribute("data-size");
    if (size === "invisible") return true;
  }
  return false;
}

/**
 * A CAPTCHA the user actually has to solve. Many sites run reCAPTCHA v3 / invisible Turnstile on
 * every page to score traffic silently; those must not count, or every check would read "blocked".
 */
export function hasInteractiveCaptcha(doc: Document): boolean {
  if (doc.querySelector(CHALLENGE_PAGE_SELECTORS)) return true;
  for (const frame of doc.querySelectorAll(CAPTCHA_FRAME_SELECTOR)) {
    const src = frame.getAttribute("src") ?? "";
    if (/[?&]size=invisible\b/.test(src)) continue;
    if (isHidden(frame)) continue;
    return true;
  }
  return false;
}

/** Bare JSON error bodies, e.g. VFS's `{"code":"403214","description":""}` bot block. */
function jsonErrorPage(text: string): PageReading | null {
  const t = text.trim();
  if (!t.startsWith("{") || t.length > 500) return null;
  try {
    const body = JSON.parse(t) as Record<string, unknown>;
    const code = String(body.code ?? body.status ?? body.statusCode ?? "");
    if (/^(403|429)/.test(code)) return { kind: "blocked" };
    return { kind: "error", reason: `unexpected response${code ? ` (code ${code})` : ""}` };
  } catch {
    return null;
  }
}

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
  const json = jsonErrorPage(ctx.text);
  if (json) return json;
  if (hasInteractiveCaptcha(ctx.doc) || containsAny(ctx.lower, BLOCKED_PHRASES) || containsAny(normalize(ctx.doc.title), BLOCKED_PHRASES)) {
    return { kind: "blocked" };
  }
  const title = normalize(ctx.doc.title);
  const errorPhrase = ERROR_PHRASES.find(p => ctx.lower.includes(p) || title.includes(p));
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
  return BOOKING_CONTEXT_RE.test(ctx.text);
}

export { normalize };
