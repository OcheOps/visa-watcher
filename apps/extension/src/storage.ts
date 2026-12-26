import type { SeenStore } from "./core/dedup";
import type { TabState } from "./core/engine";
import { MIN_INTERVAL_MIN } from "./core/backoff";
import { DEFAULT_SETTINGS, type Settings, type Watch } from "./core/types";

// sync: settings and watchlists (small, follows the user's Chrome profile)
// local: seen slots (survives restarts so we don't re-alert)
// session: per-tab state (tab ids are meaningless after a browser restart)

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.sync.get("settings");
  const s = { ...DEFAULT_SETTINGS, ...(settings ?? {}) } as Settings;
  return { ...s, intervalMin: Math.max(MIN_INTERVAL_MIN, Number(s.intervalMin) || DEFAULT_SETTINGS.intervalMin) };
}

export const setSettings = (settings: Settings) => chrome.storage.sync.set({ settings });

export async function getWatches(): Promise<Watch[]> {
  const { watches } = await chrome.storage.sync.get("watches");
  return Array.isArray(watches) ? watches : [];
}

export const setWatches = (watches: Watch[]) => chrome.storage.sync.set({ watches });

export async function getSeen(): Promise<SeenStore> {
  const { seen } = await chrome.storage.local.get("seen");
  return (seen as SeenStore | undefined) ?? {};
}

export const setSeen = (seen: SeenStore) => chrome.storage.local.set({ seen });

const tabKey = (tabId: number) => `tab_${tabId}`;

export async function getTabState(tabId: number): Promise<TabState | undefined> {
  const key = tabKey(tabId);
  return (await chrome.storage.session.get(key))[key] as TabState | undefined;
}

export const setTabState = (tabId: number, state: TabState) => chrome.storage.session.set({ [tabKey(tabId)]: state });

export const removeTabState = (tabId: number) => chrome.storage.session.remove(tabKey(tabId));

export async function allTabStates(): Promise<Array<[number, TabState]>> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith("tab_"))
    .map(([k, v]) => [Number(k.slice(4)), v as TabState]);
}

// ---- account (local only: the token never syncs across devices) ----

export interface Account {
  apiBase: string;
  token: string;
  email: string;
}

export async function getAccount(): Promise<Account | undefined> {
  const { account } = await chrome.storage.local.get("account");
  return account as Account | undefined;
}

export const setAccount = (account: Account) => chrome.storage.local.set({ account });
export const clearAccount = () => chrome.storage.local.remove(["account", "outbox"]);

export async function getOutbox<T>(): Promise<T[]> {
  const { outbox } = await chrome.storage.local.get("outbox");
  return Array.isArray(outbox) ? (outbox as T[]) : [];
}

export const setOutbox = <T>(outbox: T[]) => chrome.storage.local.set({ outbox });
