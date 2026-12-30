// The apply desk: many filled forms, one set of questions, one press of Send.
import type { ApplyStatus } from "../../../extension/src/lib/types.ts";
import type { Ask } from "../../../extension/src/lib/formReview.ts";
import { heard, normal, oneEmployer, shareable } from "../../../extension/src/lib/questions.ts";
import { boardOf, readyJobs } from "./oneClick.ts";

export type DeskJob = {
  by_hand?: boolean;
  appliedBefore?: {applicationId:string; date:string};
  id: string;
  status: string;
  company: string | null;
  role: string | null;
  job_url: string;
  extension?: ApplyStatus | null;
  /** Why "Apply in one click" left this filled form for the user. */
  one_click_stop?: string | null;
  /** What the form will ask, known before it is opened. */
  ask_first?: { asks: Ask[]; written: Ask[] } | null;
};
export type Question = Ask & { id: string; jobs: { id: string; label: string; company: string; options?: string[] }[] };

const company = (job: DeskJob) => job.company || "This employer";

/** The same question on five forms is asked once. Questions about one employer stay separate. */
export const questions = (jobs: DeskJob[]) =>
  once(waiting(jobs).flatMap(job => job.extension!.review!.asks.map(ask => ({ job, ask }))));
/** The same, for forms nobody has opened yet. */
export const questionsFirst = (jobs: DeskJob[]) =>
  once(jobs.flatMap(job => [...(job.ask_first?.asks ?? []), ...(job.ask_first?.written ?? [])].map(ask => ({ job, ask }))));

function once(all: { job: DeskJob; ask: Ask }[]): Question[] {
  const groups = new Map<string, Question>();
  // "How did you hear about us?" is on most forms. Ask once with the options they share,
  // unless those leave no true answer.
  const sources = all.filter(({ ask }) => heard(ask.label) && !ask.many);
  const lists = sources.flatMap(({ ask }) => ask.options ? [ask.options] : []);
  const common = (lists[0] ?? []).filter(option => lists.every(list => list.some(o => normal(o) === normal(option))));
  const together = sources.length > 1 && (common.some(option => /^other\b/i.test(option)) || common.length > 2 || !lists.length);
  const add = (question: Question) => {
    const group = groups.get(question.id);
    if (group) group.jobs.push(...question.jobs);
    else groups.set(question.id, question);
  };
  for (const { job, ask } of all) {
    const from = [{ id: job.id, label: ask.label, company: company(job), options: ask.options }];
    if (together && sources.some(source => source.ask === ask))
      add({ id: "heard", label: "How did you hear about these jobs?", ...(common.length ? { options: common } : {}), jobs: from });
    else
      add({ ...ask, id: JSON.stringify([normal(ask.label), ask.options ?? [], ask.long || ask.own || oneEmployer(ask.label) || !shareable(ask.label, !!ask.options) ? job.id : ""]), jobs: from });
  }
  return [...groups.values()].sort((a, b) => b.jobs.length - a.jobs.length || Number(!!a.long) - Number(!!b.long));
}

/** Forms that need answers and nothing else. */
export function waiting(jobs: DeskJob[]) {
  return jobs.filter(job => job.status === "needs_human" && job.extension?.status === "needs_you" &&
    !!job.extension.review?.asks?.length && !job.extension.review.blocks.length);
}
/** Filled, checked and only missing the user's say-so. */
export function sendable(jobs: DeskJob[]) {
  return jobs.filter(job => !job.appliedBefore && job.status === "dry_run_done" && job.extension?.status === "filled_dry_run" && !!job.extension.review);
}
/** Forms with a step only the user can do. */
export function stuck(jobs: DeskJob[]) {
  return jobs.filter(job => job.status === "needs_human" &&
    (job.extension?.status === "check_needed" || (job.extension?.status === "needs_you" && (!job.extension.review?.asks || !!job.extension.review.blocks.length))));
}

/** Shown on the desk, and nowhere else. */
export const onDesk = (job: DeskJob) =>
  (!!job.appliedBefore && job.status === "dry_run_done" && !!job.extension?.review) ||
  waiting([job]).length + sendable([job]).length + stuck([job]).length > 0;

/** A queue job as Apply lists it. */
export type ListedJob = DeskJob & {
  created_at: string;
  /** From the tracker: the application went out, or it is over. */
  finished?: "sent" | "over" | null;
  /** Its form was being filled when Chrome stopped (JH-133). "filling": nothing was sent. "sending": it may have been. */
  stopped?: "filling" | "sending" | null;
  applicationFlags?: { referralPending: boolean };
  /** unchecked: it has lines our check marked, and nobody ticked them. */
  tailored_cv?: { stored: boolean; old?: boolean; unchecked?: boolean } | null;
  cv_hold?: { kind: "needs_check" | "waiting" } | null;
  fit_gate?: { verdict: string } | null;
};

/** The server gives these another CV, and lets go of them. */
export const OPEN = ["queued", "needs_review", "needs_human", "dry_run_done"];
/** Submit was pressed and nobody knows if it arrived. */
export const unsure = (job: DeskJob) => job.extension?.status === "check_needed";
/** A CV from before 27 December has to be made again before anything else can happen to its job. */
export const oldCv = (job: ListedJob) => !!job.tailored_cv?.old && OPEN.includes(job.status) && !unsure(job);
const withoutCv = (job: ListedJob) => !!boardOf(job.job_url) && !job.tailored_cv && !job.cv_hold &&
  ["queued", "needs_review"].includes(job.status) && job.fit_gate?.verdict !== "stretch";
/** Making a CV takes up to a minute or two. After that, a job without one needs a button, not patience. */
export const noCv = (job: ListedJob, now: number) => withoutCv(job) && now - Date.parse(job.created_at) > 3 * 60000;
export const makingCv = (job: ListedJob, now: number) => withoutCv(job) && !noCv(job, now);

/** Chrome stopped before the form was ready, so the job is what it was before: ready. The server lets go of it on the next press. */
export const asReady = <T extends ListedJob>(job: T): T => job.stopped === "filling" ? { ...job, status: "queued", extension: null } : job;

/** Where no extension can run: the CV is complete, nothing holds it, and the user can send it now. On any site, and also when
 *  its form is filled or half filled in Chrome on their computer. Never one that may have been submitted: that is checked first. */
const handReady = (job: ListedJob) => (["queued", "dry_run_done"].includes(job.status) || (job.status === "needs_human" && job.extension?.status === "needs_you")) &&
  !!job.tailored_cv?.stored && !job.tailored_cv.unchecked && !unsure(job) && !job.appliedBefore && !job.applicationFlags?.referralPending;

/** The list a job is in. Null: it is over, so it is not shown. byHand: this browser cannot run the extension (JH-128). */
export function groupOf(listed: ListedJob, byHand = false): "check" | "finish" | "sent" | "cancelled" | null {
  const job = asReady(listed);
  if (job.status === "submitted" || job.finished === "sent") return "sent";
  if (job.finished) return null;
  if (job.status === "cancelled") return "cancelled";
  if ((byHand || job.by_hand) && handReady(job)) return "check";
  if (job.stopped === "sending") return "finish"; // Only the user can find out if it was sent.
  return !boardOf(job.job_url) || ["needs_human", "needs_review", "failed"].includes(job.status) ? "finish" : "check";
}

/** cv: make it again, or tick its lines. leave: they applied to this employer before. send: fill the form, or apply. by_hand: the user sends it.
 *  form: open it and finish it there. tailor: a site we cannot fill, and no CV yet. stretch: go ahead anyway. sent: pressed, no confirmation. */
export type Step = "cv" | "leave" | "send" | "by_hand" | "form" | "tailor" | "stretch" | "sent" | "retry";

/** The one thing to do next for a job. Everything else it offers is behind "More". Null: it is being worked on, or waits. */
export function nextStep(listed: ListedJob, now: number, byHand = false): Step | null {
  const job = asReady(listed);
  if (!groupOf(job) || groupOf(job) === "sent") return null;
  if (job.stopped === "sending") return "retry"; // It asks for the email check first.
  if (["processing", "claimed"].includes(job.status)) return null;
  if (["cancelled", "failed"].includes(job.status)) return "retry";
  if (unsure(job)) return "sent";
  if (job.appliedBefore) return "leave";
  if (oldCv(job) || noCv(job, now) || job.cv_hold?.kind === "needs_check") return "cv";
  // On a computer the server stops such a CV when Apply is pressed. Here it would be a download.
  if ((byHand || job.by_hand) && job.tailored_cv?.unchecked && OPEN.includes(job.status)) return "cv";
  if (job.applicationFlags?.referralPending || job.cv_hold || makingCv(job, now)) return null;
  if (job.status === "needs_review" && !job.tailored_cv && job.fit_gate?.verdict === "stretch") return "stretch";
  if ((byHand || job.by_hand) && handReady(job)) return "by_hand";
  if (!boardOf(job.job_url)) return job.tailored_cv?.stored ? "form" : "tailor";
  if (stuck([job]).length) return "form";
  if (waiting([job]).length) return null; // Its question is asked on the desk.
  if (readyJobs([job]).length) return "send";
  return ["needs_human", "needs_review"].includes(job.status) ? "retry" : null;
}

/** The page has one orange button: on what is closest to sent. Cards come in the order they are listed.
 *  A job's id: the button of that card. */
export function mainStep({ send, answers, ask, all, cards }: {
  /** Filled forms wait for Send, or for answers. Questions come before Apply. "Apply to all" is there. */
  send: boolean; answers: boolean; ask: boolean; all: boolean;
  cards: { id: string; step: Step | null }[];
}): string {
  if (send) return "send";
  if (answers) return "answers";
  if (ask) return "ask";
  if (all) return "all";
  const card = cards.find(({ step }) => step === "send" || step === "by_hand") ?? cards.find(({ step }) => step && step !== "leave" && step !== "retry");
  return card?.id ?? "paste";
}

/** "Software Engineer · Oakline", or the address while we do not know. */
export function jobTitle({ role, company, job_url }: Pick<DeskJob, "role" | "company" | "job_url">): string {
  const known = [role, company].filter(Boolean).join(" · ");
  if (known) return known;
  try {
    const url = new URL(job_url);
    return url.hostname.replace(/^www\./, "") + url.pathname;
  } catch {
    return job_url;
  }
}

/** What the page holds for each question, by question. A question can join others or change its choices between
 *  two loads of the list: an answer follows it, and one it does not offer any more counts as blank. */
export function typedValues(asked: Question[], typed: Record<string, string>) {
  return Object.fromEntries(asked.flatMap(question => {
    const value = typed[question.id] ?? (heard(question.label) ? typed["@heard"] : undefined);
    if (!value) return [];
    const offered = (part: string) => question.options!.find(option => normal(option) === normal(part));
    const parts = question.options ? value.split("\n").map(offered) : [value];
    return parts.every(Boolean) ? [[question.id, parts.join("\n")]] : [];
  })) as Record<string, string>;
}
/** The same page, after one box changed. */
export const typeInto = (typed: Record<string, string>, question: Question, value: string) =>
  ({ ...typed, [question.id]: value, ...(heard(question.label) ? { "@heard": value } : {}) });
/** Saved answers leave the page, so the next employer's box starts empty. A box other jobs still wait on keeps its text. */
export function afterSaving(typed: Record<string, string>, asked: Question[], saved: ReadonlySet<string>) {
  const open = asked.filter(question => question.jobs.some(job => !saved.has(job.id)));
  const waits = new Set(open.flatMap(question => [question.id, ...(heard(question.label) ? ["@heard"] : [])]));
  const done = asked.filter(question => !open.includes(question));
  // "How did you hear about us?" is kept under each shape it had.
  const source = (id: string) => id === "heard" || id === "@heard" || (id.startsWith("[") && heard(String(JSON.parse(id)[0])));
  const gone = (id: string) => done.some(question => question.id === id || (heard(question.label) && source(id)));
  return Object.fromEntries(Object.entries(typed).filter(([id]) => waits.has(id) || !gone(id)));
}

/** One answer per question, sent back to every form that asked it. Unanswered questions are left out. */
export function answersByJob(asked: Question[], values: Record<string, string>) {
  const jobs = new Map<string, { label: string; value: string }[]>();
  for (const question of asked) {
    const value = values[question.id]?.trim();
    if (!value) continue;
    for (const job of question.jobs) {
      // The same option can be written "LinkedIn" on one form and "Linkedin" on another.
      const own = value.split("\n").map(part => job.options?.find(o => normal(o) === normal(part)) ?? part).join("\n");
      jobs.set(job.id, [...(jobs.get(job.id) ?? []), { label: job.label, value: own }]);
    }
  }
  return jobs;
}

/** Work through a list a few at a time. One failure never stops the rest. */
export async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  const queue = [...items];
  const errors: string[] = [];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, queue.length)) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try { await work(item); } catch (error) {
        errors.push(error instanceof Error ? error.message : "Something went wrong.");
      }
    }
  }));
  return [...new Set(errors)];
}
