import { useEffect, useRef, useState } from "react";
import { jobTitle } from "@/lib/agent/applyDesk";
import type { Job } from "./job";

/** A job under "Sent": the employer's confirmation, or else the day, where we know it. */
export function SentJob({ job, now = Date.now(), undo, saving }: { job: Job; now?: number; undo?: () => void; saving?: boolean }) {
  const proof = /^https:\/\//i.test(job.confirmation_url ?? "") && job.confirmation_url;
  return (
    <article className="ad-job" data-sent-job>
      <a href={job.job_url} target="_blank" rel="noopener noreferrer">{jobTitle(job)}</a>
      {proof && <p className="ad-note"><a href={proof} target="_blank" rel="noopener noreferrer">View confirmation</a></p>}
      {job.took ? <p className="ad-note">Sent {job.took} after you pressed Apply.</p> : !proof && job.sent_on && <p className="ad-note">Sent on {job.sent_on}.</p>}
      {undo && !proof && job.undo_until && job.undo_until > now &&
        <button type="button" className="ad-quiet" disabled={saving} onClick={undo}>Not sent? Put it back</button>}
    </article>
  );
}

export function sentMessage(receipt: { undo?: boolean } | null) {
  return receipt?.undo === true ? "Saved as sent." : "Saved in your tracker as sent.";
}

export function SentNotice({ undo, saving }: { undo: () => void; saving?: boolean }) {
  const remaining = useRef(10000);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [hidden, setHidden] = useState(false);
  const paused = hover || focus || saving;
  useEffect(() => {
    if (paused || hidden) return;
    const start = performance.now();
    const timer = window.setTimeout(() => setHidden(true), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= performance.now() - start;
    };
  }, [paused, hidden]);
  if (hidden) return null;
  return <div className="ad-sent-notice" role="status" aria-atomic="true"
    onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
    onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}>
    {sentMessage({undo:true})} <button type="button" className="ad-quiet" disabled={saving} onClick={undo}>Undo</button>
  </div>;
}
