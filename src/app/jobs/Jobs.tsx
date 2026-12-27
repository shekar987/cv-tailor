"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { BoardPage } from "@/lib/agent/jobsBoard";
import { JobResults } from "./JobResults";

export default function Jobs() {
  const params = useSearchParams();
  const all = params.get("tab")==="all";
  const query = new URLSearchParams();
  for (const name of ["tab","q","place","level","sponsor"]) {
    const value=params.get(name);
    if (value) query.set(name,value);
  }
  const search=query.toString();
  const [result,setResult]=useState<{key:string;page?:BoardPage & {remaining:number;paused?:boolean;oneClick?:boolean}}>();
  const [retry,setRetry]=useState(0);
  const timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/jobs?"+search,{signal:controller.signal,cache:"no-store"}).then(async res=>{
      if(!res.ok) throw Error();
      const page=await res.json();
      if(!controller.signal.aborted) setResult({key:search,page});
    }).catch(()=>{if(!controller.signal.aborted) setResult({key:search});});
    return ()=>controller.abort();
  },[search,retry]);

  const current=result?.key===search ? result : null;
  const page=current?.page;
  function update(form:HTMLFormElement,delay=0) {
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>{
      const next=new URLSearchParams();
      if(all) next.set("tab","all");
      new FormData(form).forEach((value,key)=>{if(String(value).trim()) next.set(key,String(value).trim());});
      window.history.replaceState(null,"","/jobs"+(next.size?"?"+next:""));
    },delay);
  }
  function tab(showAll:boolean) {
    const next=new URLSearchParams(search);
    if(showAll) next.set("tab","all"); else next.delete("tab");
    return "/jobs"+(next.size?"?"+next:"");
  }
  return <>
    <p className="td-date">Job board · United Kingdom</p>
    <h1 className="td-h1">{page ? <><span className="jobs-count">{page.total.toLocaleString("en-GB")}</span>{" "}
      {all?"UK ":""}{page.total===1?"job":"jobs"}{all?"":" you can win"}</> : "Jobs"}</h1>
    <nav className="jobs-tabs" aria-label="Job lists">
      <a href={tab(false)} aria-current={!all?"page":undefined}>For you</a>
      <a href={tab(true)} aria-current={all?"page":undefined}>All UK jobs</a>
    </nav>
    <form className="jobs-filter" role="search" onSubmit={e=>{e.preventDefault();update(e.currentTarget);}}
      onChange={e=>update(e.currentTarget,e.target instanceof HTMLInputElement && e.target.type==="search"?400:0)}>
      <label className="jobs-search">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
        </svg>
        <input type="search" name="q" aria-label="Title or company" placeholder="Title or company" defaultValue={params.get("q")||""}/>
      </label>
      <input type="search" name="place" aria-label="Place" placeholder="Place" defaultValue={params.get("place")||""}/>
      <select name="level" aria-label="Level" defaultValue={params.get("level")||""}>
        <option value="">Any level</option><option value="intern">Internship</option><option value="junior">Graduate or junior</option>
      </select>
      <label className="jobs-register"><input type="checkbox" name="sponsor" value="1" defaultChecked={params.get("sponsor")==="1"}/>On the sponsor register</label>
    </form>
    {!current ? <p role="status">Looking for jobs…</p> : !page ?
      <p role="alert">We could not load jobs. <button onClick={()=>{setResult(undefined);setRetry(n=>n+1);}}>Try again</button></p> :
      <JobResults key={search} page={page} all={all} remaining={page.remaining} paused={page.paused} oneClick={page.oneClick} search={search}/>}
  </>;
}
