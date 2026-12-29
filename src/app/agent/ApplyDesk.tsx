"use client";

import { Fragment, useState } from "react";
import { answersByJob, jobTitle, questions, onDesk, sendable, stuck, unsure, waiting, type DeskJob, type Question } from "@/lib/agent/applyDesk";
import { formSponsorshipAnswer } from "./sendFacts";
import { AgentGroups } from "./AgentGroups";
import { More } from "./More";
import type { ReactNode } from "react";

const many = (n: number, one: string, more = one + "s") => `${n} ${n === 1 ? one : more}`;

export function AnswerBox({ question, value, onChange }: { question: Question; value: string; onChange: (value: string) => void }) {
  const { options, long } = question;
  const picked = value ? value.split("\n") : [];
  if (options && options.length <= 8) return (
    <div className="ad-options">
      {options.map(option => (
        <label key={option} className="ad-option">
          <input type={question.many ? "checkbox" : "radio"} name={question.id} checked={picked.includes(option)}
            onChange={() => onChange(!question.many ? option
              : options.filter(o => o === option ? !picked.includes(o) : picked.includes(o)).join("\n"))} />
          <span>{option}</span>
        </label>
      ))}
    </div>
  );
  if (options) return (
    <select className="ad-input" aria-label={question.label} multiple={question.many}
      value={question.many ? picked : value}
      onChange={event => onChange([...event.target.selectedOptions].map(o => o.value).join("\n"))}>
      {!question.many && <option value="">Choose</option>}
      {options.map(option => <option key={option}>{option}</option>)}
    </select>
  );
  return <>
    {question.draft && <p className="ad-note">A draft from your CV. Change anything that is not right.</p>}
    {long
      ? <textarea className="ad-input" rows={4} maxLength={4000} aria-label={question.label} value={value} onChange={event => onChange(event.target.value)} />
      : <input className="ad-input" maxLength={500} aria-label={question.label} value={value} onChange={event => onChange(event.target.value)} />}
  </>;
}

export function AppliedBefore({ job }: { job: DeskJob }) {
  return job.appliedBefore ? <p className="ad-reason">You applied to {job.company} on {job.appliedBefore.date}.</p> : null;
}

type Props = {
  onAnyway?: (id:string, applicationId:string) => void;
  jobs: DeskJob[];
  /** Jobs being filled or sent now. */
  working: Record<string, "filling" | "sending">;
  disabled: boolean;
  /** How many more may be sent today. */
  left: number;
  onAnswer: (answers: Map<string, { label: string; value: string }[]>) => void;
  onSend: (ids: string[]) => void;
  onShow: (id: string) => void;
  onAgain: (id: string) => void;
  onDrop: (id: string) => void;
  onSent: (id: string) => void;
  onRetry?: (id: string) => void;
  /** What has the orange button of the page: "send", "answers", or a job by its id. */
  main?: string;
  /** "Apply in one click" is on, so saving the answers also sends. */
  oneClick?: boolean;
  sponsorship?: string;
  register?: Record<string, string | null>;
  grouped?: boolean;
  sentItems?: ReactNode[];
  checkExtra?: ReactNode[];
  finishExtra?: ReactNode[];
};

export default function ApplyDesk({ jobs, onAnyway, working, disabled, left, onAnswer, onSend, onShow, onAgain, onDrop, onSent, onRetry, main, oneClick, sponsorship, register, grouped, sentItems = [], checkExtra = [], finishExtra = [] }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  /** Forms opened from here: the next step for such a job is to have it checked. */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  const busy = jobs.filter(job => working[job.id]);
  const held = jobs.filter(job => !working[job.id] && job.appliedBefore && onDesk(job) && !unsure(job));
  const idle = jobs.filter(job => !working[job.id] && !job.appliedBefore);
  const asked = questions(idle);
  const ready = sendable(idle);
  const chosen = ready.filter(job => !off.has(job.id));
  const batch = chosen.slice(0, Math.max(0, left));
  const unread = batch.filter(job => !opened.has(job.id)).length;
  const mine = stuck(jobs.filter(job => !working[job.id] && (!job.appliedBefore || unsure(job))));
  const button = (key: string) => (main ?? (ready.length ? "send" : asked.length ? "answers" : mine[0]?.id)) === key ? "ad-main" : "ad-setup-btn";
  const quiet = (label: string, press: () => void, off = false) => <button key={label} type="button" className="ad-quiet" disabled={off} onClick={press}>{label}</button>;
  const valueOf = (q: Question) => values[q.id] ?? q.draft ?? "";
  const answered = asked.filter(q => valueOf(q).trim()).length;
  if (!grouped && !held.length && !busy.length && !asked.length && !ready.length && !mine.length) return null;

  const checkDesk = (
    <>
      {held.map(job => <article key={job.id} className="ad-job">
        <strong>{jobTitle(job)}</strong>
        <AppliedBefore job={job} />
        <div className="ad-act">
          <button type="button" className="ad-setup-btn" onClick={() => onDrop(job.id)}>Take it off this list</button>
          <More about={jobTitle(job)}>{quiet("Apply anyway", () => onAnyway?.(job.id, job.appliedBefore!.applicationId))}</More>
        </div>
      </article>)}
      {!!busy.length && (
        <section className="ad-part" role="status">
          <h2>{Object.values(working).includes("sending") ? "Sending" : "Filling"} {many(busy.length, "form")}</h2>
          <p className="ad-note">This works in the background. You can carry on with something else, but keep Chrome open.</p>
          <ul className="ad-busy">{busy.map(job => <li key={job.id}>{jobTitle(job)}</li>)}</ul>
        </section>
      )}
      {!!ready.length && (
        <section className="ad-part" data-ready-to-send>
          {!grouped && <h2>Check and send</h2>}
          <p className="ad-note">Check the answers in bold. Nothing is sent yet.</p>
          <ul className="ad-ready">
            {ready.map((job, index) => {
              const review = job.extension!.review!;
              const check = review.filled.filter(item => item.check);
              return (
                <li key={job.id} style={{ "--i": index } as React.CSSProperties} data-ready-job>
                  <label className="ad-pick">
                    <input type="checkbox" checked={!off.has(job.id)} onChange={() => setOff(all => {
                      const next = new Set(all);
                      if (!next.delete(job.id)) next.add(job.id);
                      return next;
                    })} />
                    <span>{jobTitle(job)}</span>
                  </label>
                  <span className="ad-stamp">Ready</span>
                  {job.extension!.error && <p className="ad-reason" role="alert"><strong>{job.extension!.error}</strong></p>}
                  {job.one_click_stop && <p className="ad-reason" data-one-click-stop>Not sent yet. {job.one_click_stop}</p>}
                  {!!check.length && <dl className="ad-check">{check.map(item => (
                    <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>
                  ))}</dl>}
                  {!!review.consents.length && (
                    <p className="ad-consent">Sending also accepts: {review.consents.map(({ label, value }) => (
                      <q key={label}>{label}{value !== "Yes" && `: ${value}`}</q>
                    ))}</p>
                  )}
                  <p className="ad-facts" data-send-facts={job.id}>
                    <span>{formSponsorshipAnswer(review.filled, sponsorship ?? "Your sponsorship answer is not saved yet.")}</span>
                    {job.company && register?.[job.company] ? <span>{register[job.company]}</span> : null}
                  </p>
                  <div className="ad-links">
                    <details onToggle={event => {
                      if (!event.currentTarget.open) return;
                      setOpened(all => new Set(all).add(job.id));
                    }}>
                      <summary>All {review.filled.length} answers</summary>
                      <dl className="ad-all">{review.filled.map((item, i) => (
                        <div key={i}><dt>{item.label}</dt><dd>{item.value}</dd></div>
                      ))}</dl>
                      {!!review.blank.length && <p className="ad-note">Left blank, optional: {review.blank.join(", ")}</p>}
                    </details>
                  </div>
                  <More about={jobTitle(job)}>
                    {quiet("Open the form", () => onShow(job.id))}
                    {quiet("I sent it myself", () => onSent(job.id))}
                    {quiet("Take it off this list", () => onDrop(job.id))}
                  </More>
                </li>
              );
            })}
          </ul>
          <div className="ad-send">
            <button type="button" className={button("send")} disabled={disabled || !batch.length || !!unread}
              onClick={() => onSend(batch.map(job => job.id))}>
              {batch.length > 1 ? `Send all ${batch.length}` : "Send application"}
            </button>
            {!!unread && <p className="ad-note">Open “All answers”{batch.length > 1 && ` on ${unread === batch.length ? "each job" : many(unread, "more job")}`} to turn on Send.</p>}
            {batch.length < chosen.length && <p className="ad-note">Your daily limit allows {left} more today. The rest stay here for tomorrow.</p>}
          </div>
        </section>
      )}
    </>
  );

  const finishDesk = (
    <>
      {!!asked.length && (
        <section className="ad-part" data-answer-once>
          <h2>{many(asked.length, "question")} for you</h2>
          <p className="ad-note">
            {many(waiting(idle).length, "form")} {waiting(idle).length === 1 ? "is" : "are"} waiting. We remember your answers, so you are not asked again.
            {oneClick && " Saving also sends, unless a form has something you should see first."}
          </p>
          <form onSubmit={event => {
            event.preventDefault();
            onAnswer(answersByJob(asked, Object.fromEntries(asked.map(q => [q.id, valueOf(q)]))));
          }}>
            {[...new Set(waiting(idle).flatMap(job => job.extension!.error ? [`${jobTitle(job)}: ${job.extension!.error}`] : []))].map(note =>
              <p key={note} className="ad-note"><strong>{note}</strong></p>)}
            {asked.map(question => (
              <fieldset key={question.id} className="ad-question">
                <legend>{question.label}</legend>
                <p className="ad-who">{question.jobs.length > 1 ? `Asked by ${question.jobs.length} employers` : question.jobs[0].company}</p>
                <AnswerBox question={question} value={valueOf(question)} onChange={value => setValues(all => ({ ...all, [question.id]: value }))} />
              </fieldset>
            ))}
            <button type="submit" className={button("answers")} disabled={disabled || !answered}>
              {answered === asked.length || !answered ? (oneClick ? "Save and send" : "Save and finish the forms") : `Save ${answered} of ${asked.length} answers`}
            </button>
          </form>
        </section>
      )}

      {!!mine.length && (
        <section className="ad-part">
          {!grouped && <h2>Finish yourself</h2>}
          <ul className="ad-ready">
            {mine.map(job => {
              const pressed = unsure(job);
              const form = { label: "Open the form", press: () => { setShown(all => new Set(all).add(job.id)); onShow(job.id); }, off: false };
              const again = { label: "Check it again", press: () => onAgain(job.id), off: disabled };
              const sent = { label: "I sent it myself", press: () => onSent(job.id), off: false };
              // First the form's own tab, then back here to have it checked.
              const next = pressed ? sent : shown.has(job.id) ? again : form;
              return (
                <li key={job.id} data-stuck-job>
                  <span className="ad-pick">{jobTitle(job)}</span>
                  <p className="ad-reason">{pressed
                    ? job.extension!.error ?? "We pressed Submit but saw no confirmation. Check your email before trying again."
                    : job.extension!.review?.blocks?.join(" ") || "Check this form again."}{!pressed && job.extension!.error && ` ${job.extension!.error}`}</p>
                  <div className="ad-act">
                    <button type="button" className={button(job.id)} disabled={next.off} onClick={next.press}>{next.label}</button>
                    <More about={jobTitle(job)}>
                      {[form, ...(pressed ? [] : [again]), sent].filter(step => step !== next).map(step => quiet(step.label, step.press, step.off))}
                      {pressed ? onRetry && quiet("Retry", () => onRetry(job.id)) : quiet("Take it off this list", () => onDrop(job.id))}
                    </More>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );

  if (!grouped) return (
    <div className="ad-desk" data-apply-desk>
      {checkDesk}
      {finishDesk}
    </div>
  );

  const check = [
    ...checkExtra,
    ...(held.length || busy.length || ready.length ? [<Fragment key="desk">{checkDesk}</Fragment>] : []),
  ];
  const finish = [
    ...finishExtra,
    ...(asked.length || mine.length ? [<Fragment key="desk">{finishDesk}</Fragment>] : []),
  ];
  return <div data-apply-desk><AgentGroups check={check} finish={finish} sent={sentItems} /></div>;
}
