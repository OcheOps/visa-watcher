"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Mrz } from "@/components/mrz";
import { Stamp } from "@/components/stamp";
import { PageHeader } from "@/components/dashboard/page-header";
import { WatchlistDialog } from "@/components/dashboard/watchlist-dialog";
import { fetcher, send } from "@/lib/client";
import { providerName, windowText } from "@/lib/format";
import type { Watchlist, WatchlistInput } from "@/lib/types";

export function Watchlists() {
  const { data, isLoading, mutate } = useSWR<{ watchlists: Watchlist[] }>("/v1/watchlists", fetcher);
  const [editing, setEditing] = useState<Watchlist | "new" | null>(null);
  const list = data?.watchlists ?? [];

  const save = async (input: WatchlistInput) => {
    if (editing === "new") {
      await send("POST", "/v1/watchlists", input);
      toast.success("Watchlist created");
    } else if (editing) {
      await send("PUT", `/v1/watchlists/${editing.id}`, input);
      toast.success("Watchlist saved");
    }
    await mutate();
  };

  const toggle = async (w: Watchlist, enabled: boolean) => {
    await mutate(
      async current => {
        const updated = await send<Watchlist>("PUT", `/v1/watchlists/${w.id}`, { ...w, enabled });
        return { watchlists: (current?.watchlists ?? []).map(x => (x.id === w.id ? updated : x)) };
      },
      { optimisticData: { watchlists: list.map(x => (x.id === w.id ? { ...x, enabled } : x)) }, rollbackOnError: true }
    ).catch(err => toast.error(err.message));
  };

  const remove = async (w: Watchlist) => {
    await send("DELETE", `/v1/watchlists/${w.id}`).catch(err => toast.error(err.message));
    await mutate();
    toast(`Removed “${w.label}”`);
  };

  return (
    <>
      <PageHeader eyebrow="Watchlists" title="What to watch for">
        <Button onClick={() => setEditing("new")}>
          <Plus className="size-4" /> New watchlist
        </Button>
      </PageHeader>

      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2">
          <Skeleton className="h-56 rounded-md" />
          <Skeleton className="h-56 rounded-md" />
        </div>
      ) : list.length === 0 ? (
        <div className="sheet perforated reveal max-w-xl p-8">
          <Stamp tone="calm">All slots</Stamp>
          <h2 className="mt-5 text-3xl">No watchlists — so every slot counts</h2>
          <p className="mt-3 text-ink-soft">
            Right now you&rsquo;ll hear about any future appointment on any portal you have open. Add a watchlist to narrow it to a centre or a date window.
          </p>
          <Button className="mt-6" onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Create your first watchlist
          </Button>
        </div>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2">
          {list.map((w, i) => (
            <li
              key={w.id}
              className={`sheet perforated reveal flex flex-col transition-opacity ${w.enabled ? "" : "opacity-60"}`}
              style={{ "--delay": `${i * 60}ms` } as React.CSSProperties}
            >
              <div className="flex items-start justify-between gap-3 p-5 pb-3">
                <div className="min-w-0">
                  <p className="eyebrow">{providerName(w.provider)}</p>
                  <h3 className="mt-1 truncate text-2xl leading-tight" title={w.label}>
                    {w.label}
                  </h3>
                </div>
                <Switch checked={w.enabled} onCheckedChange={v => toggle(w, v)} aria-label={w.enabled ? "Pause watchlist" : "Resume watchlist"} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 px-5 text-sm">
                <dt className="text-ink-soft">Dates</dt>
                <dd>{windowText(w)}</dd>
                <dt className="text-ink-soft">Centre</dt>
                <dd className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 text-ink-soft" />
                  {w.centre ?? "Any centre"}
                </dd>
              </dl>
              <div className="mt-auto flex items-center justify-between px-5 pt-4 pb-2">
                <Stamp tone={w.enabled ? "go" : "quiet"} className="text-[10px]">
                  {w.enabled ? "Active" : "Paused"}
                </Stamp>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setEditing(w)}>
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button variant="ghost" size="sm" className="text-stop hover:text-stop" onClick={() => remove(w)}>
                    <Trash2 className="size-3.5" /> Remove
                  </Button>
                </div>
              </div>
              <div className="border-t border-dashed border-rule bg-paper/60 px-5 py-3">
                <Mrz watchlist={w} />
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <WatchlistDialog
          key={editing === "new" ? "new" : editing.id}
          open
          onOpenChange={open => !open && setEditing(null)}
          initial={editing === "new" ? undefined : editing}
          onSave={save}
        />
      )}
    </>
  );
}
