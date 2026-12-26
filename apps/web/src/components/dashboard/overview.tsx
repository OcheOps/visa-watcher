"use client";

import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, ExternalLink } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Stamp } from "@/components/stamp";
import { fetcher } from "@/lib/client";
import { ALERT_TITLES, ALERT_TONE, STATUS, formatSlot, monitorState, providerName, relativeTime } from "@/lib/format";
import type { Alert, Monitor, Watchlist } from "@/lib/types";

const LIVE = { refreshInterval: 30_000, revalidateOnFocus: true };

export function Overview() {
  const monitors = useSWR<{ monitors: Monitor[] }>("/v1/monitors", fetcher, LIVE);
  const alerts = useSWR<{ alerts: Alert[] }>("/v1/alerts?limit=5", fetcher, LIVE);
  const watchlists = useSWR<{ watchlists: Watchlist[] }>("/v1/watchlists", fetcher);

  const list = monitors.data?.monitors ?? [];
  const active = watchlists.data?.watchlists.filter(w => w.enabled).length ?? 0;

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_18rem]">
      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-2xl">Portals being watched</h2>
          <span className="eyebrow">Live<span className="hidden sm:inline"> · refreshes every 30s</span></span>
        </div>
        {monitors.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 rounded-md" />
            <Skeleton className="h-28 rounded-md" />
          </div>
        ) : list.length === 0 ? (
          <GettingStarted />
        ) : (
          <ul className="space-y-3">
            {list.map((m, i) => (
              <MonitorRow key={m.id} monitor={m} index={i} />
            ))}
          </ul>
        )}
      </section>

      <aside className="space-y-8">
        <div className="sheet perforated reveal p-5" style={{ "--delay": "120ms" } as React.CSSProperties}>
          <p className="eyebrow">Watchlists</p>
          <p className="mt-2 font-display text-5xl leading-none">{watchlists.isLoading ? "–" : active}</p>
          <p className="mt-1 text-sm text-ink-soft">{active === 1 ? "active watchlist" : "active watchlists"}</p>
          {!watchlists.isLoading && active === 0 && (
            <p className="mt-3 text-xs text-ink-soft">With none, you&rsquo;re alerted about every future slot.</p>
          )}
          <Link href="/dashboard/watchlists" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-go hover:underline">
            Manage <ArrowRight className="size-3.5" />
          </Link>
        </div>

        <div className="reveal" style={{ "--delay": "200ms" } as React.CSSProperties}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-2xl">Latest alerts</h2>
            <Link href="/dashboard/alerts" className="text-xs text-go hover:underline">
              All
            </Link>
          </div>
          {alerts.isLoading ? (
            <Skeleton className="h-40 rounded-md" />
          ) : !alerts.data?.alerts.length ? (
            <p className="text-sm text-ink-soft">No alerts yet. When a slot opens you&rsquo;ll see it here and get a message.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-dashed border-rule pl-4">
              {alerts.data.alerts.map(a => (
                <li key={a.id} className="relative">
                  <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-paper" style={{ background: `var(--${ALERT_TONE[a.kind] === "go" ? "go" : ALERT_TONE[a.kind] === "warn" ? "warn" : "stop"})` }} />
                  <p className="text-sm font-medium">{ALERT_TITLES[a.kind]}</p>
                  <p className="text-xs text-ink-soft">
                    {a.payload.slots?.[0] ? `${a.payload.slots[0].centre} · ${formatSlot(a.payload.slots[0])}` : providerName(a.payload.provider)}
                  </p>
                  <p className="font-mono text-[10.5px] text-ink-soft/80">{relativeTime(a.created_at)}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>
    </div>
  );
}

function MonitorRow({ monitor: m, index }: { monitor: Monitor; index: number }) {
  const state = monitorState(m);
  const s = STATUS[state];
  return (
    <li className="sheet reveal overflow-hidden" style={{ "--delay": `${index * 70}ms` } as React.CSSProperties}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 p-5">
        <div className="min-w-0">
          <p className="eyebrow">{m.host}</p>
          <h3 className="mt-1 text-2xl leading-tight">{providerName(m.provider)}</h3>
          <p className="mt-2 max-w-md text-sm text-ink-soft">{s.says}</p>
        </div>
        <Stamp tone={s.tone} land delay={200 + index * 90}>
          {s.stamp}
        </Stamp>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-rule bg-paper/50 px-5 py-2.5 font-mono text-[11px] text-ink-soft">
        <span>
          Checked {relativeTime(m.checked_at)}
          {m.next_check_at && !m.stale && <> · next {relativeTime(m.next_check_at)}</>}
          {m.consecutive_failures > 0 && <> · {m.consecutive_failures} failed in a row</>}
        </span>
        <a href={m.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-go">
          Open portal <ExternalLink className="size-3" />
        </a>
      </div>
    </li>
  );
}

function GettingStarted() {
  const steps = [
    ["Install the extension", "Add Visa Watcher to Chrome from the apps/extension build."],
    ["Sign in from the extension", "Open its toolbar popup and sign in with this account."],
    ["Open your appointment page", "Log in to VFS Global, TLScontact or the US portal and leave the tab open."]
  ];
  return (
    <div className="sheet perforated reveal p-6">
      <Stamp tone="quiet">Not watching yet</Stamp>
      <h3 className="mt-5 text-3xl">Three steps and you&rsquo;re covered</h3>
      <ol className="mt-5 space-y-4">
        {steps.map(([title, text], i) => (
          <li key={title} className="flex gap-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-go/40 font-mono text-xs text-go">{i + 1}</span>
            <div>
              <p className="font-medium">{title}</p>
              <p className="text-sm text-ink-soft">{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 border-t border-dashed border-rule pt-4 text-xs text-ink-soft">
        Your portal login never leaves your browser. Visa Watcher only reads whether slots are showing — it never books for you.
      </p>
    </div>
  );
}
