"use client";

import useSWRInfinite from "swr/infinite";
import { Check, Clock, ExternalLink, Mail, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Stamp } from "@/components/stamp";
import { PageHeader } from "@/components/dashboard/page-header";
import { fetcher } from "@/lib/client";
import { ALERT_TITLES, ALERT_TONE, formatSlot, providerName } from "@/lib/format";
import type { Alert } from "@/lib/types";

const PAGE = 25;

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

export function Alerts() {
  const { data, size, setSize, isLoading, isValidating } = useSWRInfinite<{ alerts: Alert[] }>(
    (index, prev) => {
      if (index === 0) return `/v1/alerts?limit=${PAGE}`;
      const last = prev?.alerts.at(-1);
      if (!last || prev!.alerts.length < PAGE) return null;
      return `/v1/alerts?limit=${PAGE}&before=${encodeURIComponent(last.created_at)}`;
    },
    fetcher,
    { refreshInterval: 60_000 }
  );
  const alerts = data?.flatMap(p => p.alerts) ?? [];
  const hasMore = (data?.at(-1)?.alerts.length ?? 0) === PAGE;

  const groups: Array<{ day: string; items: Alert[] }> = [];
  for (const a of alerts) {
    const day = dayLabel(a.created_at);
    if (groups.at(-1)?.day !== day) groups.push({ day, items: [] });
    groups.at(-1)!.items.push(a);
  }

  return (
    <>
      <PageHeader eyebrow="Alerts" title="Everything we told you" />
      {isLoading ? (
        <Skeleton className="h-64 max-w-3xl rounded-md" />
      ) : alerts.length === 0 ? (
        <div className="sheet perforated reveal max-w-xl p-8">
          <Stamp tone="quiet">Nothing yet</Stamp>
          <p className="mt-5 text-ink-soft">
            When a slot opens, your session expires, or your browser stops checking, it&rsquo;s logged here along with whether the email or Telegram message went out.
          </p>
        </div>
      ) : (
        <div className="max-w-3xl space-y-10">
          {groups.map(g => (
            <section key={g.day} className="reveal">
              <h2 className="eyebrow mb-3">{g.day}</h2>
              <ol className="space-y-3">
                {g.items.map(a => (
                  <AlertCard key={a.id} alert={a} />
                ))}
              </ol>
            </section>
          ))}
          {hasMore && (
            <Button variant="outline" onClick={() => setSize(size + 1)} disabled={isValidating}>
              Show older alerts
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function AlertCard({ alert: a }: { alert: Alert }) {
  const p = a.payload;
  const time = new Date(a.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <li className="sheet grid gap-4 p-5 sm:grid-cols-[9rem_1fr]">
      <div className="flex items-start justify-between sm:flex-col sm:gap-3">
        <span className="font-mono text-sm text-ink-soft">{time}</span>
        <Stamp tone={ALERT_TONE[a.kind]} className="text-[10px]">
          {a.kind === "slots" ? `${p.slots?.length ?? 0} slot${p.slots?.length === 1 ? "" : "s"}` : a.kind.replace(/_/g, " ")}
        </Stamp>
      </div>
      <div className="min-w-0">
        <h3 className="text-xl leading-tight">{ALERT_TITLES[a.kind]}</h3>
        <p className="text-sm text-ink-soft">{providerName(p.provider)}{p.host ? ` · ${p.host}` : ""}</p>

        {p.slots && p.slots.length > 0 && (
          <ul className="mt-3 space-y-1 border-l-2 border-go/30 pl-3 text-sm">
            {p.slots.slice(0, 6).map((s, i) => (
              <li key={i}>
                <span className="font-medium">{s.centre}</span> — <span className="font-mono text-[13px]">{formatSlot(s)}</span>
              </li>
            ))}
            {p.slots.length > 6 && <li className="text-ink-soft">…and {p.slots.length - 6} more</li>}
          </ul>
        )}
        {p.watches && p.watches.length > 0 && <p className="mt-2 text-xs text-ink-soft">Matched: {p.watches.join(", ")}</p>}
        {a.kind === "failing" && p.reason && <p className="mt-2 text-sm text-ink-soft">Reason: {p.reason}</p>}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {a.deliveries.length === 0 && <span className="text-xs text-ink-soft">No channels were on.</span>}
          {a.deliveries.map(d => (
            <DeliveryChip key={d.channel} {...d} />
          ))}
          {p.url && (
            <a href={p.url} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 text-xs text-go hover:underline">
              Open portal <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

function DeliveryChip({ channel, status }: Alert["deliveries"][number]) {
  const Icon = channel === "email" ? Mail : Send;
  const state =
    status === "sent"
      ? { icon: Check, cls: "text-go border-go/30 bg-go/5", label: "sent" }
      : status === "dead"
        ? { icon: X, cls: "text-stop border-stop/30 bg-stop/5", label: "not sent" }
        : status === "failed"
          ? { icon: Clock, cls: "text-warn border-warn/30 bg-warn/5", label: "retrying" }
          : { icon: Clock, cls: "text-ink-soft border-rule", label: "sending" };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${state.cls}`}>
      <Icon className="size-3" />
      {channel === "email" ? "Email" : "Telegram"}
      <state.icon className="size-3" />
      <span className="sr-only">{state.label}</span>
    </span>
  );
}
