import { jobTitle } from "@/lib/agent/applyDesk";
import type { Job } from "./job";

/** A job under "Sent": the employer's confirmation, or else the day, where we know it. */
export function SentJob({ job }: { job: Job }) {
  const proof = /^https:\/\//i.test(job.confirmation_url ?? "") && job.confirmation_url;
  return (
    <article className="ad-job" data-sent-job>
      <a href={job.job_url} target="_blank" rel="noopener noreferrer">{jobTitle(job)}</a>
      {proof && <p className="ad-note"><a href={proof} target="_blank" rel="noopener noreferrer">View confirmation</a></p>}
      {job.took ? <p className="ad-note">Sent {job.took} after you pressed Apply.</p> : !proof && job.sent_on && <p className="ad-note">Sent on {job.sent_on}.</p>}
    </article>
  );
}
