/** Collapse whitespace and straighten quotes, keeping case. */
export function collapse(text: string): string {
  return text
    .replace(/[‘’ʼ´`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[ \s]+/g, " ")
    .trim();
}

/** Lowercased, collapsed text for phrase matching. */
export function normalize(text: string): string {
  return collapse(text).toLowerCase();
}

export function containsAny(normalizedText: string, phrases: readonly string[]): boolean {
  return phrases.some(p => normalizedText.includes(p));
}

/** Visible text of a document. Falls back to textContent where innerText isn't implemented (jsdom). */
export function documentText(doc: Document): string {
  const body = doc.body;
  if (!body) return "";
  const inner = (body as HTMLElement).innerText;
  return typeof inner === "string" ? inner : body.textContent ?? "";
}
