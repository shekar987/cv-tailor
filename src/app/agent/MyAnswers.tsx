"use client";

import { useState } from "react";
import type { ManualAnswer } from "@/lib/agent/manualAnswers";
import type { Job } from "./job";

type Answers = {known:boolean; rows:ManualAnswer[]};

export function AnswerList({known,rows}: Answers) {
  const [status,setStatus] = useState("");
  async function copy(value:string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied.");
    } catch {
      setStatus("Could not copy. Select the answer and copy it yourself.");
    }
  }
  return <>
    {!known && <p>We cannot read this form's questions</p>}
    {rows.map(({label,value,fix,checkCountry,declare},index)=><div className="ad-answer" key={index}>
      <strong>{label}</strong>
      {checkCountry ? <p>Check which country this is about, then answer it yourself.</p> : declare ? <p>Answer this one yourself on the form.</p> : value ? <><p>{value}</p>
        <button className="ad-quiet" type="button" aria-label={"Copy " + label} onClick={()=>void copy(value)}>Copy</button></>
        : <p>You have not answered this yet. <a href={fix ?? "/customize#eligibility"}>Go to My CV</a></p>}
    </div>)}
    {!rows.length && <a href="/customize#eligibility">Save answers on My CV</a>}
    <span role="status">{status}</span>
  </>;
}

export function MyAnswers({job}: {job:Job}) {
  const [data,setData] = useState<Answers|null>(null);
  const [error,setError] = useState(false);
  async function load() {
    setError(false);
    setData(null);
    try {
      const response = await fetch("/api/agent/jobs?rules=1&manual="+encodeURIComponent(job.id),{cache:"no-store"});
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch { setError(true); }
  }
  return <details className="ad-rest ad-answers" onToggle={event=>{if (event.currentTarget.open) void load();}}>
    <summary>My answers<span className="srOnly"> for {job.company}</span></summary>
    {data ? <AnswerList {...data}/> : error ? <p role="alert">Could not load your answers. Close and reopen to try again.</p>
      : <p role="status">Loading answers…</p>}
  </details>;
}
