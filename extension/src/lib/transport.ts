import type { ApplyStatus, ExtCredential } from "./types.ts";
import { clearCredential, loadCredential } from "./storage.ts";
import { PROTOCOL } from "../../../src/lib/agent/oneClick.ts";

export async function request(cred: ExtCredential, jobId: string, action: string, extra: object = {}) {
  const res = await fetch(cred.origin + "/api/agent/extension", {
    method: "POST",
    credentials: "include",
    redirect: "error",
    headers: { "content-type": "application/json", "x-jh-device": cred.token },
    body: JSON.stringify({ jobId, deviceId: cred.deviceId, action, v: PROTOCOL, ...extra }),
  });
  if (res.status === 401) await clearCredential();
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || "Sign in and retry.");
  return res;
}
export async function report(cred: ExtCredential, result: ApplyStatus) {
  const key = "pending:" + cred.userId + ":" + result.jobId;
  await chrome.storage.local.set({ [key]: result });
  await request(cred, result.jobId, "report", { result });
  await chrome.storage.local.remove(key);
}
/** Send results that never reached the site, except for jobs still being filled. */
export async function flush(running: ReadonlySet<string> = new Set()) {
  const cred = await loadCredential();
  if (!cred) return;
  const stored = await chrome.storage.local.get(null);
  for (const [key, result] of Object.entries(stored)) {
    const prefix = "pending:" + cred.userId + ":";
    if (key.startsWith(prefix) && !running.has(key.slice(prefix.length))) await report(cred, result as ApplyStatus);
  }
}
