// Routing helper for /start (Chunk JH-15B).
// A signed-in user who has not completed setup (startStep < 3) is sent to
// /start before they can use /app or /app/next. This module holds the pure
// logic so node:test can verify it without React or a router.

import { startStep, type StartState } from "./startStep.ts";
import type { UserSettings } from "./cvStore.ts";

/** true when this user still needs to complete guided setup on /start. */
export function needsSetup(state: StartState): boolean {
  return startStep(state) < 3;
}

// A successful lookup with no row is false. An unavailable lookup is null.
// /api/plan can also omit the facts altogether when a read failed.
type SetupFacts = { hasCv: boolean | null; detailsConfirmed?: boolean | null };
type SetupSettings = Pick<UserSettings, "eligibility" | "readFailed" | "missingTable"> & Partial<Pick<UserSettings, "preferences">>;

export function setupRoute(facts: SetupFacts | null | undefined, settings: SetupSettings) {
  if (settings.readFailed || settings.missingTable ||
      typeof facts?.hasCv !== "boolean" || typeof facts.detailsConfirmed !== "boolean") {
    return "unknown";
  }
  // Reading a changed CV again clears the confirmation. Someone who has already
  // made a tailored CV confirms on My CV and is never sent back through setup.
  const returning = !!(settings.preferences as { first_tailored_at?: unknown } | null | undefined)?.first_tailored_at;
  return needsSetup({
    hasCv: facts.hasCv,
    detailsConfirmed: facts.detailsConfirmed || returning,
    rightToWork: settings.eligibility?.rightToWork.status ?? "unknown",
    yearsExperience: settings.eligibility?.yearsExperience ?? null,
  }) ? "start" : "ready";
}

const PENDING_JOB = "jh.pendingJob";
type JobStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function rememberPendingJob(job: string | null, storage?: JobStorage) {
  if (!job?.trim()) return;
  try {
    (storage ?? window.sessionStorage).setItem(PENDING_JOB, job.trim());
  } catch { /* Setup still works if the browser blocks storage. */ }
}

export function jobForPrefill(query: string | null, storage?: JobStorage): string {
  if (query?.trim()) return query.trim();
  try {
    const tab = storage ?? window.sessionStorage;
    const pending = tab.getItem(PENDING_JOB);
    if (pending !== null) tab.removeItem(PENDING_JOB);
    return pending?.trim() ?? "";
  } catch {
    return "";
  }
}

/** Where setup ends: the job they came with, or the jobs we found for them. */
export function afterSetup(storage?: Pick<Storage, "getItem">): "/app?welcome=1" | "/jobs?welcome=1" {
  try {
    return (storage ?? window.sessionStorage).getItem(PENDING_JOB)?.trim() ? "/app?welcome=1" : "/jobs?welcome=1";
  } catch {
    return "/jobs?welcome=1";
  }
}

export function isJobLink(job: string): boolean {
  return /^https?:\/\/\S+$/i.test(job.trim());
}

export function startDestination(signedIn: boolean, pathname: string, search: string) {
  // /try is for people without an account. With one, the same list is on Jobs.
  if (signedIn && pathname === "/try") return "/jobs";
  return signedIn && pathname === "/start" && new URLSearchParams(search).get("setup") !== "1" ? "/today" : null;
}

export function initialWorkspace<T>(search: string, load: () => T) {
  return new URLSearchParams(search).get("welcome") === "1" ? null : load();
}
