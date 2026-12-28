"use client";

import { useState, type ReactNode } from "react";
import { More } from "./More";

const FIX_FIRST = "Fix first: ";
type Props = {
  jobId: string;
  /** Lines our check could not match with the main CV. */
  lines: string[];
  /** Made before 27 December 2026: not complete, so it can only be made again. */
  old: boolean;
  letter: boolean;
  /** No CV was saved for this job, for example when making it was cut off. */
  none?: boolean;
  /** Back on the queue with lines that nobody ticked. They can be ticked again on a new one. */
  unchecked?: boolean;
  busy: boolean;
  /** The orange button of the page is this one. */
  main?: boolean;
  /** The job, for a screen reader. */
  about?: string;
  onAccept: (right: string[]) => void;
  onRemake: () => void;
  onOwn: (file: File) => void;
  /** What else the job offers. */
  children?: ReactNode;
};

export const fileOf = (jobId: string, doc: string) => `/api/agent/cv?job=${encodeURIComponent(jobId)}&doc=${doc}`;

function OwnFile({ label, busy, onOwn }: { label: string; busy: boolean; onOwn: (file: File) => void }) {
  return <label className="ad-quiet ad-file">{label}
    <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => {
      const chosen = event.target.files?.[0];
      event.target.value = "";
      if (chosen) onOwn(chosen);
    }} /></label>;
}

/** Which files go out with a job, and the way to send another CV. */
export function CvLinks({ jobId, cv, letter, own, busy, onOwn }: {
  jobId: string;
  /** There is a CV, and a letter, to read. */
  cv: boolean;
  letter: boolean;
  /** The CV is the user's own file. */
  own?: boolean;
  busy: boolean;
  onOwn: (file: File) => void;
}) {
  return <>
    {cv && <a className="ad-quiet" data-cv-links href={fileOf(jobId, "cv")} target="_blank" rel="noopener noreferrer">Read the CV</a>}
    {letter && <a className="ad-quiet" href={fileOf(jobId, "letter")} target="_blank" rel="noopener noreferrer">Read the letter</a>}
    <OwnFile label={own ? "Change the CV" : "Use my own CV"} busy={busy} onOwn={onOwn} />
  </>;
}

/** A CV that waits for its owner: why, and the one way on. The CV itself and the other ways are behind "More". */
export function HeldCv({ jobId, lines, old, letter, none, unchecked, busy, main = true, about = "this job", onAccept, onRemake, onOwn, children }: Props) {
  const [right, setRight] = useState<ReadonlySet<string>>(new Set());
  const fix = lines.filter(line => line.startsWith(FIX_FIRST));
  const check = lines.filter(line => !line.startsWith(FIX_FIRST));
  const left = check.filter(line => !right.has(line)).length;
  const listed = !none && !old && !unchecked;
  /** Why only a new CV helps. */
  const why = none ? "This job has no CV yet." : old ? "This CV is not complete." : unchecked ? "Some lines in this CV still need your check." : fix.length ? "This has to be put right first." : "";
  const button = main ? "ad-main" : "ad-setup-btn";
  return (
    <div data-held-cv={jobId}>
      {why && <p className="ad-reason">{why}{busy && " A new one takes about a minute."}</p>}
      {listed && !!fix.length && <ul className="ad-lines">{fix.map(line => <li key={line}>{line.slice(FIX_FIRST.length)}</li>)}</ul>}
      {listed && !!check.length && <><p className="ad-reason">Check {check.length === 1 ? "this line" : "these lines"} against your main CV. Tick {check.length === 1 ? "it if it is" : "the ones that are"} right.</p>
        <ul className="ad-lines">{check.map(line => (
          <li key={line}><label className="ad-rule"><input type="checkbox" checked={right.has(line)} onChange={() => setRight(all => {
            const next = new Set(all);
            if (!next.delete(line)) next.add(line);
            return next;
          })} /><span>{line}</span></label></li>
        ))}</ul></>}
      <div className="ad-act">
        {why
          ? <button type="button" className={button} disabled={busy} onClick={onRemake}>{busy ? "Making the CV…" : "Make a new CV"}</button>
          : <button type="button" className={button} disabled={busy || left > 0} onClick={() => onAccept([...right])}>
            {left ? `Use this CV (${left} to tick)` : "Use this CV"}</button>}
        <More about={about}>
          <CvLinks jobId={jobId} cv={!none} letter={letter} busy={busy} onOwn={onOwn} />
          {!why && <button type="button" className="ad-quiet" disabled={busy} onClick={onRemake}>{busy ? "Making the CV…" : "Make a new CV"}</button>}
          {children}
        </More>
      </div>
    </div>
  );
}
