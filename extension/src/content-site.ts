// Injected on /agent pages (jobhuntz.app/agent, localhost:3000/agent).
// Announces the extension ID to the page so the page can call
// chrome.runtime.sendMessage(extId, ...) without knowing the ID in advance.

(function announceExtension() {
  // Post the extension ID to the page — the page listens for JH_EXT_HELLO
  window.postMessage(
    { type: "JH_EXT_HELLO", extId: chrome.runtime.id },
    location.origin
  );

  // Also relay JH_STATUS messages the background sends back via chrome.tabs.sendMessage
  chrome.runtime.onMessage.addListener(
    (message: { type: string; status?: unknown }) => {
      if (message.type === "JH_STATUS") {
        window.postMessage(message, location.origin);
      }
    }
  );
})();
