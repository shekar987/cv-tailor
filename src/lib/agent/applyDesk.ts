// The apply desk: many filled forms, one set of questions, one press of Send.
import type { ApplyStatus } from "../../../extension/src/lib/types.ts";
import type { Ask } from "../../../extension/src/lib/formReview.ts";
import { heard, normal, oneEmployer, shareable } from "../../../extension/src/lib/questions.ts";

export type DeskJob = {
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

/** Shown on the desk. A job with no confirmation is also listed below it, for its history and Retry. */
export const onDesk = (job: DeskJob) =>
  (!!job.appliedBefore && job.status === "dry_run_done" && !!job.extension?.review) ||
  waiting([job]).length + sendable([job]).length + stuck([job]).length > 0 && job.extension?.status !== "check_needed";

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
