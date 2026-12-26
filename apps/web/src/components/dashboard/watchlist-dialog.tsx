"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Mrz } from "@/components/mrz";
import { PROVIDER_NAMES } from "@/lib/format";
import type { Watchlist, WatchlistInput, WatchProvider } from "@/lib/types";

const EMPTY: WatchlistInput = { label: "", provider: "any", centre: null, earliest: null, latest: null, enabled: true };

export function WatchlistDialog({
  open,
  onOpenChange,
  initial,
  onSave
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Watchlist;
  onSave: (input: WatchlistInput) => Promise<void>;
}) {
  const [form, setForm] = useState<WatchlistInput>(initial ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof WatchlistInput>(k: K, v: WatchlistInput[K]) => setForm(f => ({ ...f, [k]: v }));
  const nullable = (v: string) => (v.trim() === "" ? null : v);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.earliest && form.latest && form.earliest > form.latest) {
      return setError("“From” must be on or before the deadline.");
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...form, label: form.label.trim() });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle className="font-display text-3xl font-normal">{initial ? "Edit watchlist" : "New watchlist"}</DialogTitle>
            <DialogDescription>Tell us which appointments are worth waking you up for.</DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor="wl-label">Name</Label>
            <Input id="wl-label" required maxLength={100} placeholder="e.g. UK visitor visa, Lagos" value={form.label} onChange={e => set("label", e.target.value)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Portal</Label>
              <Select value={form.provider} onValueChange={v => set("provider", v as WatchProvider)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(PROVIDER_NAMES) as WatchProvider[]).map(p => (
                    <SelectItem key={p} value={p}>
                      {PROVIDER_NAMES[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wl-centre">Centre contains</Label>
              <Input id="wl-centre" maxLength={100} placeholder="e.g. Lagos" value={form.centre ?? ""} onChange={e => set("centre", nullable(e.target.value))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wl-earliest">From</Label>
              <Input id="wl-earliest" type="date" value={form.earliest ?? ""} onChange={e => set("earliest", nullable(e.target.value))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wl-latest">Deadline</Label>
              <Input id="wl-latest" type="date" value={form.latest ?? ""} onChange={e => set("latest", nullable(e.target.value))} />
            </div>
          </div>
          <p className="-mt-2 text-xs text-ink-soft">Already booked? Set the deadline to your current appointment date to only hear about earlier ones.</p>

          <label className="flex items-center justify-between rounded-md border border-rule bg-paper/50 px-3 py-2.5 text-sm">
            Active
            <Switch checked={form.enabled} onCheckedChange={v => set("enabled", v)} />
          </label>

          <div className="rounded-md border border-dashed border-rule bg-paper/60 px-3 py-2.5">
            <Mrz watchlist={{ ...form, label: form.label || "UNTITLED" }} />
          </div>

          {error && <p role="alert" className="text-sm text-stop">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {initial ? "Save changes" : "Create watchlist"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
