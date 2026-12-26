import type { Slot, Watch } from "./types";

export function matchesWatch(slot: Slot, watch: Watch, today: string): boolean {
  if (!watch.enabled) return false;
  if (watch.provider !== "any" && watch.provider !== slot.provider) return false;
  if (watch.centre && !slot.centre.toLowerCase().includes(watch.centre.toLowerCase())) return false;
  const from = watch.earliest && watch.earliest > today ? watch.earliest : today;
  if (slot.date < from) return false;
  if (watch.latest && slot.date > watch.latest) return false;
  return true;
}

/**
 * Slots that satisfy at least one enabled watch, with the labels of the watches they matched.
 * With no enabled watches, every future slot qualifies.
 */
export function qualifyingSlots(slots: Slot[], watches: Watch[], today: string): Array<{ slot: Slot; watches: string[] }> {
  const enabled = watches.filter(w => w.enabled);
  const out: Array<{ slot: Slot; watches: string[] }> = [];
  for (const slot of slots) {
    if (enabled.length === 0) {
      if (slot.date >= today) out.push({ slot, watches: [] });
      continue;
    }
    const labels = enabled.filter(w => matchesWatch(slot, w, today)).map(w => w.label);
    if (labels.length) out.push({ slot, watches: labels });
  }
  return out;
}
