"use client";
// A ready job in a browser that cannot run the extension (JH-128): the employer's form, and the files that go into it.
import { useState } from "react";
import { MyAnswers } from "./MyAnswers";
import { boardOf, formUrl } from "@/lib/agent/oneClick";
import { fileOf } from "./HeldCv";
import type { Job } from "./job";

/** Safari lets a page copy only inside the tap itself, so the clipboard gets the letter as a promise. */
async function copyLetter(jobId: string) {
  const letter = fetch(fileOf(jobId, "letter") + "&text=1", { cache: "no-store" }).then(async response => {
    const text = response.ok ? (await response.text()).trim() : "";
    if (!text) throw Error("No letter.");
    return text;
  });
  if (typeof ClipboardItem === "undefined") return navigator.clipboard.writeText(await letter);
  const blob = letter.then(text => new Blob([text], { type: "text/plain" }));
  blob.catch(() => {}); // Said by the write below.
  return navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
}

export function ByHand({ job, main, onSent }: {
  job: Job;
  /** The orange button of the page is this one. */
  main: boolean;
  /** Keeps it as sent. False: it could not be saved. */
  onSent: () => Promise<boolean>;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const [openError,setOpenError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    setCopied(null);
    try { await copyLetter(job.id); setCopied(true); } catch { setCopied(false); }
  }
  async function sent() {
    setSaving(true);
    setFailed(false);
    if (await onSent()) return; // The job is under Sent now.
    setSaving(false);
    setFailed(true);
  }
  /** Chrome on the computer may still be on its way to this job. From here on, only the user sends it. */
  async function mine(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!boardOf(job.job_url) || job.by_hand) return;
    event.preventDefault();
    const href = event.currentTarget.href;
    const tab = window.open("about:blank","_blank");
    if (tab) tab.opener = null;
    setOpenError(false);
    try {
      const response = await fetch("/api/agent/extension", { method:"POST", keepalive:true,
        headers:{"content-type":"application/json"}, body:JSON.stringify({action:"by_hand",jobId:job.id}) });
      if (!response.ok) throw new Error();
      if (tab) tab.location.replace(href);
      else window.location.assign(href);
    } catch {
      tab?.close();
      setOpenError(true);
    }
  }
  return <>
    <a className={main ? "ad-main" : "ad-setup-btn"} href={formUrl(job.job_url) ?? job.job_url} target="_blank" rel="noopener noreferrer" onClick={mine} onAuxClick={event=>{if (event.button===1) void mine(event);}}>Open the form</a>
    <div className="ad-links ad-hand" data-by-hand={job.id}>
      <a className="ad-quiet" href={fileOf(job.id, "cv")} download={job.tailored_cv?.cvFileName ?? "CV.pdf"}>Download CV</a>
      {job.tailored_cv?.letterFileName && <button type="button" className="ad-quiet" onClick={() => void copy()}>{copied ? "Letter copied" : "Copy letter"}</button>}
      <button type="button" className="ad-quiet" disabled={saving} onClick={() => void sent()}>{saving ? "Saving…" : "I applied"}</button>
    </div>
    <MyAnswers job={job} />
    {openError && <p role="alert">Could not reserve this form for you. Try again.</p>}
    <span className="srOnly" role="status">{copied ? "Letter copied" : ""}</span>
    {copied === false && <p className="ad-reason" role="alert">We could not copy the letter. Press Read the letter under More, and copy it there.</p>}
    {failed && <p className="ad-reason" role="alert">We could not save that. Try again.</p>}
  </>;
}
