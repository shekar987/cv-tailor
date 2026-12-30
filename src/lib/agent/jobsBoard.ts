import { advertPay, contactTown, orderJobs, placeOrder, skillLine, type PlaceOrder } from "../jobPlace.ts";
import { feedEvidence } from "./feedEvidence.ts";
import type { RouteSupabase } from "../routeAuth";
import { fitPerson, runFitGate } from "../fitGate.ts";
import { compareGates, detectGates, normalizeEligibility } from "../knockouts.ts";
import { skipLabel } from "../todayView.ts";
import { normaliseJobUrl } from "./ats.ts";
import { readControls } from "./controls.ts";
import type { Posting } from "./feed.ts";
import { sourcesEnabled } from "./extraBoards.ts";
import { annotateReposts } from "./feedHistory.ts";
import { lightPage, readFeed } from "./feedStore.ts";
import { winnable } from "./jobGroups.ts";
import { savedChoices } from "../targetRole.ts";

type Light = Omit<Posting,"description">;
export type JobCard = Pick<Light,"title"|"url"|"company"|"location"|"board"> & {
  stamp: "Apply"|"Stretch"|null; reason: string; pay?: string; skills?: string; sponsor: string|null; age: string; older?: boolean; repost?: string;
};
export type BoardPage = { rows: JobCard[]; total: number; town?:string|null; order?:PlaceOrder; message?: string; roles?: string[] };
type Lookup = (company:string) => string|null;
// Trading names often differ from the register, so a missing name proves nothing. Show only a find.
const REGISTERED = "On the UK sponsor register";
const fresh = () => new Date(Date.now()-36*3600000).toISOString();

export async function slotsLeft(db:RouteSupabase, userId:string) {
  return (await boardCapacity(db,userId)).remaining;
}

export async function boardCapacity(db:RouteSupabase, userId:string) {
  const since = new Date().toISOString().slice(0,10)+"T00:00:00Z";
  const [policy, starts, waiting] = await Promise.all([
    readControls(db,userId),
    db.from("apply_events").select("id",{count:"exact",head:true}).eq("user_id",userId)
      .eq("step","extension_start").gte("ts",since).throwOnError(),
    db.from("apply_jobs").select("id",{count:"exact",head:true}).eq("user_id",userId)
      .in("status",["queued","needs_review"]).gte("created_at",since).throwOnError(),
  ]);
  const remaining = policy.blocked ? 0 : Math.max(0,Math.min(policy.cap-policy.sent-policy.pending,10-(starts.count ?? 10)) - (waiting.count ?? 10));
  return {remaining, paused:policy.paused, oneClick:policy.oneClick};
}

export async function readJobs(db:RouteSupabase, userId:string, params:URLSearchParams, lookup:Lookup, stretch=20, allCv=""):Promise<BoardPage> {
  const q = params.get("q")?.trim().toLowerCase() || "";
  const place = params.get("place")?.trim().toLowerCase() || "";
  const level = params.get("level");
  const sponsors = params.get("sponsor")==="1";
  const [settings,master] = await Promise.all([
    db.from("user_settings").select("eligibility,preferences").eq("user_id",userId).maybeSingle().throwOnError(),
    params.get("tab")==="all" ? {data:{text:allCv}} : db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError(),
  ]);
  const cv = master.data?.text ?? "";
  const town = contactTown(cv);
  const preference = placeOrder(settings.data?.preferences?.jobOrder);
  const order = !town && preference==="near" ? "anywhere" : preference;
  const evidence = feedEvidence(cv,[],true);
  const status = normalizeEligibility(settings.data?.eligibility).rightToWork.status;
  const showNote = status==="time_limited" || status==="needs_sponsorship";
  const notes = new Map<string,string|null>();
  function note(company:string) {
    if (!notes.has(company)) notes.set(company,lookup(company));
    return notes.get(company) ?? null;
  }
  // "HR" is looked for at the start of a word. Those two letters are also inside Anthropic and Three.
  const short = /^[a-z]{1,2}$/.test(q) ? new RegExp("\\b"+q) : null;
  const named = (text:string) => short ? short.test(text.toLowerCase()) : text.toLowerCase().includes(q);
  function matches(row:Light) {
    if (q && ![row.title,row.company].some(named)) return false;
    if (!row.location.toLowerCase().includes(place)) return false;
    if (level==="intern" && !/\b(?:interns?|internships?|industrial placement|placement year)\b/i.test(row.title)) return false;
    if (level==="junior" && !/\b(?:graduates?|junior|jr|entry[ -]level|trainee|apprentice)\b/i.test(row.title)) return false;
    return !sponsors || !!note(row.company)?.startsWith(REGISTERED);
  }
  function card(row:Light & {description?:string}, stamp:JobCard["stamp"], reason:string):JobCard {
    const {title,company,url,location,board}=row;
    const days=Math.max(0,Math.floor((Date.now()-Date.parse(row.posted_at ?? row.first_seen_at ?? ""))/86400000));
    const age=Number.isFinite(days) ? (row.posted_at?"Posted ":"First seen ")+days+(days===1?" day":" days")+" ago" : "Date unavailable";
    const text = title+"\n"+(row.description ?? "");
    const skills = skillLine(evidence.shared(text));
    const pay = advertPay(text);
    return {title,company,url,location,board,stamp,pay,skills,reason:stamp==="Apply" ? skills || "The role matches your CV." : reason,age,older:days>60,sponsor:showNote && note(company)?.startsWith(REGISTERED) ? note(company) : null};
  }
  if (params.get("tab")==="all") {
    const start = Math.max(0,Math.floor(Number(params.get("offset"))||0));
    const matchesAll:Light[]=[];
    const cutoff=fresh();

    for (let i=0;;i+=500) {
      const {data}=await lightPage(db,cutoff,i);
      for (const row of data as Light[]) {
        if (!sourcesEnabled && (row.board==="teamtailor" || row.board==="pinpoint")) continue;
        if (!matches(row)) continue;
        matchesAll.push(row);
      }
      if (data.length<500) break;
    }
    const rows=orderJobs(matchesAll,town,order).slice(start,start+30).map(row=>
      card(row,null,row.board==="teamtailor" ? "Open the advert to check it" : "Not checked against your CV"));
    await annotateReposts(db,rows);
    return {rows,total:matchesAll.length,town,order};
  }
  const today=params.get("today")==="1";
  const feed=await readFeed(db,userId,Infinity,{matches, cv, stretch:today?0:stretch});
  const matched=orderJobs(feed.apply,town,order).map(r=>card(r,"Apply",r.reason));
  // Someone who filters for internships came for them, so there the number counts them too.
  const counted=level==="intern" ? matched.filter(row=>!row.older) : matched.filter(winnable);
  const rows=today ? counted.slice(0,3) : matched;
  if (!today) for(const r of orderJobs(feed.skipped,town,order)) rows.push(card(r,"Stretch",r.reason));
  await annotateReposts(db,rows);
  return {rows,town,order,total:counted.length,message:feed.message,roles:savedChoices(settings.data?.preferences)};
}

type Checked = {jobs?:Posting[]; error?:string; rejected?:{url:string;reason:string}[]};
export async function validateBoard(db:RouteSupabase,userId:string,input:unknown,left:number):Promise<Checked> {
  if (!Array.isArray(input) || !input.length || input.length>10 ||
      input.some(url=>typeof url!=="string" || !url.trim() || url.length>2000) ||
      new Set(input.map(normaliseJobUrl)).size!==input.length) return {error:"Choose between 1 and 10 different jobs."};
  if (input.length>left) return {error:left ? "You can apply to "+left+" more today." : "Check your daily limit or pause setting under Setup on Apply."};
  const urls:string[]=input;
  const [feed,settings,queue,cv]=await Promise.all([
    db.from("public_job_feed").select("board,slug,external_id,title,company,url,location,description,posted_at")
      .gte("refreshed_at",fresh()).in("url",urls).throwOnError(),
    db.from("user_settings").select("eligibility").eq("user_id",userId).maybeSingle().throwOnError(),
    db.from("apply_jobs").select("job_url_norm").eq("user_id",userId).in("job_url_norm",urls.map(normaliseJobUrl)).throwOnError(),
    db.from("master_cvs").select("text").eq("user_id",userId).maybeSingle().throwOnError(),
  ]);
  if (!cv.data?.text?.trim()) return {error:"Add your CV on My CV first."};
  const person=fitPerson(settings.data?.eligibility,cv.data.text);
  const queued=new Set(queue.data.map(r=>r.job_url_norm));
  const jobs:Posting[]=[];
  const rejected:NonNullable<Checked["rejected"]>=[];
  for(const url of urls) {
    const job=(feed.data as Posting[]).find(row=>row.url===url);
    if (!job || !(["ashby","greenhouse","lever"].includes(job.board) || (sourcesEnabled && job.board==="pinpoint"))) {
      rejected.push({url,reason:"This advert is no longer listed."});
      continue;
    }
    const jobText=job.title+"\n"+job.description;
    const hard=compareGates(detectGates(jobText),person.eligibility).find(g=>g.verdict==="hard");
    const gate=runFitGate({jobText,ats:job.board,existingApps:[],person});
    const reason=queued.has(normaliseJobUrl(url)) ? "Already queued." :
      hard ? skipLabel(hard.reason) : gate.verdict==="skip" ? skipLabel(gate.reasons[0]) : "";
    if (reason) rejected.push({url,reason});
    else jobs.push(job);
  }
  return rejected.length ? {error:"Unselect these jobs and try again.",rejected} : {jobs};
}
