import {
  formUrl,
  allowedSite,
  validPdf,
  boardOf,
  confirmation,
  embeddedForm,
  formFrame,
  sameJob,
} from "../../src/lib/agent/oneClick.ts";
import { formDestination, type PanelJob } from "../../src/lib/agent/sidePanel.ts";
import { shouldRenew, paired, loadCredential, saveCredential, clearCredential, practiceOnly } from "./lib/storage.ts";
import { request, report, flush } from "./lib/transport.ts";
import { sameAnswers, type FormReview } from "./lib/formReview.ts";
import type { JobApplyRequest, ApplyStatus, ExtCredential, SiteMessage } from "./lib/types.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
/** Jobs being filled now. The page runs a few side by side. */
const running = new Set<string>();

/** Look inside the page and its frames. A frame that never answers (some security
 *  checks) would hold up the whole call, so fall back to the page itself. */
const stuckFrames = new Set<number>();
async function look<T>(tabId: number, func: () => T) {
  const target = (allFrames: boolean) => ({ tabId, ...(allFrames ? { allFrames } : { frameIds: [0] }) });
  const ask = (allFrames: boolean) => Promise.race([
    chrome.scripting.executeScript({ target: target(allFrames), func }).catch(() => null),
    pause(3000).then(() => null),
  ]);
  const all = stuckFrames.has(tabId) ? null : await ask(true);
  if (all) return all;
  stuckFrames.add(tabId);
  return (await ask(false)) ?? [];
}

const ELSEWHERE = "This employer uses its own form. Apply on its page.";
/** Wait for the form. A slow connection can take half a minute. */
async function selectForm(tabId: number, url: string): Promise<{ frameId: number } | { problem: string; moved?: boolean }> {
  const stop = Date.now() + 45000;
  let hidden = 0;
  for (let i = 0; Date.now() < stop; i++) {
    await pause(400);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return { problem: "The form’s tab was closed. Try this job again." };
    if (tab.status !== "complete" && i < 20) continue;
    // Chrome hides the address of a site we may not open: the link went on to the employer's own site.
    hidden = tab.status === "complete" && !tab.url ? hidden + 1 : 0;
    if (hidden > 5) return { problem: ELSEWHERE, moved: true };
    if (!tab.url || tab.url === "about:blank") continue;
    if (!sameJob(tab.url, url)) return { problem: ELSEWHERE, moved: true };
    const frames = await look(tabId, () => {
      const count = document.querySelectorAll("input:not([type=hidden]),select,textarea").length;
      const real = count > 2 || !!document.querySelector("input[type=email],input[type=file]");
      const closed = /\b(?:no longer (?:open|available|accepting)|job (?:not found|has closed|is closed)|position has been filled|page (?:not found|doesn.t exist))\b/i
        .test(document.body?.innerText ?? "");
      return {
        url: location.href,
        closed,
        score: real ? count + (document.querySelector("input[type=file]") ? 100 : 0) : 0,
      };
    });
    const own = frames.flatMap((f) => f.result && sameJob(f.result.url, url) ? [{ frameId: f.frameId, ...f.result }] : []);
    const frameId = formFrame(own.map((f) => ({ frameId: f.frameId, result: f.score })));
    if (frameId !== undefined) return { frameId };
    if (tab.status === "complete" && own.some((f) => f.closed)) return { problem: "This job has closed." };
  }
  return { problem: "The form did not load. Try again, or open it yourself." };
}

async function evidence(tabId: number, frameId: number, url: string) {
  const frames = await look(tabId, () => ({
    url: location.href,
    // "Thank you for applying" above a form that is still open is not proof.
    text: document.querySelector("#job-application-form") || document.querySelector("input[type=file]") || document.querySelectorAll("input:not([type=hidden]),select,textarea").length > 4
      ? "" : document.body?.innerText || "",
    pinpointForm: location.hostname.endsWith(".pinpointhq.com") && !!document.querySelector("form#application-form"),
    open: !!document.querySelector("#job-application-form") || !!document.querySelector("input[type=file]"),
  }));
  for (const frame of frames) {
    if (frame.frameId !== frameId && frame.frameId !== 0) continue;
    const page = frame.result;
    if (page && boardOf(url) === "pinpoint" && page.pinpointForm) continue;
    if (page && !page.open && sameJob(page.url, url)) {
      const proof = confirmation(page.url, page.text);
      if (proof) return proof;
    }
  }
  return null;
}

const CHANGED = "This form changed since you checked it. Look again, then send.";
const REOPENED = "This form’s tab was closed or reloaded, so we filled it again. If you already sent it there, press “I sent it myself”.";
const blocked = (jobId: string, problem: string, review?: FormReview): ApplyStatus => ({
  jobId,
  status: "needs_you",
  questions: [problem],
  review: { ...(review ?? { asks: [], consents: [], filled: [], blank: [] }), blocks: [problem] },
});

async function run(job: JobApplyRequest, cred: ExtCredential): Promise<ApplyStatus> {
  const { jobId, jobUrl } = job;
  const needs = (problem: string, review?: FormReview) => blocked(jobId, problem, review);
  const tabKey = "tab:" + jobId;
  const prior = (job.resume || job.send) && ((await chrome.storage.session.get(tabKey))[tabKey] as number);
  const tab = prior ? await chrome.tabs.get(prior).catch(() => null) : null;
  const destination = formUrl(jobUrl);
  if (!destination) return needs("We cannot fill this employer’s form yet. Teamtailor is supported on the employer's teamtailor.com address; an employer that uses its own web address is not supported yet.");
  if (!(await chrome.permissions.contains({ origins: [new URL(destination).origin + "/*"] })))
    return needs("Chrome has switched off this site for Jobhuntz. Allow it in the extension’s settings.");
  // The user may have finished and sent it in the form's own tab. That counts, once.
  if (tab?.id && tab.url && !tab.discarded) {
    const proof = await evidence(tab.id, 0, jobUrl);
    if (proof) return { jobId, status: "submitted", ...proof };
  }
  // Boards move forms to a new address, so ask the page, not the link.
  const still = tab?.id && tab.url && !tab.discarded && sameJob(tab.url, jobUrl)
    ? await look(tab.id, () => document.querySelectorAll("input:not([type=hidden]),select,textarea").length > 2) : [];
  let tabId = still.some((f) => f.result) ? tab!.id : undefined;
  const reopened = (job.send || job.resume) && !tabId ? REOPENED : undefined;
  if (!tabId) {
    tabId = (await chrome.tabs.create({ url: "about:blank", active: false })).id;
    if (tabId) {
      await pause(250);
      await chrome.tabs.update(tabId, { url: destination });
    }
  }
  if (!tabId) return needs("Chrome could not open the form. Try again.");
  await chrome.storage.session.set({ [tabKey]: tabId });
  let found = await selectForm(tabId, jobUrl);
  const embedded = "moved" in found && found.moved ? embeddedForm(jobUrl) : null;
  if (embedded) {
    await chrome.tabs.update(tabId, { url: embedded });
    await pause(400);
    found = await selectForm(tabId, jobUrl);
  }
  if ("problem" in found) return needs(found.problem);
  const { frameId } = found;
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
    return needs("Your tailored CV could not be downloaded. Try again.");
  }
  const send = (type: string) => chrome.tabs.sendMessage(tabId, { type, job }, { frameId });
  const filled: { review?: FormReview; problem?: string; changed?: boolean; reloaded?: boolean } | undefined = await send("JH_FILL");
  if (!filled?.review) return needs(filled?.problem ?? "We could not read this form. Finish it in its tab.");
  const { review } = filled;
  if (review.blocks.length || review.asks.length)
    return { jobId, status: "needs_you", questions: [...review.blocks, ...review.asks.map((a) => a.label)], review, error: reopened };
  const ready: ApplyStatus = { jobId, status: "filled_dry_run", review, error: reopened };
  if (!job.send) return ready;
  if (await practiceOnly()) return { ...ready, error: "Practice mode is on in the extension, so nothing was sent." };
  if (reopened || filled.reloaded) return { ...ready, error: REOPENED };
  // A notice or an answer the user has not seen: back to the review, never sent.
  if (filled.changed || review.consents.length || !sameAnswers(job.approved ?? [], review.filled, job.consents ?? [])) return { ...ready, error: CHANGED };

  const active = await (await request(cred, jobId, "active")).json();
  if (!active.ok || (await loadCredential())?.deviceId !== cred.deviceId) throw Error("Device disconnected");
  const uncertain: ApplyStatus = { jobId, status: "check_needed", review };
  // If Chrome stops after this line, say "check your email", never "not sent".
  await chrome.storage.local.set({ ["pending:" + cred.userId + ":" + jobId]: uncertain });
  const clicked = await send("JH_CLICK").catch(() => null);
  if (clicked?.changed) return { ...ready, error: CHANGED };
  if (clicked?.clicked === false) return needs("The Submit button is switched off. Check the form’s tab.", review);
  if (!clicked) return uncertain;
  const stop = Date.now() + 30000;
  for (let i = 0; Date.now() < stop; i++) {
    await pause(400);
    const proof = await evidence(tabId, frameId, jobUrl);
    if (proof) return { jobId, status: "submitted", review, ...proof };
    if (i % 5 !== 4) continue;
    const now = await send("JH_STATE").catch(() => null);
    // Probably refused, but only the employer can say. Never invite a second send.
    if (now?.errors?.length) return { ...uncertain, error: "The form showed a problem after Submit: " + now.errors.join(", ") + ". Check its tab and your email." };
    if (now?.wall) {
      await chrome.tabs.update(tabId, { active: true }).catch(() => {});
      // Solving it may send the form, so this stays "check", not "not sent".
      return { ...uncertain, error: "A security check appeared after Submit. Finish it in the form’s tab." };
    }
  }
  return boardOf(jobUrl) === "teamtailor" || boardOf(jobUrl) === "pinpoint"
    ? { ...uncertain, error: "Check this one yourself." }
    : uncertain;
}

async function apply(job: JobApplyRequest, origin: string) {
  if (running.has(job.jobId)) throw Error("This application is already being filled.");
  running.add(job.jobId);
  try {
    const cred = await loadCredential();
    if (!cred || cred.origin !== origin || cred.userId !== job.userId || !boardOf(job.jobUrl))
      throw Error("Reconnect on Jobhuntz.");
    // Anything still stored for this job is from an earlier run, so send that first.
    await flush(new Set([...running].filter((id) => id !== job.jobId)));
    const claim = await (await request(cred, job.jobId, "claim", { resume: job.resume, send: job.send })).json();
    if (claim.url !== job.jobUrl) throw Error("The job changed. Refresh the queue.");
    await chrome.storage.local.set({
      ["pending:" + cred.userId + ":" + job.jobId]: blocked(job.jobId, "Filling was interrupted. Try this job again."),
    });
    const result = await run(job, cred).catch(() => null);
    if (!result) {
      // Keep "check your email" if we had already pressed Submit.
      const key = "pending:" + cred.userId + ":" + job.jobId;
      const kept = (await chrome.storage.local.get(key))[key] as ApplyStatus | undefined;
      const status = kept?.status === "check_needed" ? kept : blocked(job.jobId, "Something went wrong on this form. Try again, or finish it in its tab.");
      await report(cred, status);
      return { ok: true, status: status.status };
    }
    await report(cred, result);
    if (result.status === "submitted") {
      const key = "tab:" + job.jobId;
      const tabId = (await chrome.storage.session.get(key))[key] as number | undefined;
      if (tabId) await chrome.tabs.remove(tabId).catch(() => {});
    }
    return { ok: true, status: result.status };
  } finally {
    running.delete(job.jobId);
  }
}

/** Bring the form's own tab to the front, for the few things only the user can do. */
async function show(msg: Extract<SiteMessage,{type:"JH_SHOW"}>, origin:string, windowId:number) {
  const session = chrome.storage.session;
  const {jobId} = msg;
  if ("answers" in msg) {
    const key = "panel:"+msg.tabId;
    const current = (await session.get(key))[key] as PanelJob|undefined;
    if (!current || current.jobId!==jobId || current.origin!==origin || current.request!==msg.request ||
        !Array.isArray(msg.answers) || current.answers) return {ok:false};
    await session.set({[key]:{...current,answers:msg.answers}});
    // Closing a tab can race the last storage write.
    if (!await chrome.tabs.get(msg.tabId).catch(()=>null)) await session.remove(key);
    return {ok:true};
  }

  // Chrome consumes the gesture on the first await. Open in the agent window now.
  const panel = msg.panel;
  const url = panel && formDestination(panel.url);
  if (panel && !url) return {ok:false};
  const opening = panel && chrome.sidePanel?.open({windowId}).then(()=>true,()=>false);
  const key = "tab:"+jobId;
  const prior = (await session.get(key))[key] as number|undefined;
  let tab = prior ? await chrome.tabs.update(prior,{active:true}).catch(()=>null) : null;
  if (!tab && url) tab = await chrome.tabs.create({url,windowId,active:true});
  if (!tab?.id) return {ok:false};
  await chrome.windows.update(tab.windowId,{focused:true}).catch(()=>{});
  if (!panel || !await opening) return {ok:true};
  const data:PanelJob = {jobId,origin,title:panel.title,cv:panel.cv,letter:panel.letter,request:crypto.randomUUID()};
  await session.set({[key]:tab.id,["panel:"+tab.id]:data});
  if (!await chrome.tabs.get(tab.id).catch(()=>null)) {
    await session.remove(["panel:"+tab.id,key]);
    return {ok:false};
  }
  return {ok:true,tabId:tab.id,request:data.request};
}

chrome.tabs.onRemoved.addListener(async tabId=>{
  const key = "panel:"+tabId;
  const session = chrome.storage.session;
  const job = (await session.get(key))[key] as PanelJob|undefined;
  if (!job) return;
  const link = "tab:"+job.jobId;
  const current = (await session.get(link))[link];
  await session.remove(current===tabId ? [key,link] : key);
});

async function external(msg: SiteMessage, origin: string, windowId:number) {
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
    if (!running.size && shouldRenew(cred, origin)) {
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
    await flush(running);
    // The site can refuse the saved key while the old results go out. Then this Chrome is not connected any more.
    return { ok: !!(await loadCredential()), deviceId: cred.deviceId };
  }
  if (msg.type === "JH_PRACTICE") return { ok: true, practice: await practiceOnly(), version: chrome.runtime.getManifest().version };
  if (msg.type === "JH_DISCONNECT") {
    if ((await loadCredential(true))?.deviceId === msg.deviceId) {
      await clearCredential();
      const keys = Object.keys(await chrome.storage.session.get(null)).filter(k=>k.startsWith("panel:"));
      await chrome.storage.session.remove(keys);
    }
    return { ok: true };
  }
  if (msg.type === "JH_SHOW") return show(msg,origin,windowId);
  if (msg.type === "JH_APPLY") return apply(msg.job, origin);
  return { ok: false };
}
chrome.runtime.onMessageExternal.addListener((msg: SiteMessage, sender, send) => {
  const origin = sender.origin ?? "";
  if (!allowedSite(origin) || sender.frameId !== 0 || !sender.url || new URL(sender.url).pathname !== "/agent")
    return false;
  if (!sender.tab || new URL(sender.url).origin !== origin) return false;
  external(msg, origin, sender.tab.windowId).then(send, (e) => send({ ok: false, error: e.message }));
  return true;
});
chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== "JH_WAIT") return false;
  setTimeout(send, Math.min(Number(msg.ms) || 0, 1000));
  return true;
});
chrome.runtime.onStartup.addListener(() => {
  void flush().catch(() => {});
});
