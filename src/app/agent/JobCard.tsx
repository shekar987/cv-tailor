"use client";
// One job on Apply (JH-127): what it is, why it waits, its next step as the one button, and the rest behind "More".
import { flagLabels } from "@/lib/applicationFlags";
import { asReady, groupOf, jobTitle, makingCv, noCv, oldCv, OPEN, unsure, type Step } from "@/lib/agent/applyDesk";
import { boardOf } from "@/lib/agent/oneClick";
import { formDestination } from "@/lib/agent/sidePanel";
import { AppliedBefore } from "./ApplyDesk";
import { ByHand } from "./ByHand";
import { FieldsDrawer } from "./FieldsDrawer";
import { CvLinks, HeldCv } from "./HeldCv";
import type { Job } from "./job";
import { More } from "./More";

const STATUS_LABELS: Record<string, string> = {
  queued: "Queued",
  claimed: "Claimed",
  processing: "Filling",
  needs_review: "Needs your review",
  needs_human: "Needs you",
  dry_run_done: "Ready to send",
  filled_dry_run: "Ready to send",
  check_needed: "We pressed Submit but saw no confirmation",
  needs_you: "Needs you",
  filling: "Filling",
  submitted: "Submitted",
  failed: "Failed",
};

function statusLabel(job: Job, now: number): string {
  if (job.applicationFlags?.referralPending) return flagLabels.referralPending;
  if (job.cv_hold?.kind === "waiting") return "Waiting for tomorrow's free CVs";
  if (makingCv(job, now)) return "Making your CV. It takes about a minute";
  if (job.extension && ["needs_human", "dry_run_done"].includes(job.status)) return STATUS_LABELS[job.extension.status] ?? job.extension.status;
  return STATUS_LABELS[job.status] ?? job.status;
}

/** Why this job is here, in a line or two. A CV that waits says so itself. */
function Reason({ job, step, now }: { job: Job; step: Step | null; now: number }) {
  if (step === "retry" && job.stopped) return <p className="ad-reason">Chrome on your computer stopped. This form may have been sent, so check your email first.</p>;
  if (step === "send" || step === "by_hand") return <>
    {job.stopped && <p className="ad-reason">Chrome on your computer stopped before this form was ready. We sent nothing.</p>}
    {job.tailored_cv?.source === "own" && <p className="ad-note">Your own CV goes with this one: {job.tailored_cv.cvFileName}</p>}
  </>;
  if (step === "cv" || step === "leave" || step === "tailor" || step === "form") return <>
    <AppliedBefore job={job} />
    {!boardOf(job.job_url) && <p className="ad-note">We cannot fill forms on this site yet. {step === "form" ? "Open the form and send it yourself." : "Make your CV in Tailor, then send the form yourself."}</p>}
  </>;
  const why = !job.cv_hold && ["cancelled", "needs_review"].includes(job.status) && job.fit_gate?.reasons?.[0];
  // The heading above a job that was taken off the list says so already.
  const note = [job.status !== "cancelled" && !(why && step === "stretch") && statusLabel(job, now), job.last_error].filter(Boolean).join(" · ");
  return <>
    {note && <p className="ad-note" role="status">{note}</p>}
    {why && <p className="ad-reason">{job.fit_gate?.verdict === "skip" ? "Skipped" : "A stretch"}: {why}</p>}
  </>;
}

export type CardActions = {
  /** The advert was opened from the title. */
  opened: (job: Job) => void;
  /** Fill its form, or apply. */
  go: (job: Job) => void;
  show: (job: Job) => void;
  accept: (job: Job, right: string[]) => void;
  remake: (job: Job) => void;
  own: (job: Job, file: File) => void;
  /** A stretch: make its CV. */
  confirm: (job: Job) => void;
  anyway: (job: Job) => void;
  retry: (job: Job) => void;
  leave: (job: Job) => void;
  /** They sent it by hand. False: it could not be saved. */
  sent: (job: Job) => Promise<boolean>;
  /** The same, from "More": the page says it when it could not be saved. */
  wasSent: (job: Job) => void;
  fields: (job: Job) => void;
};

export function JobCard({ job: listed, step, main, now, oneClick, off, busy, held, fieldsOpen, on }: {
  job: Job;
  step: Step | null;
  /** The orange button of the page is on this card. */
  main: boolean;
  now: number;
  /** "Apply in one click" is on. */
  oneClick: boolean;
  /** Nothing can be filled now. */
  off: boolean;
  /** This job's CV is being made or saved. */
  busy: boolean;
  /** The CV may not be changed now: it is busy, or forms are being filled. */
  held: boolean;
  fieldsOpen: boolean;
  on: CardActions;
}) {
  const job = asReady(listed), title = jobTitle(job), button = main ? "ad-main" : "ad-setup-btn";
  const canFill = !!boardOf(job.job_url), open = OPEN.includes(job.status) && !unsure(job);
  const quiet = (label: string, press: () => void, disabled = false) => <button key={label} type="button" className="ad-quiet" disabled={disabled} onClick={press}>{label}</button>;
  const rest = [
    !canFill && step !== "form" && step !== "by_hand" && formDestination(job.job_url) && open && quiet("Open the form", () => on.show(job)),
    !canFill && step !== "tailor" && open && <a key="tailor" className="ad-quiet" href={`/app?job=${encodeURIComponent(job.job_url)}`}>Open it in Tailor</a>,
    job.stopped === "sending" && quiet("It was sent", () => on.wasSent(job)),
    job.appliedBefore && open && quiet("Apply anyway", () => on.anyway(job)),
    step !== "retry" && (job.status === "needs_human" || (job.status === "needs_review" && job.cv_hold?.kind !== "needs_check")) && quiet("Retry", () => on.retry(job)),
    (job.observer || job.screenshot_url) && quiet(fieldsOpen ? "Hide fields" : "Fields", () => on.fields(job)),
    step !== "leave" && (open || job.status === "failed") && quiet("Take it off this list", () => on.leave(job), held),
  ].filter(Boolean);
  const next = (label: string, press: () => void, disabled = false) => <button type="button" className={button} disabled={disabled} onClick={press}>{label}</button>;
  return (
    <article className="ad-job" {...{ [groupOf(job) === "check" ? "data-check-job" : "data-finish-job"]: "" }}>
      <a href={job.job_url} target="_blank" rel="noopener noreferrer" onClick={() => on.opened(job)}>{title}</a>
      <Reason job={job} step={step} now={now} />
      {step === "cv"
        ? <HeldCv jobId={job.id} lines={job.cv_hold?.flaggedLines ?? []} old={oldCv(job)} none={noCv(job, now)} unchecked={!!job.tailored_cv?.unchecked && !job.cv_hold} letter={!!job.tailored_cv?.letterFileName}
            busy={busy} main={main} about={title} onAccept={right => on.accept(job, right)} onRemake={() => on.remake(job)} onOwn={file => on.own(job, file)}>{rest}</HeldCv>
        : <div className="ad-act">
          {step === "send" && next(oneClick ? "Apply now" : "Fill the form", () => on.go(job), off)}
          {step === "by_hand" && <ByHand job={job} main={main} onSent={() => on.sent(job)} />}
          {step === "leave" && next("Take it off this list", () => on.leave(job))}
          {step === "form" && next("Open the form", () => on.show(job))}
          {step === "stretch" && next(busy ? "Making the CV…" : "Go ahead anyway", () => on.confirm(job), held)}
          {step === "retry" && next("Retry", () => on.retry(job))}
          {step === "tailor" && <a className={button} href={`/app?job=${encodeURIComponent(job.job_url)}`}>Open it in Tailor</a>}
          <More about={title}>{[
            open && job.tailored_cv && <CvLinks key="cv" jobId={job.id} cv letter={!!job.tailored_cv.letterFileName} own={job.tailored_cv.source === "own"} busy={held} onOwn={file => on.own(job, file)} />,
            ...rest]}</More>
        </div>}
      {fieldsOpen && <FieldsDrawer observer={job.observer ?? null} screenshotUrl={job.screenshot_url} />}
    </article>
  );
}
