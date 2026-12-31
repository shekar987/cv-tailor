// What a visitor sees after two taps: real jobs with the reason, then the way to keep them.
// With no match, one job they found themselves is checked instead (JH-150).
// Relative imports so tests can render this under node:test.
import type { FormEvent } from "react";
import Link from "next/link";
import type { VisitorCheck } from "../../lib/agent/visitorCheck.ts";
import type { VisitorJobs } from "../../lib/agent/visitorJobs.ts";
import {PlaceChoices} from "../PlaceChoices.tsx";
import type {PlaceOrder} from "../../lib/jobPlace.ts";
import Button from "../../components/ui/Button.tsx";

export type Found = { state: "single" } | { state: "looking" } | { state: "failed"; message: string } | ({ state: "found" } & VisitorJobs);
/** One job they found somewhere else (JH-150). */
export type Check = { state: "empty"; error?: string } | { state: "checking" } | ({ state: "checked" } & VisitorCheck);

function words({ kind, total, jobs }: VisitorJobs): { title: string; line: string } {
  if (kind === "win") {
    return {
      title: total === 1 ? "job you can win" : "jobs you can win",
      line: (total > jobs.length ? "Here are three. " : "") + (jobs.length === 1 ? "It passed our checks" : "Each one passed our checks") + " against your CV and your answers.",
    };
  }
  return { title: "No match in our list today", line: "Our list is mostly tech employers for now. Found a job somewhere else? Check it against your CV." };
}

/** For a screen reader, said when the jobs or the answer about one job arrive. */
export function said(found: Found, check?: Check): string {
  if (check?.state === "checking") return "Checking this job";
  if (check?.state === "checked") return [check.title + ".", ...(check.answer === "fits" ? [check.line, ...check.checks] : [...check.checks, check.line])].join(" ");
  if (found.state === "looking") return "Finding your jobs";
  if (found.state === "failed" || found.state === "single") return "";
  const { title } = words(found);
  return found.kind === "win" ? `${found.total} ${title}` : title;
}

function Jobs({ jobs, win }: { jobs: VisitorJobs["jobs"]; win?: boolean }) {
  return <ul className="tryList">
    {jobs.map((job) => <li key={job.url}>
      {win && <span className="tryStamp">FITS</span>}
      <a href={job.url} target="_blank" rel="noopener noreferrer">{job.title}</a>
      <p>{job.company} · {job.location} <span>{job.age}</span></p>
      <p className="tryReason">{job.reason}</p>
      {job.sponsor && <p className="tryNote">{job.sponsor}</p>}
    </li>)}
  </ul>;
}

function CheckForm({ check, onCheck, carried }: { check: Exclude<Check, { state: "checked" }>; onCheck: (job: string) => void; carried?: string }) {
  const error = check.state === "empty" ? check.error : undefined, busy = check.state === "checking";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) onCheck(String(new FormData(event.currentTarget).get("job") ?? ""));
  }
  return <form className="tryCheck" onSubmit={submit} noValidate>
    <label htmlFor="try-job">Paste a job link or the job text</label>
    <textarea id="try-job" name="job" rows={4} defaultValue={carried} aria-invalid={error ? true : undefined} aria-describedby={error ? "try-job-error" : undefined} />
    {error && <p className="error" id="try-job-error" role="alert">{error}</p>}
    <Button type="submit" aria-disabled={busy || undefined}>{busy ? "Checking…" : "Check this job"}</Button>
    <p>Free. No account.</p>
  </form>;
}

function Answer({ check, signUp, onAnother }: { check: VisitorCheck; signUp: string; onAnother: () => void }) {
  const fits = check.answer === "fits";
  const checks = check.checks.length > 0 && <ul className="tryChecks">{check.checks.map((one) => <li key={one}>{one}</li>)}</ul>;
  return <>
    {fits && <span className="tryStamp">FITS</span>}
    <h1 className="pageTitle">{check.title}</h1>
    {check.job && <p className="tryRead">{check.job}</p>}
    {check.location && <p>{check.location}</p>}
    {!fits && checks}
    <p className="tryLine">{check.line}</p>
    {fits && checks}
    <div className="tryKeep">
      {fits && <>
        <Button href={signUp} data-try-keep>Create a free account to apply</Button>
        <p>No card. Your CV and answers come with you. Then paste this job again, and we write a CV and letter for it.</p>
      </>}
      <Button type="button" variant={fits ? "secondary" : "primary"} onClick={onAnother}>Check another job</Button>
    </div>
  </>;
}

export default function TryJobs({ town, order, ordering, orderFailed, choose, found, check, signUp, onRetry, onChange, onRestart, onCheck, onAnother, onList, carried }: {
  town?:string|null; order?:PlaceOrder; ordering?:boolean; orderFailed?:string; choose?:(order:PlaceOrder)=>void;
  found: Found; check: Check; signUp: string; onRetry: () => void; onChange: () => void; onRestart: () => void; onCheck: (job: string) => void; onAnother: () => void; onList?: () => void; carried?: string;
}) {
  if (found.state === "single") return <div className="tryJobs">
    {check.state === "checked" ? <Answer check={check} signUp={signUp} onAnother={onAnother} />
      : check.state === "checking" ? <h1 className="pageTitle">Checking this job</h1>
      : <><h1 className="pageTitle">Check a job</h1><CheckForm check={check} onCheck={onCheck} carried={carried} /></>}
    <div className="tryAgain">
      <button type="button" onClick={onList}>See jobs for me</button>
      <button type="button" onClick={onChange}>Change my answers</button>
      <button type="button" onClick={onRestart}>Use another CV</button>
    </div>
  </div>;
  if (found.state === "looking") return <div className="tryJobs"><h1 className="pageTitle">Finding your jobs</h1><p className="tagline">Checking today&apos;s UK jobs against your CV…</p></div>;
  if (found.state === "failed") {
    return <div className="tryJobs">
      <h1 className="pageTitle">That did not work</h1>
      <p className="error" role="alert">{found.message}</p>
      <div className="startActions">
        <Button type="button" onClick={onRetry}>Try again</Button>
        <Button variant="secondary" href={signUp}>Create a free account</Button>
      </div>
    </div>;
  }
  const { title, line } = words(found);
  const win = found.kind === "win", checked = !win && check.state === "checked";
  return <div className="tryJobs">
    {checked ? <Answer check={check} signUp={signUp} onAnother={onAnother} /> : <>
      <h1 className="pageTitle">{win && <><span className="tryCount">{found.total.toLocaleString("en-GB")}</span>{" "}</>}{title}</h1>
      <p className="tagline">{line}</p>
      {!win && check.state !== "checked" && <CheckForm check={check} onCheck={onCheck} />}
      {!win && found.jobs.length > 0 && <h2 className="tryNear">{found.kind === "later" ? "In our list: internships and older adverts" : "The closest in our list"}</h2>}
      {found.jobs.length > 0 && choose && <PlaceChoices town={town ?? null} order={order ?? "near"} choose={choose} busy={ordering} failed={orderFailed}/>}
      {found.jobs.length > 0 && <Jobs jobs={found.jobs} win={win} />}
    </>}
    {win && <div className="tryKeep">
      <Button href={signUp} data-try-keep>Create a free account to apply</Button>
      <p>No card. Your CV and answers come with you. Then we write a CV and letter for each job you choose.</p>
    </div>}
    <p className="tryAgain">
      <button type="button" onClick={onChange}>Change my answers</button>
      <button type="button" onClick={onRestart}>Use another CV</button>
      {!win && !(checked && check.answer === "fits") && <Link href={signUp}>Create a free account</Link>}
    </p>
    {!checked && found.jobs.some((job) => job.sponsor) && <small>Contains public sector information licensed under the Open Government Licence v3.0.</small>}
  </div>;
}
