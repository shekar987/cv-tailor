import { logAppliedBody } from "./todayView.ts";

export type ApplyJob = { company: string; title: string; jobUrl: string };
export type Question<T> = { job: T; answer: (yes: boolean) => void };

export function postApplied(job: ApplyJob) {
  return fetch("/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(logAppliedBody(job)),
  });
}

export function watchApplyReturn<T extends ApplyJob>(
  doc: EventTarget & { readonly visibilityState: string },
  asked: Set<string>,
  ask: (prompt: Question<T>) => void,
) {
  let pending: { job: T; log: (job: T) => void; left: boolean } | undefined;
  function changed() {
    if (!pending) return;
    if (doc.visibilityState === "hidden") pending.left = true;
    if (!pending.left || doc.visibilityState !== "visible") return;
    const { job, log } = pending;
    pending = undefined;
    asked.add(job.jobUrl);
    let answered = false;
    ask({ job, answer(yes) {
      if (answered) return;
      answered = true;
      if (yes) log(job);
    } });
  }
  doc.addEventListener("visibilitychange", changed);
  return {
    opened(job: T, log: (job: T) => void) {
      pending = asked.has(job.jobUrl) ? undefined : { job, log, left: false };
    },
    dispose() { doc.removeEventListener("visibilitychange", changed); },
  };
}
