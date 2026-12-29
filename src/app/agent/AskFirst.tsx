"use client";

// The questions employers will ask, once, above Apply (JH-109). Leaving them blank is fine:
// the form asks again when it is open.
import { answersByJob, questionsFirst, typedValues, typeInto, type DeskJob, type Question } from "@/lib/agent/applyDesk";
import { AnswerBox } from "./ApplyDesk";

const SHOWN = 6;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function AskFirst({ jobs, typed, onType, run, oneClick, canApply, busy, main = true, onSave, onSkip }: {
  /** Jobs whose forms have something to ask. */
  jobs: DeskJob[];
  /** What was typed so far. The page keeps it, so a reload of the list never empties a box. */
  typed: Record<string, string>;
  onType: (change: (typed: Record<string, string>) => Record<string, string>) => void;
  /** How many jobs the button goes on to, after the daily limit and one job at each employer. */
  run: number;
  oneClick: boolean;
  /** Chrome is connected and today's limit has room. */
  canApply: boolean;
  /** Other forms are being filled now. */
  busy: boolean;
  /** The orange button of the page is this one. */
  main?: boolean;
  onSave: (answers: Map<string, { label: string; value: string }[]>) => void;
  onSkip: () => void;
}) {
  const asked = questionsFirst(jobs);
  if (!asked.length) return null;
  const values = typedValues(asked, typed);
  const short = asked.filter(question => !question.long), written = asked.filter(question => question.long);
  const answered = asked.filter(question => values[question.id]?.trim()).length;
  const row = (question: Question) => (
    <fieldset key={question.id} className="ad-question">
      <legend>{question.label}</legend>
      <p className="ad-who">{question.jobs.length > 1 ? `Asked by ${question.jobs.length} employers` : question.jobs[0].company}</p>
      <AnswerBox question={values[question.id] ? question : { ...question, draft: undefined }} value={values[question.id] ?? ""} onChange={value => onType(all => typeInto(all, question, value))} />
      {question.long && question.draft && !values[question.id] && <button type="button" className="ad-quiet" onClick={() => onType(all => typeInto(all, question, question.draft!))}>Start from my CV</button>}
    </fieldset>
  );
  const rest = short.slice(SHOWN);
  return (
    <form className="ad-job ad-first" data-ask-first onSubmit={event => {
      event.preventDefault();
      onSave(answersByJob(asked, values));
    }}>
      <h3>{many(asked.length, "question")} before you apply</h3>
      <p className="ad-note">
        Only you can answer {asked.length === 1 ? "this" : "these"}. Do it once here, and the {jobs.length === 1 ? "form" : "forms"} will not stop half way.
      </p>
      {short.slice(0, SHOWN).map(row)}
      {!!rest.length && <details><summary>{many(rest.length, "more question")}</summary>{rest.map(row)}</details>}
      {!!written.length && <>
        <p className="ad-note">{written.length === 1 ? "The last one is" : `The last ${written.length} are`} in your own words. Write now, or leave {written.length === 1 ? "it" : "them"} for when the form is open.</p>
        {written.map(row)}
      </>}
      <button type="submit" className={main ? "ad-main" : "ad-setup-btn"} disabled={busy || (!answered && (!!short.length || !canApply))}>
        {!canApply ? "Save answers" : !answered && !short.length ? (oneClick ? (run > 1 ? `Apply to all ${run}` : "Apply now") : `Fill ${many(run, "form")}`) : oneClick ? (run > 1 ? `Save and apply to all ${run}` : "Save and apply") : `Save and fill ${many(run, "form")}`}
      </button>
      {canApply && !answered && !!short.length && <button type="button" className="ad-quiet" disabled={busy} onClick={onSkip}>Skip and {oneClick ? "apply" : "fill"} now</button>}
    </form>
  );
}
