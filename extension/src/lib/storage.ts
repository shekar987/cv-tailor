// chrome.storage.local wrapper — typed, promise-based.
// Keeps the credential and per-job state.

import type { ExtCredential, ApplyStatus } from "./types.ts";

const CRED_KEY = "jh_credential";
const STATUS_PREFIX = "jh_status_";

export async function saveCredential(cred: ExtCredential): Promise<void> {
  await chrome.storage.local.set({ [CRED_KEY]: cred });
}

export function shouldRenew(cred: ExtCredential, origin: string) {
  return cred.origin === origin && cred.expiresAt - Date.now() < 3600000;
}

export async function loadCredential(forRenewal = false): Promise<ExtCredential | null> {
  const result = await chrome.storage.local.get(CRED_KEY);
  const cred = result[CRED_KEY] as ExtCredential | undefined;
  if (!cred) return null;
  // Treat expired credentials as absent
  if (!paired(cred) && !forRenewal) {
    return null;
  }
  return cred;
}

export async function clearCredential(): Promise<void> {
  await chrome.storage.local.remove([CRED_KEY, "jh_submit_real"]);
}

export function paired(c: Partial<ExtCredential>) {
  return !!(c.deviceId && c.userId && c.token && c.expiresAt && c.expiresAt > Date.now());
}

export async function saveJobStatus(status: ApplyStatus): Promise<void> {
  await chrome.storage.local.set({ [`${STATUS_PREFIX}${status.jobId}`]: status });
}

export async function loadJobStatus(jobId: string): Promise<ApplyStatus | null> {
  const key = `${STATUS_PREFIX}${jobId}`;
  const result = await chrome.storage.local.get(key);
  return (result[key] as ApplyStatus | undefined) ?? null;
}

export async function isConnected(): Promise<boolean> {
  const cred = await loadCredential();
  return cred !== null;
}
/** Off by default: Send on Jobhuntz is the user's say-so. On: fill forms, never send. */
export async function practiceOnly(
  read: () => Promise<Record<string, unknown>> = () => chrome.storage.local.get("jh_practice"),
) {
  return (await read()).jh_practice === true;
}
