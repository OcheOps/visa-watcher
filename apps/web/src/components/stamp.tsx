import type { Tone } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A rubber-stamp status. Tilt varies by label so a page of stamps doesn't look machine-made. */
export function Stamp({ tone, children, land = false, delay = 0, className }: { tone: Tone; children: React.ReactNode; land?: boolean; delay?: number; className?: string }) {
  const label = String(children);
  const tilt = ((label.length * 7) % 5) - 3; // -3°..1°, stable per label
  return (
    <span
      className={cn("stamp", land && "stamp-land", className)}
      data-tone={tone}
      style={{ "--tilt": `${tilt}deg`, "--delay": `${delay}ms` } as React.CSSProperties}
    >
      {children}
    </span>
  );
}
