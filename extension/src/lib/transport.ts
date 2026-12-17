import type { ApplyStatus, ExtCredential } from "./types.ts";
import { clearCredential, loadCredential } from "./storage.ts";

export async function request(cred: ExtCredential, jobId: string, action: string, extra: object = {}) {
  const res = await fetch(cred.origin + "/api/agent/extension", {
    method: "POST",
    credentials: "include",
    redirect: "error",
    headers: { "content-type": "application/json", "x-jh-device": cred.token },
    body: JSON.stringify({ jobId, deviceId: cred.deviceId, action, ...extra }),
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
export async function flush() {
  const cred = await loadCredential();
  if (!cred) return;
  const stored = await chrome.storage.local.get(null);
  for (const [key, result] of Object.entries(stored)) {
    if (key.startsWith("pending:" + cred.userId + ":")) await report(cred, result as ApplyStatus);
  }
}
