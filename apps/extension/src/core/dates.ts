const MONTHS: Record<string, number> = {
  // English
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  // French
  janvier: 1, "février": 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, "août": 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, "décembre": 12, decembre: 12,
  // German
  januar: 1, februar: 2, "märz": 3, maerz: 3, juni: 6, juli: 7, oktober: 10, dezember: 12
};

const MONTH_NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

interface Match { index: number; date: string }

/**
 * Find every date in free text, in order of appearance, as YYYY-MM-DD.
 * Numeric dates are read day-first (DD/MM/YYYY), which is what VFS and TLScontact use.
 */
export function findDates(text: string): string[] {
  const found: Match[] = [];
  const taken: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);
  const add = (m: RegExpExecArray, date: string | null) => {
    const s = m.index, e = m.index + m[0].length;
    if (!date || overlaps(s, e)) return;
    taken.push([s, e]);
    found.push({ index: s, date });
  };

  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g))
    add(m as RegExpExecArray, iso(+m[1]!, +m[2]!, +m[3]!));

  for (const m of text.matchAll(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/g))
    add(m as RegExpExecArray, iso(+m[3]!, +m[2]!, +m[1]!));

  const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|er|\\.)?\\s+(${MONTH_NAMES})\\.?,?\\s+(\\d{4})\\b`, "giu");
  for (const m of text.matchAll(dayFirst))
    add(m as RegExpExecArray, iso(+m[3]!, MONTHS[m[2]!.toLowerCase()]!, +m[1]!));

  const monthFirst = new RegExp(`\\b(${MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "giu");
  for (const m of text.matchAll(monthFirst))
    add(m as RegExpExecArray, iso(+m[3]!, MONTHS[m[1]!.toLowerCase()]!, +m[2]!));

  return found.sort((a, b) => a.index - b.index).map(f => f.date);
}

export function firstDate(text: string): string | null {
  return findDates(text)[0] ?? null;
}

export function todayIso(now: number): string {
  const d = new Date(now);
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate())!;
}
