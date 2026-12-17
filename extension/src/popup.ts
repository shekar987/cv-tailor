// Popup logic — reads connected state and exposes the "Submit for real" toggle.

import { loadCredential, clearCredential } from "./lib/storage.ts";

import { boards, boardOf } from "../../src/lib/agent/oneClick.ts";

const host = new URLSearchParams(location.search).get("board");
if (host && Object.hasOwn(boards, host)) {
  const button = document.createElement("button");
  button.textContent = "Allow Jobhuntz to fill forms on " + host;
  button.onclick = async () => {
    const origins = Object.keys(boards)
      .filter((x) => boardOf("https://" + x) === boardOf("https://" + host))
      .map((x) => "https://" + x + "/*");
    if (await chrome.permissions.request({ origins })) window.close();
  };
  document.body.prepend(button);
}

const SUBMIT_KEY = "jh_submit_real";

async function init() {
  const cred = await loadCredential();
  const connected = document.getElementById("state-connected")!;
  const disconnected = document.getElementById("state-disconnected")!;

  if (cred) {
    connected.style.display = "block";
    disconnected.style.display = "none";

    const label = document.getElementById("device-label")!;
    label.textContent = `Connected · device ${cred.deviceId.slice(0, 8)}`;

    const toggle = document.getElementById("submit-toggle") as HTMLInputElement;
    const warn = document.getElementById("dry-run-note")!;

    // Load saved preference
    const stored = (await chrome.storage.local.get(SUBMIT_KEY))[SUBMIT_KEY] as boolean | undefined;
    toggle.checked = stored ?? false;
    warn.textContent = toggle.checked
      ? "⚠ Submit for real is ON. Forms will be submitted."
      : "Dry run: form fills but nothing is submitted.";

    toggle.addEventListener("change", async () => {
      await chrome.storage.local.set({ [SUBMIT_KEY]: toggle.checked });
      warn.textContent = toggle.checked
        ? "⚠ Submit for real is ON. Forms will be submitted."
        : "Dry run: form fills but nothing is submitted.";
    });

    document.getElementById("btn-open-agent")!.addEventListener("click", () => {
      chrome.tabs.create({ url: "https://jobhuntz.app/agent" });
    });

    document.getElementById("btn-disconnect")!.addEventListener("click", async () => {
      await clearCredential();
      window.close();
    });
  } else {
    connected.style.display = "none";
    disconnected.style.display = "block";

    document.getElementById("btn-go-connect")!.addEventListener("click", () => {
      chrome.tabs.create({ url: "https://jobhuntz.app/agent" });
    });
  }
}

init().catch(console.error);
