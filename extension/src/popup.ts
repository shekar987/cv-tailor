// Popup: connection state and the practice switch.
import { loadCredential, clearCredential, practiceOnly } from "./lib/storage.ts";

const byId = (id: string) => document.getElementById(id)!;
const open = () => void chrome.tabs.create({ url: "https://jobhuntz.app/agent" });

async function init() {
  const connected = !!(await loadCredential());
  byId(connected ? "state-connected" : "state-disconnected").hidden = false;
  byId("btn-go-connect").addEventListener("click", open);
  byId("btn-open-agent").addEventListener("click", open);
  byId("btn-disconnect").addEventListener("click", async () => {
    await clearCredential();
    window.close();
  });
  const practice = byId("practice-toggle") as HTMLInputElement;
  practice.checked = await practiceOnly();
  practice.addEventListener("change", () => void chrome.storage.local.set({ jh_practice: practice.checked }));
}

init().catch(console.error);
