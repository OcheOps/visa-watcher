let lastStatusMap = {};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "SLOT_STATUS") {
    const origin = msg.url;
    const now = new Date().toLocaleTimeString();
    const key = `last_${origin}`;

    if (msg.available && lastStatusMap[key] !== true) {
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "Visa Slot Available!",
        message: `A slot might be open on ${origin}. Checked at ${now}.`
      });
    }

    lastStatusMap[key] = msg.available;
  }
});
