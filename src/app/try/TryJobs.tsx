// What a visitor sees after two taps: real jobs with the reason, then the way to keep them.
// Relative imports so tests can render this under node:test.
import type { VisitorJobs } from "../../lib/agent/visitorJobs.ts";
import Button from "../../components/ui/Button.tsx";

export type Found = { state: "looking" } | { state: "failed"; message: string } | ({ state: "found" } & VisitorJobs);

function words({ kind, total, jobs }: VisitorJobs): { title: string; line: string } {
  if (kind === "win") {
    return {
      title: total === 1 ? "job you can win" : "jobs you can win",
      line: (total > jobs.length ? "Here are three. " : "") + (jobs.length === 1 ? "It passed our checks" : "Each one passed our checks") + " against your CV and your answers.",
    };
  }
  return {
    title: "No new job passes every check today",
    line: kind === "later" ? "These pass, but they are internships or older adverts."
      : jobs.length ? "These come closest. The reason is under each one." : "The list changes every night.",
  };
}

/** One line for a screen reader, said when the jobs arrive. */
export function said(found: Found): string {
  if (found.state === "looking") return "Finding your jobs";
  if (found.state === "failed") return "";
  const { title } = words(found);
  return found.kind === "win" ? `${found.total} ${title}` : title;
}

export default function TryJobs({ found, signUp, onRetry, onChange, onRestart }: {
  found: Found; signUp: string; onRetry: () => void; onChange: () => void; onRestart: () => void;
}) {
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
  return <div className="tryJobs">
    <h1 className="pageTitle">{found.kind === "win" && <><span className="tryCount">{found.total.toLocaleString("en-GB")}</span>{" "}</>}{title}</h1>
    <p className="tagline">{line}</p>
    {found.jobs.length > 0 && <ul className="tryList">
      {found.jobs.map((job) => <li key={job.url}>
        {found.kind === "win" && <span className="tryStamp" aria-hidden="true">Fits</span>}
        <a href={job.url} target="_blank" rel="noopener noreferrer">{job.title}</a>
        <p>{job.company} · {job.location} <span>{job.age}</span></p>
        <p className="tryReason">{job.reason}</p>
        {job.sponsor && <p className="tryNote">{job.sponsor}</p>}
      </li>)}
    </ul>}
    <div className="tryKeep">
      <Button href={signUp} data-try-keep>{found.kind === "win" ? "Create a free account to apply" : "Create a free account"}</Button>
      <p>{found.kind === "win" ? "No card. Your CV and answers come with you. Then we write a CV and letter for each job you choose."
        : "No card. Your CV and answers come with you, and new jobs show when you come back."}</p>
    </div>
    <p className="tryAgain">
      <button type="button" onClick={onChange}>Change my answers</button>
      <button type="button" onClick={onRestart}>Use another CV</button>
    </p>
    {found.jobs.some((job) => job.sponsor) && <small>Contains public sector information licensed under the Open Government Licence v3.0.</small>}
  </div>;
}
