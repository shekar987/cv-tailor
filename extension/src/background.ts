// Jobhuntz extension service worker (MV3)
// Handles externally_connectable messages from the site and coordinates apply jobs.

import {
  submitEnabled,
  saveCredential,
  loadCredential,
  clearCredential,
  saveJobStatus,
  loadJobStatus,
} from "./lib/storage.ts";
import type { SiteMessage, ApplyStatus, JobApplyRequest } from "./lib/types.ts";

// Site origins allowed to send messages (externally_connectable in manifest)
const ALLOWED_ORIGINS = ["https://jobhuntz.app", "http://localhost:3000"];

function isAllowedOrigin(origin: string): boolean {
  return ALLOWED_ORIGINS.some((o) => origin === o || origin.startsWith(o));
}

// Map of jobId → tabId so we can send messages to the right tab
const applyTabs = new Map<string, number>();

// Called when the site page sends chrome.runtime.sendMessage(extId, message)
chrome.runtime.onMessageExternal.addListener(
  (message: SiteMessage, sender, sendResponse) => {
    const origin = sender.origin ?? sender.url ?? "";
    if (!isAllowedOrigin(origin)) {
      sendResponse({ error: "Unauthorised origin" });
      return false;
    }

    switch (message.type) {
      case "JH_CONNECT": {
        const { token, userId, deviceId } = message;
        const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days
        saveCredential({ token, userId, deviceId, expiresAt })
          .then(() => sendResponse({ ok: true, deviceId }))
          .catch(() => sendResponse({ error: "Storage error" }));
        return true; // async response
      }

      case "JH_DISCONNECT":
        clearCredential()
          .then(() => sendResponse({ ok: true }))
          .catch(() => sendResponse({ error: "Storage error" }));
        return true;

      case "JH_APPLY": {
        const job = message.job;
        startApplyJob(job, sender.tab?.id)
          .then((status) => sendResponse({ ok: true, status }))
          .catch((err) => sendResponse({ error: String(err) }));
        return true;
      }

      case "JH_STATUS_REQUEST": {
        loadJobStatus(message.jobId)
          .then((status) => sendResponse({ status }))
          .catch(() => sendResponse({ status: null }));
        return true;
      }

      default:
        sendResponse({ error: "Unknown message type" });
        return false;
    }
  }
);

// Messages from content scripts
chrome.runtime.onMessage.addListener(
  (message: { type: string; status?: ApplyStatus }, sender, sendResponse) => {
    if(message.type==="JH_CAN_SUBMIT"){
      submitEnabled().then(allowed=>sendResponse({allowed}));
      return true;
    }
    if (message.type === "JH_APPLY_STATUS" && message.status) {
      const status = message.status;
      saveJobStatus(status).catch(() => {});
      // Relay status back to any open /agent tabs
      broadcastStatus(status);
      sendResponse({ ok: true });
    }
    return false;
  }
);

async function startApplyJob(
  job: JobApplyRequest,
  callerTabId: number | undefined
): Promise<ApplyStatus> {
  const cred = await loadCredential();
  if (!cred) {
    return {
      jobId: job.jobId,
      status: "skipped",
      error: "Extension not connected — open /agent and click Connect",
    };
  }

  const initialStatus: ApplyStatus = { jobId: job.jobId, status: "filling" };
  await saveJobStatus(initialStatus);

  // Open the job URL in a new background tab
  const tab = await chrome.tabs.create({ url: job.jobUrl, active: false });
  if (!tab.id) {
    return { jobId: job.jobId, status: "skipped", error: "Could not open tab" };
  }

  applyTabs.set(job.jobId, tab.id);

  // Wait for the tab to finish loading, then inject the content script message
  await waitForTabLoad(tab.id);

  // Send the fill instruction to the content script
  chrome.tabs.sendMessage(tab.id, {
    type: "JH_DO_APPLY",
    job,
  });

  return initialStatus;
}

function waitForTabLoad(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    function listener(id: number, info: chrome.tabs.OnUpdatedInfo) {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    // 30-second timeout
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 30_000);
  });
}

function broadcastStatus(status: ApplyStatus): void {
  chrome.tabs.query({ url: ["https://jobhuntz.app/agent*", "http://localhost:3000/agent*"] })
    .then((tabs) => {
      for (const tab of tabs) {
        if (tab.id) {
          chrome.tabs.sendMessage(tab.id, { type: "JH_STATUS", status }).catch(() => {});
        }
      }
    })
    .catch(() => {});
}
