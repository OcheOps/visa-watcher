import type { TabState } from "./core/engine";
import type { ProviderId, Watch } from "./core/types";
import { api, ApiError, normaliseApiBase, originPattern } from "./api";
import { allTabStates, clearAccount, getAccount, getSettings, getWatches, setAccount, setSettings } from "./storage";
import { addWatch, adoptWatchesAfterSignIn, removeWatch, updateWatch } from "./sync";

const STATUS_LABELS: Record<TabState["status"], string> = {
  slots: "Slots found",
  no_slots: "No slots",
  maybe_available: "Slot may be available",
  session_expired: "Session expired — log in again",
  blocked: "CAPTCHA / bot check — needs you",
  error: "Check failed",
  unrecognized: "Not an appointment page"
};

const PROVIDER_LABELS: Record<ProviderId | "any", string> = {
  any: "Any provider",
  vfs: "VFS Global",
  tlscontact: "TLScontact",
  generic: "US (ais.usvisa-info.com)"
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

async function renderTabs() {
  const container = document.getElementById("tabs")!;
  const states = (await allTabStates()).sort((a, b) => b[1].checkedAt - a[1].checkedAt);
  if (!states.length) return;

  const list = el("ul", { className: "tabs" });
  for (const [, s] of states) {
    const lines: Array<Node | string> = [
      el("div", { className: "host" }, s.host),
      el("div", { className: `status ${s.status}` }, STATUS_LABELS[s.status] + (s.detail ? ` (${s.detail})` : ""))
    ];
    if (s.slots?.length) {
      const earliest = [...s.slots].sort((a, b) => a.date.localeCompare(b.date))[0]!;
      lines.push(el("div", {}, `Earliest: ${earliest.date}${earliest.time ? " " + earliest.time : ""} · ${earliest.centre}`));
    }
    const next = s.awaitingSince ? "reloading…" : s.nextRefreshAt ? `next check ${time(s.nextRefreshAt)}` : "auto-refresh paused";
    lines.push(el("div", { className: "muted" }, `Checked ${time(s.checkedAt)} · ${next}`));
    list.append(el("li", {}, ...lines));
  }
  container.replaceChildren(list);
}

async function renderWatches() {
  const watches = await getWatches();
  const list = document.getElementById("watch-list")!;
  if (!watches.length) {
    list.replaceChildren(el("p", { className: "muted" }, "No watches yet — you'll be alerted about every future slot."));
    return;
  }
  const ul = el("ul", { className: "watches" });
  for (const w of watches) {
    const range = [w.earliest && `from ${w.earliest}`, w.latest && `by ${w.latest}`].filter(Boolean).join(" ");
    const desc = [PROVIDER_LABELS[w.provider], w.centre && `“${w.centre}”`, range].filter(Boolean).join(" · ");
    const toggle = el("input", { type: "checkbox", checked: w.enabled, title: "Enabled" });
    toggle.addEventListener("change", () => guarded(() => updateWatch({ ...w, enabled: toggle.checked })));
    const remove = el("button", { className: "link", textContent: "remove" });
    remove.addEventListener("click", () => guarded(() => removeWatch(w.id)));
    ul.append(el("li", {}, toggle, " ", el("strong", {}, w.label), el("div", { className: "muted" }, desc), remove));
  }
  list.replaceChildren(ul);
}

function initWatchForm() {
  const form = document.getElementById("watch-form") as HTMLFormElement;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const data = new FormData(form);
    const str = (k: string) => String(data.get(k) ?? "").trim() || undefined;
    const earliest = str("earliest");
    const latest = str("latest");
    const error = document.getElementById("watch-error")!;
    if (earliest && latest && earliest > latest) {
      error.textContent = "“From” must be before the deadline.";
      return;
    }
    error.textContent = "";
    const watch: Omit<Watch, "id"> = {
      label: str("label") ?? "Watch",
      provider: (str("provider") ?? "any") as Watch["provider"],
      centre: str("centre"),
      earliest,
      latest,
      enabled: true
    };
    await guarded(async () => {
      await addWatch(watch);
      form.reset();
    });
  });
}

async function initSettings() {
  const settings = await getSettings();
  const interval = document.getElementById("intervalMin") as HTMLInputElement;
  const toggle = document.getElementById("autoRefresh") as HTMLInputElement;
  interval.value = String(settings.intervalMin);
  toggle.checked = settings.autoRefresh;
  const save = async () => {
    const v = Math.max(1, Math.round(Number(interval.value) || 5));
    interval.value = String(v);
    await setSettings({ intervalMin: v, autoRefresh: toggle.checked });
  };
  interval.addEventListener("change", save);
  toggle.addEventListener("change", save);
}

/** Run an edit, surface API errors in the popup, and re-render watches. */
async function guarded(fn: () => Promise<void>) {
  const error = document.getElementById("watch-error")!;
  error.textContent = "";
  try {
    await fn();
  } catch (e) {
    error.textContent = e instanceof Error ? e.message : String(e);
  }
  await renderWatches();
}

// ---- account ----

function setAccountError(msg: string) {
  document.getElementById("account-error")!.textContent = msg;
}

async function renderAccount() {
  const account = await getAccount();
  const signedOut = document.getElementById("signed-out")!;
  const signedIn = document.getElementById("signed-in")!;
  signedOut.hidden = !!account;
  signedIn.hidden = !account;
  if (!account) return;

  document.getElementById("account-email")!.textContent = account.email;
  const list = document.getElementById("channels")!;
  try {
    const { channels, telegram_available } = await api.listChannels(account.apiBase, account.token);
    const items: Node[] = channels.map(c =>
      el("li", {}, `${c.kind === "email" ? "Email" : "Telegram"}: ${c.kind === "email" ? c.target : "connected"}${c.enabled ? "" : " (off)"}`)
    );
    if (telegram_available && !channels.some(c => c.kind === "telegram")) {
      const connect = el("button", { textContent: "Connect Telegram" });
      connect.addEventListener("click", async () => {
        try {
          const { url } = await api.telegramLink(account.apiBase, account.token);
          chrome.tabs.create({ url });
        } catch (e) {
          setAccountError((e as Error).message);
        }
      });
      items.push(el("li", {}, connect, el("div", { className: "muted" }, "Opens Telegram; press Start to link this account.")));
    }
    list.replaceChildren(el("ul", {}, ...items));
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      await clearAccount();
      return renderAccount();
    }
    list.replaceChildren(el("p", { className: "muted" }, `Couldn't reach the server: ${(e as Error).message}`));
  }
}

function initAccountForm() {
  const form = document.getElementById("account-form") as HTMLFormElement;
  const submit = async (mode: "login" | "register") => {
    setAccountError("");
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    let apiBase: string;
    try {
      apiBase = normaliseApiBase(String(data.get("apiBase") ?? ""));
    } catch (e) {
      return setAccountError((e as Error).message);
    }
    // Must run in the click handler: Chrome only grants host permissions on a user gesture.
    const granted = await chrome.permissions.request({ origins: [originPattern(apiBase)] });
    if (!granted) return setAccountError("Permission to reach the server was denied.");
    try {
      const res = mode === "login" ? await api.login(apiBase, email, password) : await api.register(apiBase, email, password);
      await setAccount({ apiBase, token: res.token, email: res.user.email });
      await adoptWatchesAfterSignIn();
      form.reset();
    } catch (e) {
      return setAccountError((e as Error).message);
    }
    await Promise.all([renderAccount(), renderWatches()]);
  };
  form.addEventListener("submit", e => {
    e.preventDefault();
    submit("login");
  });
  document.getElementById("register")!.addEventListener("click", () => {
    if (form.reportValidity()) submit("register");
  });
  document.getElementById("sign-out")!.addEventListener("click", async () => {
    const account = await getAccount();
    if (account) await api.logout(account.apiBase, account.token).catch(() => {});
    await clearAccount();
    await renderAccount();
  });
}

renderTabs();
renderWatches();
renderAccount();
initWatchForm();
initAccountForm();
initSettings();
