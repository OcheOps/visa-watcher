import { evaluate, refreshable, type TabState } from "./core/engine";
import type { PageReading } from "./core/types";
import type { ReadingMessage } from "./messages";
import { notificationFor } from "./notify";
import { allTabStates, getSeen, getSettings, getTabState, getWatches, removeTabState, setSeen, setTabState } from "./storage";
import { flushOutbox, pullWatches, queueReading, toPayload } from "./sync";

const TICK = "visawatch-tick";
/** A reloaded tab that hasn't reported back within this long counts as a failed check. */
const REPORT_TIMEOUT_MS = 2 * 60_000;

function ensureTick() {
  chrome.alarms.create(TICK, { periodInMinutes: 1 });
}
chrome.runtime.onInstalled.addListener(ensureTick);
chrome.runtime.onStartup.addListener(ensureTick);

// Readings from several tabs can arrive together; process them one at a time so
// read-modify-write on the shared seen-slots store doesn't race.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
}

async function apply(tabId: number, reading: PageReading, meta: Pick<TabState, "provider" | "host" | "url">) {
  const [prev, settings, watches, seen] = await Promise.all([getTabState(tabId), getSettings(), getWatches(), getSeen()]);
  const out = evaluate({ prev, reading, ...meta, now: Date.now(), watches, seen, settings });
  await Promise.all([setTabState(tabId, out.state), setSeen(out.seen)]);
  for (const alert of out.alerts) {
    chrome.notifications.create(`${alert.kind}:${tabId}:${Date.now()}`, notificationFor(alert, meta.host));
  }
  // Server-side alerts (Telegram/email) and the "browser stopped reporting" check need every reading.
  await queueReading(toPayload(reading, out.state)).catch(() => {});
}

const WATCH_SYNC_EVERY_MS = 10 * 60_000;
let lastWatchSync = 0;

chrome.runtime.onMessage.addListener((msg: ReadingMessage, sender) => {
  if (msg?.type !== "PAGE_READING" || sender.tab?.id === undefined) return;
  const tabId = sender.tab.id;
  serial(() => apply(tabId, msg.reading, { provider: msg.provider, host: msg.host, url: msg.url }));
});

async function focusedActiveTabId(): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab) return undefined;
  const win = await chrome.windows.get(tab.windowId);
  return win.focused ? tab.id : undefined;
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== TICK) return;
  serial(async () => {
    const now = Date.now();
    await flushOutbox().catch(() => {});
    if (now - lastWatchSync > WATCH_SYNC_EVERY_MS) {
      lastWatchSync = now;
      await pullWatches();
    }
    const inUse = await focusedActiveTabId();
    for (const [tabId, state] of await allTabStates()) {
      const tab = await chrome.tabs.get(tabId).catch(() => undefined);
      if (!tab) {
        await removeTabState(tabId);
        continue;
      }
      if (state.awaitingSince && now - state.awaitingSince > REPORT_TIMEOUT_MS) {
        await apply(tabId, { kind: "error", reason: "page did not respond after reload" }, state);
        continue;
      }
      if (state.awaitingSince || state.nextRefreshAt === null || state.nextRefreshAt > now) continue;
      // Don't reload the page out from under someone who is looking at it.
      if (tabId === inUse) continue;
      await setTabState(tabId, { ...state, awaitingSince: now });
      await chrome.tabs.reload(tabId);
    }
  });
});

// Settings changes (interval, auto-refresh) take effect on the next reading; pull the
// next refresh forward if the new interval is shorter.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes.settings) return;
  serial(async () => {
    const settings = await getSettings();
    const now = Date.now();
    for (const [tabId, state] of await allTabStates()) {
      if (!refreshable(state.status)) continue;
      if (!settings.autoRefresh) await setTabState(tabId, { ...state, nextRefreshAt: null });
      else if (state.nextRefreshAt === null || state.nextRefreshAt > now + settings.intervalMin * 60_000)
        await setTabState(tabId, { ...state, nextRefreshAt: now + settings.intervalMin * 60_000 });
    }
  });
});

chrome.notifications.onClicked.addListener(async id => {
  const tabId = Number(id.split(":")[1]);
  if (Number.isInteger(tabId)) {
    try {
      const tab = await chrome.tabs.update(tabId, { active: true });
      if (tab) await chrome.windows.update(tab.windowId, { focused: true });
    } catch {
      // Tab was closed since the notification fired.
    }
  }
  chrome.notifications.clear(id);
});

chrome.tabs.onRemoved.addListener(tabId => {
  serial(() => removeTabState(tabId));
});
