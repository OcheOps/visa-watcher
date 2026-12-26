import { mrzLines } from "@/lib/format";
import type { Watchlist } from "@/lib/types";

export function Mrz({ watchlist }: { watchlist: Pick<Watchlist, "provider" | "centre" | "earliest" | "latest" | "enabled" | "label"> }) {
  const [a, b] = mrzLines(watchlist);
  return (
    <div className="mrz" aria-hidden>
      <div>{a}</div>
      <div>{b}</div>
    </div>
  );
}
