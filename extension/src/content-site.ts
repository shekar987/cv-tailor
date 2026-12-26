import { PROTOCOL } from "../../src/lib/agent/oneClick.ts";

function hello() {
  window.postMessage({ type: "JH_EXT_HELLO", extId: chrome.runtime.id, v: PROTOCOL }, location.origin);
}
window.addEventListener("message", (e) => {
  if (e.source === window && e.origin === location.origin && e.data?.type === "JH_DISCOVER") hello();
});
hello();
