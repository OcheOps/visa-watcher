import type { ReadingMessage } from "./messages";
import { adapterFor } from "./providers";

(function () {
  const adapter = adapterFor(new URL(location.href));
  if (!adapter) return;

  let lastSent = "";

  function report() {
    const url = new URL(location.href);
    let reading;
    try {
      reading = adapter!.read(document, url);
    } catch (e) {
      reading = { kind: "error" as const, reason: `adapter threw: ${(e as Error).message}` };
    }
    const fingerprint = JSON.stringify(reading) + url.pathname;
    if (fingerprint === lastSent) return;
    lastSent = fingerprint;

    const msg: ReadingMessage = { type: "PAGE_READING", provider: adapter!.id, host: url.hostname, url: url.href, reading };
    chrome.runtime.sendMessage(msg).catch(() => {});
  }

  report();

  // These portals render client-side, so re-read whenever the page settles after a change.
  let timer: ReturnType<typeof setTimeout> | undefined;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(report, 2000);
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
})();
