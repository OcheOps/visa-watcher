import type { TabState } from "./core/engine";
import type { ProviderId, Watch } from "./core/types";
import { allTabStates, getSettings, getWatches, setSettings, setWatches } from "./storage";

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
    toggle.addEventListener("change", async () => {
      await setWatches(watches.map(x => (x.id === w.id ? { ...x, enabled: toggle.checked } : x)));
    });
    const remove = el("button", { className: "link", textContent: "remove" });
    remove.addEventListener("click", async () => {
      await setWatches(watches.filter(x => x.id !== w.id));
      renderWatches();
    });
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
    const watch: Watch = {
      id: crypto.randomUUID(),
      label: str("label") ?? "Watch",
      provider: (str("provider") ?? "any") as Watch["provider"],
      centre: str("centre"),
      earliest,
      latest,
      enabled: true
    };
    await setWatches([...(await getWatches()), watch]);
    form.reset();
    renderWatches();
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

renderTabs();
renderWatches();
initWatchForm();
initSettings();
