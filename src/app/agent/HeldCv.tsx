"use client";

import { useState } from "react";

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
  busy: boolean;
  onAccept: (right: string[]) => void;
  onRemake: () => void;
  onOwn: (file: File) => void;
};

/** A CV that waits for its owner: why, the CV itself, and three ways on. */
export function HeldCv({ jobId, lines, old, letter, none, busy, onAccept, onRemake, onOwn }: Props) {
  const [right, setRight] = useState<ReadonlySet<string>>(new Set());
  const fix = lines.filter(line => line.startsWith(FIX_FIRST));
  const check = lines.filter(line => !line.startsWith(FIX_FIRST));
  const left = check.filter(line => !right.has(line)).length;
  const file = (doc: string) => `/api/agent/cv?job=${encodeURIComponent(jobId)}&doc=${doc}`;
  return (
    <div data-held-cv={jobId}>
      {none ? <p className="ad-reason"><strong>This job has no CV yet.</strong> Make one, or use your own.</p> : old
        ? <p className="ad-reason"><strong>This CV was made before an update and is not complete.</strong> Make a new one. It takes about a minute.</p>
        : <>
          {!!fix.length && <><p className="ad-reason"><strong>This has to be put right first.</strong> Make a new CV, or use your own.</p>
            <ul className="ad-lines">{fix.map(line => <li key={line}>{line.slice(FIX_FIRST.length)}</li>)}</ul></>}
          {!!check.length && <><p className="ad-reason">We could not find {check.length === 1 ? "this line" : "these lines"} in your main CV. Tick {check.length === 1 ? "it if it is" : "the ones that are"} right.</p>
            <ul className="ad-lines">{check.map(line => (
              <li key={line}><label className="ad-rule"><input type="checkbox" checked={right.has(line)} onChange={() => setRight(all => {
                const next = new Set(all);
                if (!next.delete(line)) next.add(line);
                return next;
              })} /><span>{line}</span></label></li>
            ))}</ul></>}
        </>}
      {none || old || fix.length
        ? <button type="button" className="ad-main" disabled={busy} onClick={onRemake}>{busy ? "Making the CV…" : "Make a new CV"}</button>
        : <button type="button" className="ad-main" disabled={busy || left > 0} onClick={() => onAccept([...right])}>
          {left ? `Use this CV (${left} to tick)` : "Use this CV"}</button>}
      <div className="ad-links">
        {!none && <a className="ad-quiet" href={file("cv")} target="_blank" rel="noopener noreferrer">Read the CV</a>}
        {letter && <a className="ad-quiet" href={file("letter")} target="_blank" rel="noopener noreferrer">Read the letter</a>}
        {!none && !old && !fix.length && <button type="button" className="ad-quiet" disabled={busy} onClick={onRemake}>{busy ? "Making the CV…" : "Make a new CV"}</button>}
        <label className="ad-quiet ad-file">Use my own CV
          <input type="file" accept="application/pdf,.pdf" disabled={busy} onChange={event => {
            const chosen = event.target.files?.[0];
            event.target.value = "";
            if (chosen) onOwn(chosen);
          }} /></label>
      </div>
    </div>
  );
}
