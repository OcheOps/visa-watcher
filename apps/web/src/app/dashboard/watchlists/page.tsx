import type { Metadata } from "next";
import { Watchlists } from "@/components/dashboard/watchlists";

export const metadata: Metadata = { title: "Watchlists" };

export default function WatchlistsPage() {
  return <Watchlists />;
}
