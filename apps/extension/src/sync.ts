import { api, fromServer, outboxAction, type ReadingPayload } from "./api";
import type { TabState } from "./core/engine";
import type { PageReading, Watch } from "./core/types";
import { clearAccount, getAccount, getOutbox, getWatches, setOutbox, setWatches } from "./storage";

const OUTBOX_MAX = 200;

export function toPayload(reading: PageReading, state: TabState): ReadingPayload {
  return {
    client_reading_id: crypto.randomUUID(),
    provider: state.provider,
    url: state.url,
    status: reading.kind,
    detail: reading.kind === "error" ? reading.reason : undefined,
    slots: reading.kind === "slots" ? reading.slots : undefined,
    observed_at: new Date(state.checkedAt).toISOString(),
    next_check_at: state.nextRefreshAt ? new Date(state.nextRefreshAt).toISOString() : undefined
  };
}

/** Queue a reading for the server (if signed in) and try to send everything queued. */
export async function queueReading(payload: ReadingPayload): Promise<void> {
  if (!(await getAccount())) return;
  const outbox = await getOutbox<ReadingPayload>();
  outbox.push(payload);
  // Oldest readings are the least useful; drop them first when offline for a long time.
  await setOutbox(outbox.slice(-OUTBOX_MAX));
  await flushOutbox();
}

export async function flushOutbox(): Promise<void> {
  const account = await getAccount();
  if (!account) return;
  const outbox = await getOutbox<ReadingPayload>();
  const remaining: ReadingPayload[] = [];
  for (let i = 0; i < outbox.length; i++) {
    const item = outbox[i]!;
    try {
      await api.postReading(account.apiBase, account.token, item);
    } catch (err) {
      const action = outboxAction(err);
      if (action === "signed_out") {
        await clearAccount();
        chrome.notifications.create(`account:${Date.now()}`, {
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "VisaWatch: signed out",
          message: "Your Visa Watcher account session ended. Sign in again from the toolbar popup to keep Telegram/email alerts."
        });
        return;
      }
      if (action === "retry") {
        // Keep order: stop at the first retryable failure.
        remaining.push(...outbox.slice(i));
        break;
      }
    }
  }
  await setOutbox(remaining);
}

/** Pull watchlists from the server into local storage (the server is the source of truth when signed in). */
export async function pullWatches(): Promise<void> {
  const account = await getAccount();
  if (!account) return;
  try {
    const list = await api.listWatchlists(account.apiBase, account.token);
    await setWatches(list.map(fromServer));
  } catch (err) {
    if (outboxAction(err) === "signed_out") await clearAccount();
  }
}

/** On first sign-in, upload local watches if the server has none, then adopt the server's list. */
export async function adoptWatchesAfterSignIn(): Promise<void> {
  const account = await getAccount();
  if (!account) return;
  const server = await api.listWatchlists(account.apiBase, account.token);
  if (server.length === 0) {
    for (const w of await getWatches()) {
      const { id: _id, ...rest } = w;
      await api.createWatchlist(account.apiBase, account.token, rest);
    }
  }
  await pullWatches();
}

// ---- watch edits from the popup: server first when signed in, local otherwise ----

export async function addWatch(w: Omit<Watch, "id">): Promise<void> {
  const account = await getAccount();
  if (account) {
    await api.createWatchlist(account.apiBase, account.token, w);
    await pullWatches();
  } else {
    await setWatches([...(await getWatches()), { ...w, id: crypto.randomUUID() }]);
  }
}

export async function updateWatch(w: Watch): Promise<void> {
  const account = await getAccount();
  if (account) {
    await api.replaceWatchlist(account.apiBase, account.token, w);
    await pullWatches();
  } else {
    await setWatches((await getWatches()).map(x => (x.id === w.id ? w : x)));
  }
}

export async function removeWatch(id: string): Promise<void> {
  const account = await getAccount();
  if (account) {
    await api.deleteWatchlist(account.apiBase, account.token, id);
    await pullWatches();
  } else {
    await setWatches((await getWatches()).filter(x => x.id !== id));
  }
}
