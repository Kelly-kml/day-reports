/*!
 * 日报助手 (Day Report Assistant)
 * https://github.com/Kelly-kml/day-reports
 *
 * Copyright (c) 2026 Kelly-kml
 * Released under the MIT License.
 */
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  try {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "SHOW_FLOATING_ASSISTANT" });
    } catch (_) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
      await chrome.tabs.sendMessage(tab.id, { type: "SHOW_FLOATING_ASSISTANT" });
    }
  } catch (_) {
    await showTemporaryErrorBadge(tab.id);
  }
});

async function showTemporaryErrorBadge(tabId) {
  await chrome.action.setBadgeBackgroundColor({ color: "#b42318", tabId });
  await chrome.action.setBadgeText({ text: "!", tabId });
  setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }), 2000);
}
