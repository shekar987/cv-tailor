"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useBrowser } from "@/components/useBrowser";
import type { BoardPage } from "@/lib/agent/jobsBoard";
import { savePreferences } from "@/lib/cvStore";
import { createClient } from "@/lib/supabase/client";
import { takeOmissions } from "@/lib/startNotice";
import { roleLabel, roleSearch, rolesToSave, savedChoices, withTyped } from "@/lib/targetRole";
import RolePicker from "../start/RolePicker";
import { PlaceChoices } from "../PlaceChoices";
import type { PlaceOrder } from "../../lib/jobPlace";
import { JobResults } from "./JobResults";

/** What "For you" looks for. One line, until there is nothing to look for and nothing found. */
export function LookingFor({ roles, empty, onSave }: { roles: string[]; empty: boolean; onSave: (roles: string[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState(roles);
  const [typed, setTyped] = useState("");
  // Null until they open, close or touch it. An empty list opens it by itself.
  const [picking, setPicking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const wanted = withTyped(draft, typed);
  // "Change" goes when it is pressed, and so does the form. The keyboard goes on in what comes in its place.
  const place = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (picking !== null && document.activeElement === document.body) place.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  }, [picking]);
  function close() { setDraft(roles); setTyped(""); setFailed(false); setPicking(false); }
  if (!(picking ?? (!roles.length && empty))) return <p className="jobs-role" ref={line => { place.current = line; }}>Looking for: <strong>{roles.map(roleLabel).filter(Boolean).join(", ") || "jobs like the ones on your CV"}</strong>
    <button type="button" onClick={() => { setDraft(roles); setPicking(true); }}>Change</button></p>;
  return <form className="jobs-pick" ref={form => { place.current = form; }} onKeyDown={e => { if (e.key === "Escape" && !busy) close(); }} onSubmit={async e => {
    e.preventDefault();
    if (!wanted.length && !roles.length) return;
    setBusy(true);
    setFailed(false);
    // On success the list loads again and this starts afresh.
    if (!await onSave(wanted)) { setBusy(false); setFailed(true); }
  }}>
    <h2>Which job do you want?</h2>
    <RolePicker roles={draft} typed={typed} disabled={busy} onChange={next => { setPicking(true); setDraft(next); }}
      onTyped={text => { setPicking(true); setTyped(text); }} />
    {failed && <p role="alert">We could not save that. Check your connection and try again.</p>}
    <div className="jobs-pick__go">
      <button type="submit" className="td-tailor" disabled={busy || (!wanted.length && !roles.length)}>
        {busy ? "Finding jobs…" : !wanted.length && roles.length ? "Go by my CV instead" : "Show me these jobs"}</button>
      <button type="button" className="jobs-years" disabled={busy} onClick={close}>Cancel</button>
    </div>
    <a className="jobs-years" href="/customize#eligibility">My years of experience</a>
  </form>;
}

export default function Jobs() {
  const params = useSearchParams();
  const browser = useBrowser();
  const all = params.get("tab")==="all";
  const query = new URLSearchParams();
  for (const name of ["tab","q","place","level","sponsor"]) {
    const value=params.get(name);
    if (value) query.set(name,value);
  }
  const search=query.toString();
  const [result,setResult]=useState<{key:string;page?:BoardPage & {remaining:number;paused?:boolean;oneClick?:boolean}}>();
  const [retry,setRetry]=useState(0);
  // The last "For you" answer, so a filter being typed does not close the picker.
  const [mine,setMine]=useState<{roles:string[];empty:boolean}>();
  const timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  // Straight from setup: say once what we left out of their details, and where to add it.
  const [omitted,setOmitted]=useState(0);
  const welcome=params.get("welcome")==="1";
  useEffect(()=>{
    if(!welcome) return;
    let active=true;
    createClient().auth.getSession().then(({data})=>{
      const count=data.session ? takeOmissions(data.session.user.id) : 0;
      if(active && count) setOmitted(count);
    }).catch(()=>{ /* Only a note. The jobs do not wait for it. */ });
    return ()=>{active=false;};
  },[welcome]);
  const [placeRevision,setPlaceRevision]=useState(0);
  const [savingPlace,setSavingPlace]=useState(false);
  const [placeError,setPlaceError]=useState("");
  const saving=useRef(false);
  async function choosePlace(jobOrder:PlaceOrder) {
    setSavingPlace(true);
    setPlaceError("");
    saving.current=true;
    const saved=await savePreferences({jobOrder});
    saving.current=false;
    // Busy until the list in the new order is here.
    if(saved.ok) return setPlaceRevision(n=>n+1);
    setSavingPlace(false);
    setPlaceError("We could not change the order. Try again.");
  }
  async function saveRoles(roles:string[]) {
    const saved=await savePreferences({targetRoles:rolesToSave(roles)});
    if(saved.ok) {
      setMine({roles:savedChoices({targetRoles:rolesToSave(roles)}),empty:false});
      setResult(undefined);
      setRetry(n=>n+1);
    }
    return saved.ok;
  }
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/jobs?"+search,{signal:controller.signal,cache:"no-store"}).then(async res=>{
      if(!res.ok) throw Error();
      const page=await res.json();
      if(controller.signal.aborted) return;
      setResult({key:search,page});
      setPlaceError("");
      if(!search.includes("tab=all") && !page.message) setMine({roles:page.roles??[],empty:!page.rows.length && !search});
    }).catch(()=>{
      if(controller.signal.aborted) return;
      // A new order that did not load leaves the jobs that are on the screen.
      setResult(old=>old?.key===search && old.page ? old : {key:search});
      setPlaceError("We could not load the jobs again. Try again.");
    }).finally(()=>{if(!controller.signal.aborted && !saving.current) setSavingPlace(false);});
    return ()=>controller.abort();
  },[search,retry,placeRevision]);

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
    <h1 className="td-h1">{!all && page && !page.total ? "Jobs for you" : page ? <><span className="jobs-count">{page.total.toLocaleString("en-GB")}</span>{" "}
      {all?"UK ":""}{page.total===1?"job":"jobs"}{all?"":" you can win"}</> : "Jobs"}</h1>
    <nav className="jobs-tabs" aria-label="Job lists">
      <a href={tab(false)} aria-current={!all?"page":undefined}>For you</a>
      <a href={tab(true)} aria-current={all?"page":undefined}>All UK jobs</a>
    </nav>
    {params.get("kept")==="1" && <p className="jobs-role" role="status">This account has a CV already, so we kept that one. <a href="/customize">Change my CV</a></p>}
    {omitted>0 && <p className="jobs-role" role="status">We left out {omitted===1?"1 thing":omitted+" things"} we could not find in your CV. <a href="/customize">Check my CV</a></p>}
    {!all && mine && !page?.message && <LookingFor key={retry+mine.roles.join()} roles={mine.roles} empty={mine.empty} onSave={saveRoles}/>}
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
      <p role="alert">We could not load jobs. <button type="button" className="jobs-years" onClick={()=>{setResult(undefined);setRetry(n=>n+1);}}>Try again</button></p> :
      <>{!all && !search && !page.rows.length && !page.message && <div className="jobs-none">
          <p>Nothing new that passes every check for you today. We look again every morning.</p>
          {page.roles?.length ? <a className="td-tailor" href={"/jobs?tab=all&q="+encodeURIComponent(roleSearch(page.roles[0]))}>See all UK {roleSearch(page.roles[0])} jobs</a>
            : <a className="jobs-years" href="/jobs?tab=all">See all UK jobs</a>}
          <a className="jobs-years" href="/customize">Add more skills to my CV</a>
        </div>}
        {!!page.rows.length && <PlaceChoices town={page.town ?? null} order={page.order ?? "near"} choose={choosePlace} busy={savingPlace} failed={placeError}/>}
        <JobResults key={JSON.stringify([search,retry])} page={page} all={all} restart={()=>setPlaceRevision(n=>n+1)} remaining={page.remaining} paused={page.paused} oneClick={page.oneClick} byHand={browser==="phone" || browser==="computer"} search={search}/></>}
  </>;
}
