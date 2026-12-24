import {
  formUrl,
  allowedSite,
  validPdf,
  boardOf,
  confirmation,
  formFrame,
  boards,
} from "../../src/lib/agent/oneClick.ts";
import { shouldRenew, paired, loadCredential, saveCredential, clearCredential, submitEnabled } from "./lib/storage.ts";
import { request, report, flush } from "./lib/transport.ts";
import type { JobApplyRequest, ApplyStatus, ExtCredential, SiteMessage } from "./lib/types.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
let busy = false;

async function grant(url: string) {
  const origins = Object.keys(boards)
    .filter((host) => boardOf("https://" + host) === boardOf(url))
    .map((host) => "https://" + host + "/*");
  if (await chrome.permissions.contains({ origins })) return;
  const tab = await chrome.tabs.create({
    url: chrome.runtime.getURL("popup.html") + "?board=" + new URL(url).hostname,
  });
  for (let i = 0; i < 80; i++) {
    await pause(250);
    if (await chrome.permissions.contains({ origins })) {
      if (tab.id) await chrome.tabs.remove(tab.id).catch(() => {});
      return;
    }
  }
  throw Error("Allow access to this board and try again.");
}

async function selectForm(tabId: number, url: string) {
  for (let i = 0; i < 24; i++) {
    await pause(400);
    const tab = await chrome.tabs.get(tabId);
    if (tab.status !== "complete") continue;
    if (!tab.url || tab.url === "about:blank") continue;
    if (boardOf(tab.url) !== boardOf(url)) break;
    const frames = await chrome.scripting
      .executeScript({
        target: { tabId, allFrames: true },
        func: () => {
          const count = document.querySelectorAll(
            "form input:not([type=hidden]),form select,form textarea",
          ).length;
          return {
            url: location.href,
            score: count + (document.querySelector("form input[type=file]") ? 100 : 0),
          };
        },
      })
      .catch(() => []);
    const frame = formFrame(
      frames
        .filter((f) => f.result && boardOf(f.result.url) === boardOf(url))
        .map((f) => ({ frameId: f.frameId, result: f.result!.score })),
    );
    if (frame !== undefined) return frame;
  }
  return undefined;
}

async function evidence(tabId: number, frameId: number, url: string) {
  const frames = await chrome.scripting
    .executeScript({
      target: { tabId, allFrames: true },
      func: () => ({
        url: location.href,
        text: document.body?.innerText || "",
      }),
    })
    .catch(() => []);
  for (const frame of frames) {
    if (frame.frameId !== frameId && frame.frameId !== 0) continue;
    const page = frame.result;
    if (page && boardOf(page.url) === boardOf(url)) {
      const proof = confirmation(page.url, page.text);
      if (proof) return proof;
    }
  }
  return null;
}

async function run(job: JobApplyRequest, cred: ExtCredential): Promise<ApplyStatus> {
  const { jobId, jobUrl } = job;
  const needs = (question: string): ApplyStatus => ({
    jobId,
    status: "needs_you",
    manual: true,
    questions: [question],
  });
  const tabKey = "tab:" + jobId;
  const prior = job.resume && ((await chrome.storage.session.get(tabKey))[tabKey] as number);
  const tab = prior ? await chrome.tabs.get(prior).catch(() => null) : null;
  const destination = formUrl(jobUrl);
  if (!destination) return needs("Unsupported board");
  let tabId = tab?.url && formUrl(tab.url) === destination ? tab.id : undefined;
  if (!tabId) {
    tabId = (await chrome.tabs.create({ url: "about:blank", active: false })).id;
    if (tabId) {
      await pause(250);
      await chrome.tabs.update(tabId, { url: destination });
    }
  }
  if (!tabId) return needs("Check this form yourself");
  await chrome.storage.session.set({ [tabKey]: tabId });
  const frameId = await selectForm(tabId, jobUrl);
  if (frameId === undefined) return needs("Check this form yourself");
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files: ["content-board.js"],
  });
  async function pdf(letter: boolean) {
    const res = await request(cred, jobId, "file", { letter });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!validPdf(bytes, res.headers.get("content-type") ?? "")) throw Error("Invalid PDF");
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(raw);
  }
  try {
    job.files = { cv: await pdf(false), letter: job.letterName ? await pdf(true) : undefined };
  } catch {
    return needs("Check the tailored PDF. It could not be downloaded.");
  }
  const send = (type: string) => chrome.tabs.sendMessage(tabId, { type, job }, { frameId });
  const filled = await send("JH_FILL");
  if (!filled?.questions) return needs("Check this form yourself");
  if (filled.questions.length) return { ...filled, jobId, status: "needs_you" };
  if (job.resume || job.decisions?.length) return { status: "filled_dry_run", jobId };
  if (await evidence(tabId, frameId, jobUrl)) return needs("A confirmation already exists. Check the job tab");
  const active = await (await request(cred, jobId, "active")).json();
  if (!active.ok || (await loadCredential())?.deviceId !== cred.deviceId) throw Error("Device disconnected");
  if (!(await submitEnabled())) return { status: "filled_dry_run", jobId };
  const uncertain: ApplyStatus = { jobId, status: "check_needed" };
  // Across a restart after authorisation, err on the side of checking manually.
  await chrome.storage.local.set({ ["pending:" + cred.userId + ":" + jobId]: uncertain });
  if (!(await submitEnabled())) return { status: "filled_dry_run", jobId };
  const clicked = await send("JH_CLICK").catch(() => null);
  if (clicked?.questions) return { ...clicked, status: "needs_you", jobId };
  if (!clicked?.clicked) return uncertain;
  for (let i = 0; i < 20; i++) {
    await pause(400);
    const proof = await evidence(tabId, frameId, jobUrl);
    if (proof) return { jobId, status: "submitted", ...proof };
  }
  return uncertain;
}

async function apply(job: JobApplyRequest, origin: string) {
  if (busy) throw Error("Another application is being filled.");
  busy = true;
  try {
    const cred = await loadCredential();
    if (!cred || cred.origin !== origin || cred.userId !== job.userId || !boardOf(job.jobUrl))
      throw Error("Reconnect on Jobhuntz.");
    await flush();
    await grant(job.jobUrl);
    const claim = await (await request(cred, job.jobId, "claim", { resume: job.resume })).json();
    if (claim.url !== job.jobUrl) throw Error("The job changed. Refresh the queue.");
    await chrome.storage.local.set({
      ["pending:" + cred.userId + ":" + job.jobId]: {
        jobId: job.jobId,
        status: "needs_you",
        manual: true,
        questions: ["Filling was interrupted. Check the job tab before continuing."],
      },
    });
    const result = await run(job, cred).catch(
      (): ApplyStatus => ({
        jobId: job.jobId,
        status: "needs_you",
        manual: true,
        questions: ["Check this form yourself"],
      }),
    );
    await report(cred, result);
    return { ok: true, status: result.status };
  } finally {
    busy = false;
  }
}

async function external(msg: SiteMessage, origin: string) {
  if (msg.type === "JH_CONNECT") {
    const res = await fetch(origin + "/api/agent/devices", {
      method: "POST",
      credentials: "include",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Jobhuntz Chrome", extensionPairing: true }),
    });
    if (!res.ok) return { ok: false };
    const { token, userId, deviceId } = await res.json();
    const credential = { token, userId, deviceId, origin, expiresAt: Date.now() + 86400000 };
    if (!paired(credential)) return { ok: false };
    await saveCredential(credential);
    return { ok: true, deviceId };
  }
  if (msg.type === "JH_PAIRED") {
    const cred = await loadCredential(true);
    if (!cred || cred.origin !== origin) return { ok: false };
    if (!busy && shouldRenew(cred, origin)) {
      const res = await fetch(origin + "/api/agent/devices", {
        method: "POST", credentials: "include", redirect: "error",
        headers: { "content-type": "application/json", "x-jh-device": cred.token },
        body: JSON.stringify({ renewId: cred.deviceId }),
      });
      if (!res.ok) return { ok: false };
      const renewed = await res.json();
      if (renewed.deviceId !== cred.deviceId || renewed.userId !== cred.userId || !renewed.token)
        return { ok: false };
      await saveCredential({ ...cred, token: renewed.token, expiresAt: Date.now() + 86400000 });
    }
    if (!busy) await flush();
    return { ok: true, deviceId: cred.deviceId };
  }
  if (msg.type === "JH_DISCONNECT") {
    if ((await loadCredential(true))?.deviceId === msg.deviceId) await clearCredential();
    return { ok: true };
  }
  if (msg.type === "JH_APPLY") return apply(msg.job, origin);
  return { ok: false };
}
chrome.runtime.onMessageExternal.addListener((msg: SiteMessage, sender, send) => {
  const origin = sender.origin ?? "";
  if (!allowedSite(origin) || sender.frameId !== 0 || !sender.url || new URL(sender.url).pathname !== "/agent")
    return false;
  external(msg, origin).then(send, (e) => send({ ok: false, error: e.message }));
  return true;
});
chrome.runtime.onStartup.addListener(() => {
  void flush().catch(() => {});
});
