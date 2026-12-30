"use client";
import { sourcesEnabled } from "@/lib/agent/extraBoards";
import { companyNamesMatch } from "@/lib/companyMatch";
import { useState } from "react";
import { internship, winnable } from "@/lib/agent/jobGroups";
import type { BoardPage, JobCard } from "@/lib/agent/jobsBoard";

export function TodayMatches({page}:{page:BoardPage}) {
  return <section>
    <h1 className="td-h1">{page.total.toLocaleString("en-GB")} {page.total===1?"job":"jobs"} you can win today</h1>
    <ul className="td-list">{page.rows.slice(0,3).map(row=><li key={row.url} className="td-row">
      <div className="td-copy"><a className="td-title" href={row.url} target="_blank" rel="noopener noreferrer">{row.title}</a>
        <p className="td-where">{row.company} · {row.location}</p>
        {row.reason && <p className="td-chip">{row.reason}</p>}
        {row.repost && <p className="td-where">{row.repost}</p>}</div>
      <span className="td-stamp td-stamp--apply">FITS</span>
    </li>)}</ul>
    <a className="td-tailor" href="/jobs">See and apply</a>
  </section>;
}

const supported=(r:JobCard)=>["greenhouse","ashby","lever"].includes(r.board) || (sourcesEnabled && r.board==="pinpoint");
/** byHand: no extension can run in this browser, so nothing here may promise or record a send (JH-128). */
export function topJobs(rows: JobCard[], remaining:number) {
  const picks: JobCard[] = [];
  for (const row of rows) {
    if (picks.length >= Math.min(5,remaining)) break;
    if (winnable(row) && supported(row) && !picks.some(p=>companyNamesMatch(p.company,row.company))) picks.push(row);
  }
  return picks.map(row=>row.url);
}

export function selectionLabel(count:number, oneClick:boolean) {
  if (!count) return "Select jobs";
  return oneClick ? "Apply to "+count+(count===1?" job":" jobs") :
    "Prepare "+count+(count===1?" application":" applications");
}

export function JobResults({page,all,restart,remaining,paused=false,oneClick:switchedOn=false,byHand=false,search=""}:{page:BoardPage;all:boolean;restart?:()=>void;remaining:number;paused?:boolean;oneClick?:boolean;byHand?:boolean;search?:string}) {
  const oneClick=switchedOn && !byHand;
  // Keep choices when the first page changes, but discard the old offsets.
  const [paged,setRows]=useState<{first:JobCard[]; rows:JobCard[]}>();
  const rows=all && paged?.first===page.rows ? paged.rows : page.rows;
  const limit=Math.min(remaining,10);
  const [picked,setSelected]=useState<string[]>([]);
  // Reordering keeps explicit choices. A job no longer in the results must never be sent.
  const selected=picked.filter(url=>rows.some(row=>row.url===url && supported(row))).slice(0,limit);
  const top = all ? [] : topJobs(rows,limit);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [reasons,setReasons]=useState<Record<string,string>>({});
  async function more(){
    setLoading(true);
    setError("");
    try {
      const res=await fetch("/api/jobs?"+search+"&offset="+rows.length,{cache:"no-store"});
      if(!res.ok) throw Error();
      const next:BoardPage=await res.json();
      // A changed preference or contact town changes the meaning of every offset.
      if(next.order!==page.order || next.town!==page.town) {
        if (restart) restart();
        else window.location.reload();
        return;
      }
      if(!next.rows.length) throw Error();
      setRows({first:page.rows,rows:[...rows,...next.rows]});
    } catch {setError("We could not load more jobs. Refresh the page and try again.");}
    finally {setLoading(false);}
  }
  async function apply(){
    setBusy(true);
    setError("");
    try {
      const res=await fetch("/api/agent/jobs",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({board:true,urls:selected,oneClick})});
      const data=await res.json();
      if (!res.ok || data.queuedCount!==selected.length) {
        const failures: {url:string;reason:string}[]=data.rejected??[];
        setReasons(Object.fromEntries(failures.map(item=>[item.url,item.reason])));
        setError(data.error || "Check your queue before trying again.");
        setBusy(false);
        return;
      }
      window.location.assign("/agent?run=1");
    } catch {setBusy(false);setError("We could not confirm these jobs. Check your queue before trying again.");}
  }
  function list(items:JobCard[]) {
    return <ul className="jobs-list">{items.map(row=>{
      const checked=selected.includes(row.url);
      return <li key={row.url} className={checked?"chosen":""}>
        {supported(row) && <label className="jobs-tick">
          <input type="checkbox" checked={checked} disabled={busy||(!checked&&selected.length>=limit)}
            aria-label={"Select "+row.title+" at "+row.company}
            onChange={()=>{setSelected(checked?picked.filter(url=>url!==row.url):[...selected,row.url,...picked.filter(url=>!selected.includes(url) && url!==row.url)]);setError("");}}/>
        </label>}
        <div className="jobs-detail">
          <a href={row.url} target="_blank" rel="noopener noreferrer">{row.title}</a>
          <p>{row.company} · {row.location} <span>{row.age}</span></p>
          {row.repost && <p>{row.repost}</p>}
          <p>{row.reason}</p>
          {row.sponsor && <p className="jobs-note">{row.sponsor}</p>}
          {reasons[row.url] && <strong role="alert">{reasons[row.url]}</strong>}
        </div>
        {row.stamp && <span className={"td-stamp td-stamp--"+row.stamp.toLowerCase()}>{row.stamp==="Apply"?"FITS":row.stamp.toUpperCase()}</span>}
      </li>;
    })}</ul>;
  }
  const internships=rows.filter(internship);
  const permanent=rows.filter(row=>!internship(row));
  const current=all ? permanent : permanent.filter(row=>!row.older);
  const older=all ? [] : permanent.filter(row=>row.older);
  const capped=selected.length>=remaining && rows.some(row=>supported(row) && !selected.includes(row.url));
  const stretch=current.filter(r=>r.stamp==="Stretch");
  // The only message on this list is a missing CV.
  if (!rows.length && page.message) return <div className="jobs-none"><p role="status">{page.message}</p>
    <a className="td-tailor" href="/start?setup=1">Add my CV</a></div>;
  // With no filter set, the page above has already said it and shown the next step.
  if (!all && !search && !rows.length) return null;
  if (!rows.length) return <p role="status">No jobs found. Try a different search or change the filters.</p>;
  return <>
    {(top.length > 0 || selected.length > 0) && <button type="button" className="td-quiet" disabled={busy}
      onClick={() => {setSelected(selected.length ? [] : top);setError("");}}>
      {selected.length ? "Clear" : "Select the top " + top.length}
    </button>}
    {list(current.filter(r=>r.stamp!=="Stretch"))}
    {!!stretch.length && <><h2>Worth a stretch</h2>{list(stretch)}</>}
    {!!older.length && <><h2>Older, still listed</h2>{list(older)}</>}
    {!!internships.length && <><h2>Internships</h2>{list(internships)}</>}
    {all && rows.length<page.total && <button className="jobs-more" onClick={more} disabled={loading}>{loading?"Loading…":"Show more"}</button>}
    {rows.some(r=>r.sponsor) && <small>Contains public sector information licensed under the Open Government Licence v3.0.</small>}
    <div className="jobs-bar">
      {error && <p role="alert">{error}</p>}
      <div>
        <span aria-live="polite">{selected.length} selected</span>
        <button className="td-tailor" disabled={!selected.length||busy} onClick={apply}>
          {busy?"Preparing CVs…":selectionLabel(selected.length,oneClick)}
        </button>
      </div>
      <small>{oneClick?"Apply in one click is on. In Chrome with our extension we fill and send each form. Without it, you send each one yourself.":byHand?"You send each form yourself.":"You check each one before it is sent."}</small>
      {paused ? <small>Apply is paused.</small> : capped && <small role="status">You can apply to {remaining} more today.</small>}
    </div>
  </>;
}
