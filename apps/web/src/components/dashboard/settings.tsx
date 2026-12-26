"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, Mail, Monitor, Puzzle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/dashboard/page-header";
import { fetcher, send } from "@/lib/client";
import { relativeTime } from "@/lib/format";
import type { Channel, SessionInfo, User } from "@/lib/types";

export function Settings() {
  return (
    <>
      <PageHeader eyebrow="Settings" title="How we reach you" />
      <div className="grid max-w-4xl gap-10">
        <Channels />
        <Sessions />
      </div>
    </>
  );
}

function Channels() {
  const [linking, setLinking] = useState(false);
  const { data, isLoading, mutate } = useSWR<{ channels: Channel[]; telegram_available: boolean }>("/v1/channels", fetcher, {
    // While the user is off in Telegram pressing Start, poll so the card flips to "connected".
    refreshInterval: linking ? 3000 : 0,
    onSuccess: d => {
      if (linking && d.channels.some(c => c.kind === "telegram")) {
        setLinking(false);
        toast.success("Telegram connected");
      }
    }
  });
  const email = data?.channels.find(c => c.kind === "email");
  const telegram = data?.channels.find(c => c.kind === "telegram");

  const setEnabled = async (c: Channel, enabled: boolean) => {
    await send("PATCH", `/v1/channels/${c.id}`, { enabled }).catch(err => toast.error(err.message));
    mutate();
  };

  const connectTelegram = async () => {
    try {
      const { url } = await send<{ url: string }>("POST", "/v1/channels/telegram/link");
      window.open(url, "_blank", "noopener");
      setLinking(true);
      setTimeout(() => setLinking(false), 15 * 60_000);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  const disconnect = async (c: Channel) => {
    await send("DELETE", `/v1/channels/${c.id}`).catch(err => toast.error(err.message));
    mutate();
    toast("Telegram disconnected");
  };

  return (
    <section className="reveal">
      <h2 className="mb-1 text-2xl">Alert channels</h2>
      <p className="mb-4 text-sm text-ink-soft">Desktop notifications come from the extension itself. These reach you when you&rsquo;re away from the laptop.</p>
      {isLoading ? (
        <Skeleton className="h-40 rounded-md" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="sheet p-5">
            <div className="flex items-start justify-between">
              <span className="flex size-10 items-center justify-center rounded-full bg-paper-deep text-go">
                <Mail className="size-5" />
              </span>
              {email && <Switch checked={email.enabled} onCheckedChange={v => setEnabled(email, v)} aria-label="Email alerts" />}
            </div>
            <h3 className="mt-4 text-xl">Email</h3>
            <p className="truncate text-sm text-ink-soft">{email?.target ?? "Not set"}</p>
          </div>

          <div className="sheet p-5">
            <div className="flex items-start justify-between">
              <span className="flex size-10 items-center justify-center rounded-full bg-paper-deep text-[#2a88c5]">
                <Send className="size-5" />
              </span>
              {telegram && <Switch checked={telegram.enabled} onCheckedChange={v => setEnabled(telegram, v)} aria-label="Telegram alerts" />}
            </div>
            <h3 className="mt-4 text-xl">Telegram</h3>
            {telegram ? (
              <div className="flex items-center justify-between">
                <p className="text-sm text-ink-soft">Connected</p>
                <Button variant="ghost" size="sm" className="text-stop hover:text-stop" onClick={() => disconnect(telegram)}>
                  Disconnect
                </Button>
              </div>
            ) : !data?.telegram_available ? (
              <p className="text-sm text-ink-soft">Not available on this server yet.</p>
            ) : linking ? (
              <p className="inline-flex items-center gap-2 text-sm text-ink-soft">
                <Loader2 className="size-4 animate-spin" /> Waiting for you to press <strong>Start</strong> in Telegram…
              </p>
            ) : (
              <>
                <p className="text-sm text-ink-soft">Fastest way to hear about a slot on your phone.</p>
                <Button size="sm" className="mt-3" onClick={connectTelegram}>
                  Connect Telegram
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function Sessions() {
  const router = useRouter();
  const me = useSWR<{ user: User; session: { id: string } }>("/v1/me", fetcher);
  const { data, isLoading, mutate } = useSWR<{ sessions: SessionInfo[] }>("/v1/sessions", fetcher);

  const revoke = async (s: SessionInfo) => {
    await send("DELETE", `/v1/sessions/${s.id}`).catch(err => toast.error(err.message));
    if (s.id === me.data?.session.id) {
      router.replace("/login");
      router.refresh();
      return;
    }
    mutate();
    toast("Signed out that device");
  };

  return (
    <section className="reveal" style={{ "--delay": "100ms" } as React.CSSProperties}>
      <h2 className="mb-1 text-2xl">Signed-in devices</h2>
      <p className="mb-4 text-sm text-ink-soft">
        Each browser extension and dashboard login. Sign out any you don&rsquo;t recognise — a signed-out extension stops sending alerts.
      </p>
      {isLoading ? (
        <Skeleton className="h-32 rounded-md" />
      ) : (
        <ul className="sheet divide-y divide-dashed divide-rule">
          {data?.sessions.map(s => {
            const current = s.id === me.data?.session.id;
            const Icon = s.client === "extension" ? Puzzle : Monitor;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <Icon className="size-5 text-ink-soft" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">
                    {s.name || (s.client === "extension" ? "Browser extension" : "Web dashboard")}
                    {current && <span className="ml-2 rounded-full bg-go/10 px-2 py-0.5 text-[11px] font-normal text-go">this browser</span>}
                  </p>
                  <p className="font-mono text-[11px] text-ink-soft">
                    Active {relativeTime(s.last_used_at)} · since {new Date(s.created_at).toLocaleDateString()}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => revoke(s)}>
                  Sign out
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
