import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { todayCount } from "../src/lib/todaySection.ts";
import { needsYou, openInitially } from "../src/lib/needsYou.ts";
import NeedsYou from "../src/app/applications/NeedsYou.tsx";
import { readFileSync } from "node:fs";

const day = "2026-12-19";
const now = Date.parse(day+"T12:00Z");
const row = { id:"1", company_name:"Oak", role:"Engineer", status:"applied", followup_date:day };
const collect = (rows: typeof row[]) => needsYou(rows, [], [], now, day);
test("empty, nothing due and all closed default to open without stamps", () => {
  for (const rows of [[], [{...row, followup_date:""}], [{...row,status:"rejected"}]]) {
    assert.equal(collect(rows).length,0);
    assert.equal(openInitially(null,0,false),true);
  }
});
test("one due matches Today, remembered and linked views take priority", () => {
  const items = collect([row]);
  assert.equal(items.length,todayCount([],["1"]));
  assert.equal(openInitially(null,1,false),false);
  assert.equal(openInitially("open",1,false),true);
  assert.equal(openInitially("closed",0,false),false);
  assert.equal(openInitially("closed",1,true),true);
});
test("12 due keep the newest first in needsYou and split into three today and nine later", () => {
  const rows = Array.from({length:12},(_,i)=>({...row,id:String(i),followup_date:"2026-12-"+(10+i%10)}));
  const items = collect(rows.reverse());
  assert.equal(items.length,todayCount([],rows.map(r=>r.id)));
  assert.equal(items[0].date,"2026-12-19");
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:todayList(items).today,later:todayList(items).later,onOpen(){}}));
  assert.equal(html.match(/data-need=/g)?.length,3);
  assert.match(html,/Today · 3/);
  assert.match(html,/Later \(9\)/);
});
test("an older reply sorts before a follow-up, with one action per job", () => {
  const reply = {...row,last_contact_from:"them",last_contact_at:"2026-12-12T12:00:00Z"};
  assert.deepEqual(collect([reply]).map(i=>i.stamp),["REPLY"]);
});
test("More retains tools and legacy links still select a view", () => {
  const board = readFileSync(new URL("../src/app/applications/ApplicationsBoard.tsx",import.meta.url),"utf8");
  const more = board.slice(board.indexOf("<ApplicationTools"),board.indexOf("</ApplicationTools>"));
  for(const tool of ["outcomeBtn","DailyTargetsStrip","InterviewsPanel","ApplicationInsights","Wins","Closed jobs","Company rules","cleanupBtn","exportBtn","SheetToggle","todaySection"]) assert.ok(more.includes(tool),tool);
  assert.match(board,/params.get\("saved"\)/);
  assert.match(board,/get\("status"\)/);
  assert.match(board,/isOwner && hasRows/);
});

import { dueWithin } from "../src/lib/deadlines.ts";
import { upcomingInterviews, PANEL_KINDS } from "../src/lib/interviewsPanel.ts";
import type { PlanEvent } from "../src/lib/plan.ts";

test("dated interviews open prep, unbooked interviews have no stamp", () => {
  const job = {...row,followup_date:null};
  const meeting = {id:"call",application_id:job.id,kind:"interview",status:"to_book"};
  const upcoming = (starts_at: string | null) => upcomingInterviews([job],[{...meeting,starts_at}],now);
  assert.deepEqual(needsYou([job],[],upcoming(null),now,day),[]);
  const [action] = needsYou([job],[],upcoming(day+"T16:00Z"),now,day);
  assert.equal(action.stamp,"PREPARE");
  assert.equal(action.prepHref,"/applications/1/prep");
});
test("the same scheduled events as the radar distinguish follow-ups from deadlines", () => {
  const jobs = ["a","b"].map(id=>({...row,id,followup_date:null}));
  const events: PlanEvent[] = jobs.map(({id},i)=>({id,application_id:id,kind:i?"deadline":"follow_up",
    title:"Contact",status:"scheduled",due_at:day+"T1"+(4+i)+":00Z"}));
  const radar = dueWithin(jobs,now,48,"Europe/London",events,new Set(PANEL_KINDS));
  const items = needsYou(jobs,radar,[],now,day,events);
  assert.equal(items.length,todayCount(radar,[]));
  assert.deepEqual(items.map(i=>[i.eventId,i.stamp]),[["b","DEADLINE"],["a","FOLLOW UP"]]);
});

test("bookings win over 583 old reminders, then deadlines, replies and recent reminders", () => {
  const backlog = Array.from({length:583}, (_,i)=>({...row,id:String(i),followup_date:"2026-11-01"}));
  const jobs = [...backlog, {...row,id:"deadline",next_deadline:day+"T13:00Z"},
    {...row,id:"reply",last_contact_from:"them",last_contact_at:"2026-12-16T11:00Z"},
    {...row,id:"recent"}, {...row,id:"edge",followup_date:"2026-12-05"}];
  const events: PlanEvent[] = (["assessment","screening_call","interview","interview"] as const)
    .map((kind,i)=>({kind,application_id:String(i),id:"e"+i,title:"Meeting",status:"scheduled",
      starts_at:new Date(now+[48,22,30,49][i]*3600000).toISOString()}));
  const radar = dueWithin(jobs,now,48,"Europe/London",events,new Set(PANEL_KINDS));
  const items = needsYou(jobs,radar,upcomingInterviews(jobs,events,now),now,day,events);
  assert.deepEqual(items.filter(i=>!i.older).map(i=>i.id),["1","2","0","deadline","reply","recent","edge"]);
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:todayList(items).today,later:todayList(items).later,onOpen(){}}));
  assert.match(html,/Sun.*10:00 UK/);
  assert.match(html,/<details[^>]*><summary>Later \(578\)/);
  assert.match(html,/aria-label="Prepare for Oak">Open/);
  assert.match(html,/aria-label="Open Oak — Engineer">Open/);
  // Three bookings, the deadline, and the reminder due today, which leads the old ones.
  assert.equal(html.match(/data-urgent="true"/g)?.length,5);
  assert.deepEqual(todayList(items).today.slice(-3).map(i=>i.id).slice(0,2),["recent","edge"]);
});

test("a summer call displays British Summer Time and never a reminder", () => {
  const start = Date.parse("2026-06-01T09:00Z");
  const events: PlanEvent[] = [{id:"c",application_id:"1",kind:"call",title:"Call",status:"scheduled",starts_at:"2026-06-02T09:00Z"}];
  const jobs = [{...row,followup_date:"2026-05-01"}];
  const items = needsYou(jobs,dueWithin(jobs,start,48,"Europe/London",events),[],start,"2026-06-01",events);
  assert.equal(items[0].stamp,"PREPARE");
  assert.match(renderToStaticMarkup(createElement(NeedsYou,{items:todayList(items).today,later:todayList(items).later,onOpen(){}})),/Tue.*10:00 UK/);
});

test("the full list uses the existing exact count even when rows are capped", () => {
  const board = readFileSync(new URL("../src/app/applications/ApplicationsBoard.tsx",import.meta.url),"utf8");
  assert.match(board,/total: typeof data.total === "number" \? data.total/);
  assert.match(board,/<AllApplications total=\{applicationTotal \?\?/);
  assert.equal(board.match(/data-close-no-response-confirm/g)?.length,1);
});

test("a distant booking protects a reminder even beyond the panel, a cancelled one does not", () => {
  const event: PlanEvent = {id:"later",application_id:row.id,kind:"interview",title:"Final",
    starts_at:"2027-01-11T12:00Z",status:"scheduled"};
  assert.deepEqual(needsYou([row],[],[],now,day,[event]),[]);
  assert.equal(needsYou([row],[],[],now,day,[{...event,status:"cancelled"}])[0].stamp,"FOLLOW UP");
});

test("a fresh reply stops reminders on Applications and Today without hiding a deadline", async () => {
  const { dueWithin } = await import("../src/lib/deadlines.ts");
  const { onToday } = await import("../src/lib/agent/outcomes.ts");
  const { isFollowupDueToday } = await import("../src/lib/followupsDue.ts");
  const { isFollowupDueThisWeek } = await import("../src/lib/tracker.ts");
  const reply = { ...row, date_applied:"2026-12-10", last_contact_from:"them", last_contact_at:day+"T11:58:00Z" };
  assert.equal(onToday(reply, day), false);
  assert.equal(isFollowupDueToday(reply, day), false);
  assert.equal(isFollowupDueThisWeek(reply, day), false);
  assert.deepEqual(dueWithin([reply], now), []);
  const stale = dueWithin([row], now);
  const items = needsYou([reply], stale, [], now, day);
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:todayList(items).today,later:todayList(items).later,onOpen(){}}));
  assert.match(html, /Replied: your move/);
  assert.doesNotMatch(html, /FOLLOW UP/);
  assert.equal(needsYou([{...reply, last_contact_at:null}], [], [], now, day)[0].stamp, "REPLY");
  const deadline = { ...reply, next_deadline:day+"T16:00:00Z" };
  assert.deepEqual(dueWithin([deadline], now).map(item => item.kind), ["deadline"]);
});

test("the follow-up button shows Open and names the job for screen readers", () => {
  const html = renderToStaticMarkup(createElement(NeedsYou, {items:collect([row]),later:[],onOpen(){}}));
  assert.match(html, /<button[^>]*aria-label="Open Oak — Engineer">Open<\/button>/);
});

test("the tools at the foot of Applications have a specific name", async () => {
  const {default: Tools} = await import("../src/app/applications/ApplicationTools.tsx");
  const html = renderToStaticMarkup(createElement(Tools, {children:"Tools"}));
  assert.match(html, /<summary>Outcomes, wins and closed jobs<\/summary>/);
});

test("the All tab and tracked summary use the count-only result even on a partial page", async () => {
  const {default: List} = await import("../src/app/applications/AllApplications.tsx");
  const html = renderToStaticMarkup(createElement(List, {total:2468,open:false,toggle(){},children:"Page"}));
  assert.match(html,/All applications · 2468/);
  const board = readFileSync(new URL("../src/app/applications/ApplicationsBoard.tsx",import.meta.url),"utf8");
  assert.ok(board.includes("const trackedTotal = applicationTotal ?? serverCounts?.total ?? rows.length"));
  assert.ok(board.includes("total={trackedTotal}") && board.includes("{fmt(trackedTotal)}</strong> tracked"));
  const api = readFileSync(new URL("../src/app/api/applications/route.ts",import.meta.url),"utf8");
  assert.ok(api.includes('select("id", { count: "exact", head: true }).eq("user_id", userId)'));
});

test("overdue reminders use skip grey and the orange window ends at exactly 48 hours", () => {
  const jobs = [-1, 0, 48, 49].map(h => ({ ...row, id:String(h), followup_date:null }));
  const events: PlanEvent[] = jobs.map(({id}) => ({id,application_id:id,kind:"follow_up",
    title:"Contact",status:"scheduled",due_at:new Date(now+Number(id)*3600000).toISOString()}));
  const items = needsYou(jobs, dueWithin(jobs,now,72,"Europe/London",events), [], now, day, events);
  assert.deepEqual(Object.fromEntries(items.map(item => [item.id,item.urgent])),{"-1":false,0:true,48:true,49:false});
  const css = readFileSync(new URL("../src/app/applications/applications.css",import.meta.url),"utf8");
  assert.match(css,/\.need b \{\s*color: #6B655B/);
  assert.match(css,/\.need b\[data-urgent="true"\] \{ color: var\(--jh-stamp-text\)/);
});

import { todayList } from "../src/lib/todayList.ts";

test("689 reminders give three priority rows and a folded remainder with no mounted jobs", () => {
  const rows = Array.from({length:689}, (_,i) => ({
    ...row, id:String(i), company_name:"Fiction "+i, status:i===688?"screening":"applied",
    contact_email:i===687?"pat@example.org":null, referral:i===686,
  }));
  const { today, later } = todayList(collect(rows));
  assert.deepEqual(today.map(n=>n.id),["688","687","686"]);
  assert.equal(later.length,686);
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:today,later,onOpen(){}}));
  assert.match(html,/Today · 3/);
  assert.match(html,/Later \(686\)/);
  assert.equal(html.match(/data-need=/g)?.length,3);
  assert.doesNotMatch(html,/Fiction 685/);
});

test("every interview comes before tests, deadlines, four replies and three reminders", () => {
  const rows = Array.from({length:17}, (_,i)=>({...row,id:String(i),
    last_contact_from:i>=7 && i<11?"them":null, next_deadline:i===6?day+"T13:00Z":null}));
  const events: PlanEvent[] = rows.slice(0,6).map(({id},i)=>({id,application_id:id,title:"Meeting",
    kind:i===0?"assessment":"interview",status:"scheduled",starts_at:day+"T1"+(3+i)+":00Z"}));
  const needs = needsYou(rows,dueWithin(rows,now,48,"Europe/London",events,new Set(PANEL_KINDS)),upcomingInterviews(rows,events,now),now,day,events);
  const {today,later} = todayList(needs);
  assert.deepEqual(today.map(n=>n.id),["1","2","3","4","5","0","6","7","8","9","10","11","12","13"]);
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:today,later,onOpen(){}}));
  assert.equal(html.match(/data-need=/g)?.length,14);
});

test("closed rows, pending referrals and future follow-up dates stay out even with a radar entry", () => {
  const jobs = [{...row,status:"rejected"}, {...row,id:"2",applicationFlags:{referralPending:true}},
    {...row,id:"3",status:"screening",followup_date:"2026-12-20"}];
  const events: PlanEvent[] = [{id:"closed",application_id:"1",kind:"interview",title:"Call",status:"scheduled",starts_at:day+"T15:00Z"}];
  assert.deepEqual(todayList(needsYou(jobs,dueWithin(jobs,now),[],now,day,events)),{today:[],later:[]});
});

test("a copyable follow-up uses only stored details, with or without a name and date", async () => {
  const {followupMessage} = await import("../src/lib/followupMessage.ts");
  const job = {company:"Cedar Quay",role:"Library Assistant"};
  const plain = followupMessage(job);
  const named = followupMessage({...job,contactName:"Jo",dateApplied:"2026-12-01"});
  assert.match(plain,/^Hello,\n/);
  assert.doesNotMatch(plain,/December|\d/);
  assert.match(named,/^Hello Jo,\n/);
  assert.match(named,/1 Dec(ember)? 2026/);
  for (const message of [plain,named]) {
    const count = message.trim().split(/\s+/).length;
    assert.ok(count>=60 && count<=90,String(count));
    assert.match(message,/Cedar Quay/);
    assert.match(message,/Library Assistant/);
    assert.doesNotMatch(message,/your reply|your response|—|–/i);
  }
});

test("Today reads live rows and days to write again, without text, and agrees with Applications on the same rows", async () => {
  const {readTodayRows} = await import("../src/lib/todayRows.ts");
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const rows = [
    {...row,id:"reply",status:"offer",last_contact_from:"them"},
    {...row,id:"offer",status:"offer",next_deadline:"2026-12-20T10:00Z"},
    {...row,id:"ready",status:"ready to submit",next_deadline:"2026-12-20T10:00Z"},
    ...Array.from({length:505},(_,i)=>({...row,id:String(i),status:i===504?"screening":"applied"}))];
  const ended = {...row,status:"rejected",date_applied:"2026-09-30"};
  const closedRows = [{...ended,id:"again",followup_date:"2026-12-15"}, {...ended,id:"old-chase",followup_date:"2026-10-14"},
    {...ended,id:"no-date",date_applied:null}];
  const columns: string[] = [];
  const db = {from(table:string) {
    assert.equal(table,"applications");
    let select = "", flag = "", live = false, closed = false, own = false, until = "";
    return {
      select(value:string){columns.push(value);select=value;return this;},
      eq(k:string,v:string){own=k==="user_id" && v==="caller";return this;},
      not(k:string,op:string,v:string){
        live=k==="status" && op==="in" && ["rejected","withdrawn","ghosted","accepted"].every(s=>v.includes(s))
          && !/offer|saved|applied|interview/i.test(v);
        return this;
      },
      is(k:string,v:null){closed=k==="closed_at" && v===null;return this;},
      filter(_key:string,_op:string,value:string){flag=value;return this;},
      lte(k:string,v:string){assert.equal(k,"followup_date");until=v;return this;},
      limit(){
        assert.ok(own && /^\d{4}-\d{2}-\d{2}$/.test(until));
        assert.match(flag,/rejected/);
        assert.doesNotMatch(flag,/applied|offer|accepted|interview/i);
        return {data:closedRows,error:null};
      },
      order(){return this;},
      range(a:number,b:number){
        assert.ok(own && live && closed);
        return {data:select==="id" ? flag.includes("referral-pending")?[{id:"0"}]:[] : rows.slice(a,b+1),error:null};
      },
    };
  }};
  const light = await readTodayRows(db as never,"caller");
  assert.equal(light.length,509);
  assert.deepEqual(light.filter(r=>r.status==="rejected").map(r=>r.id),["again"]);
  assert.doesNotMatch(columns.join(","),/notes|description|gates|letter|tailored_cv/);
  for (const key of ["last_contact_from","followup_date","contact_email","next_deadline","date_applied"]) assert.ok(columns.join().includes(key));
  const events: PlanEvent[] = [{id:"event",application_id:"3",kind:"interview",status:"scheduled",starts_at:day+"T13:00Z",title:"Interview"}];
  const full = [...rows,...closedRows].map(r=>r.id==="0"?{...r,applicationFlags:{referralPending:true}}:r);
  const expected = todayList(needsYou(full,dueWithin(full,now,48,"Europe/London",events,new Set(PANEL_KINDS)),upcomingInterviews(full,events,now),now,day,events)).today;
  assert.deepEqual(applicationTasks(light,events,now),expected);
  for (const id of ["reply","offer","ready"]) assert.equal(expected.find(n=>n.id===id)?.stamp,id==="reply"?"REPLY":"DEADLINE");
});

test("a day to write again comes back once, above the chases, and only when it was set for that", () => {
  const ended = {...row,status:"rejected",date_applied:"2026-10-25"};
  const pick = (extra:object, time=now, today=day) => needsYou([{...ended,...extra}],[],[],time,today);
  assert.deepEqual(pick({followup_date:"2026-12-15"}).map(n=>[n.stamp,n.again,n.rowDate,n.dateApplied]),[["FOLLOW UP",true,"2026-12-15","2026-10-25"]]);
  for (const status of ["withdrawn","ghosted","Rejected"]) assert.equal(pick({status,followup_date:"2026-12-15"}).length,1,status);
  assert.equal(pick({closed_at:"2026-11-12T12:00:00Z",followup_date:"2026-12-15"}).length,1);
  // Not yet, a chase nobody cleared, a won job, or an application with no date sent.
  for (const extra of [{followup_date:"2026-12-20"},{followup_date:"2026-11-08"},{status:"accepted",followup_date:"2026-12-15"},{date_applied:null,followup_date:"2026-12-15"}]) {
    assert.deepEqual(pick(extra),[],JSON.stringify(extra));
  }
  const rows = [...Array.from({length:5},(_,i)=>({...row,id:String(i),status:"interview"})),{...ended,id:"again",followup_date:"2026-12-01"}];
  const list = todayList(needsYou(rows,[],[],now,day));
  assert.equal(list.today[0].id,"again");
  assert.equal(list.today.length,4);
  // Five days to write again on one day: three places of their own, and the chases keep theirs.
  const many = [...rows,...["b","c","d"].map(id => ({...ended,id,followup_date:"2026-12-01"}))];
  const both = todayList(needsYou(many,[],[],now,day));
  assert.deepEqual(both.today.map(n=>!!n.again),[true,true,true,false,false,false]);
  assert.equal(both.later.length,3);
  const html = renderToStaticMarkup(createElement(NeedsYou,{items:list.today,later:[],onOpen(){}}));
  assert.match(html,/WRITE AGAIN/);
  assert.equal(html.match(/>FOLLOW UP</g)?.length,3);
});

test("a day to write again has its own words and a way out, and a cold message is never called an application", async () => {
  const {followupMessage} = await import("../src/lib/followupMessage.ts");
  const fact = {company:"Cedar Quay",role:"Library Assistant",contactName:"Jo",dateApplied:"2026-10-25"};
  const again = followupMessage({...fact,again:true});
  assert.match(again,/^Hello Jo,\n\nI applied for the Library Assistant role at Cedar Quay on 25 Oct 2026\. It did not work out then/);
  assert.match(again,/Are you hiring for a role like this now/);
  assert.doesNotMatch(again,/any news|next step/);
  assert.match(followupMessage({company:"Cedar Quay (via an agency)",role:"Library Assistant (remote)"}),/^Hello,\n\nI applied for the Library Assistant role at Cedar Quay\. /);
  assert.match(followupMessage({...fact,role:"Engineer (Backend)"}),/for the Engineer \(Backend\) role/);
  const [coldItem] = needsYou([{...row,source:"cold-email",role:"Software Engineer"}],[],[],now,day);
  assert.equal(coldItem.cold,true);
  assert.match(followupMessage(coldItem),/I wrote to you about work at Oak/);
  assert.doesNotMatch(followupMessage(collect([row])[0]),/I wrote to you/);
  for (const role of ["Cold email (speculative)","Junior Engineer (cold email)","Engineer (cold outreach)","Speculative"]) {
    for (const message of [followupMessage({...fact,role}),followupMessage({...fact,role,again:true})]) {
      assert.match(message,/I wrote to you about work at Cedar Quay on 25 Oct 2026\./);
      assert.match(message,/Are you hiring now/);
      assert.doesNotMatch(message,/applied|application|cold|speculative|role at/i);
      const words = message.trim().split(/\s+/).length;
      assert.ok(words>=50 && words<=90,String(words));
      assert.doesNotMatch(message,/—|–/);
    }
  }
  const {default:TodayTasks} = await import("../src/app/today/TodayTasks.tsx");
  const items = needsYou([{...row,status:"rejected",date_applied:"2026-10-25",followup_date:"2026-12-15"}],[],[],now,day);
  const html = renderToStaticMarkup(createElement(TodayTasks,{items,remove(){}}));
  assert.match(html,/Closed\. Write to them again from <time dateTime="2026-12-15">Tue 15 Dec</);
  for (const press of ["Not now","Write it","Copy","I sent it","Drop it"]) assert.ok(html.includes(press),press);
  const chase = renderToStaticMarkup(createElement(TodayTasks,{items:collect([row]),remove(){}}));
  assert.doesNotMatch(chase,/Drop it|again/);
});

test("writing again or dropping it clears the day, and Not now moves it a week", async t => {
  const {saveReminder,dropReminder} = await import("../src/app/today/reminders.ts");
  const [item] = needsYou([{...row,status:"rejected",date_applied:"2026-10-25",followup_date:"2026-12-15"}],[],[],now,day);
  const put = t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true}));
  const sent = () => JSON.parse(String(put.mock.calls.at(-1)!.arguments[1]?.body));
  await saveReminder(item,true,day);
  assert.deepEqual(sent(),{id:"1",followup_date:null,last_contact_from:"me"});
  await dropReminder(item);
  assert.deepEqual(sent(),{id:"1",followup_date:null,append_note:"Will not write again (the day was 15 Dec 2026)."});
  await saveReminder(item,false,day);
  assert.deepEqual(sent(),{id:"1",followup_date:"2026-12-26"});
  put.mock.mockImplementation(async()=>Response.json({applied:false},{status:202}));
  await assert.rejects(dropReminder(item));
});

test("both pages pick the same three when priority and date are equal", () => {
  const rows = ["e","b","d","a","c"].map(id => ({...row, id, company_name:"Fiction "+id}));
  const ids = (list:typeof rows) => todayList(collect(list)).today.map(n=>n.id);
  assert.deepEqual(ids(rows),["a","b","c"]);
  assert.deepEqual(ids([...rows].reverse()),["a","b","c"]);
});

test("what is due today comes before what is planned for tomorrow", () => {
  const tomorrow = ["a","b","c"].map(id=>({...row,id,status:"interview",followup_date:""}));
  const events: PlanEvent[] = tomorrow.map(({id})=>({id:"e"+id,application_id:id,kind:"follow_up",title:"Write",status:"scheduled",due_at:"2026-12-20T10:00:00Z"}));
  const rows = [...tomorrow,{...row,id:"today"}];
  const needs = needsYou(rows,dueWithin(rows,now,48,"Europe/London",events,new Set(PANEL_KINDS)),[],now,day,events);
  assert.equal(needs.length,4);
  assert.deepEqual(todayList(needs,now).today.map(n=>n.id),["today","a","b"]);
});

test("a job that is due today keeps its place when the plan has another reminder for tomorrow", () => {
  const interview = {...row,id:"both",status:"interview"};
  const old = ["x","y","z"].map(id=>({...row,id,status:"interview",followup_date:"2026-11-02"}));
  const events: PlanEvent[] = [{id:"e",application_id:"both",kind:"follow_up",title:"Write",status:"scheduled",due_at:"2026-12-20T10:00:00Z"}];
  const rows = [...old,interview];
  const needs = needsYou(rows,dueWithin(rows,now,48,"Europe/London",events,new Set(PANEL_KINDS)),[],now,day,events);
  assert.equal(needs.find(n=>n.id==="both")?.date,day);
  assert.deepEqual(todayList(needs,now).today.map(n=>n.id),["both","x","y"]);
});

test("a chase left for weeks gives its place on Today to the one that fell due last", () => {
  const due = (id:string,followup_date:string,status="interview") => ({...row,id,status,company_name:"Fiction "+id,followup_date});
  const rows = [due("old1","2026-11-02"),due("old2","2026-11-03"),due("old3","2026-11-04"),due("new",day,"screening"),due("plain",day,"applied")];
  const {today,later} = todayList(collect(rows));
  assert.deepEqual(today.map(n=>n.id),["new","old3","old2"]);
  assert.deepEqual(later.map(n=>n.id),["old1","plain"]);
});

import { applicationTasks } from "../src/lib/todayList.ts";
import { interviewAgenda } from "../src/lib/interviewAgenda.ts";
import TodayTasks from "../src/app/today/TodayTasks.tsx";

const exam: PlanEvent = { id:"exam", application_id:"1", title:"Exercise", kind:"assessment", status:"scheduled", due_at:"2027-01-02T20:42Z" };
function compareBooking(event: PlanEvent, instant: string, expected: string) {
  const time = Date.parse(instant);
  const jobs = [{ ...row, followup_date:null }];
  const next = interviewAgenda(jobs, [event], time).next[0];
  assert.equal(next.when, expected);
  const items = applicationTasks(jobs, [event], time);
  const text = renderToStaticMarkup(createElement(TodayTasks,{items,remove(){}})).replace(/<[^>]+>/g,"");
  assert.ok(text.includes(expected.startsWith("Finish") ? "Test, f"+expected.slice(1) : next.label+" "+expected), text);
}

test("Today and Interviews agree about timed tests and UK dates across New Year", () => {
  for (const kind of ["assessment","take_home"] as const) {
    const e = {...exam,kind};
    compareBooking(e,"2026-12-31T21:00Z","Finish before Sat 2 Jan, 20:42 UK");
    compareBooking(e,"2027-01-02T20:41Z","Finish before Sat 2 Jan, 20:42 UK");
    const after = Date.parse("2027-01-02T20:43Z");
    assert.equal(interviewAgenda([], [e], after).past.length,1);
    assert.equal(applicationTasks([{...row,followup_date:null}], [e], after).length,0);
    compareBooking({...e,date_only:true},"2027-01-02T23:59Z","Finish by Sat 2 Jan");
    compareBooking({...e,starts_at:"2027-01-02T14:00Z"},"2027-01-01T14:00Z","Sat 2 Jan, 14:00 UK, finish before Sat 2 Jan, 20:42 UK");
    compareBooking({...e,starts_at:e.due_at,due_at:null},"2027-01-01T14:00Z","Sat 2 Jan, 20:42 UK");
    compareBooking({...e,starts_at:e.due_at,due_at:"2027-01-01T10:00Z"},"2027-01-01T14:00Z","Sat 2 Jan, 20:42 UK");
  }
  compareBooking({...exam,kind:"interview"},"2027-01-01T14:00Z","Sat 2 Jan, 20:42 UK");
  assert.equal(interviewAgenda([], [{...exam,kind:"interview"}], Date.parse("2027-01-02T20:43Z")).next.length,1);
});

test("summer tests expire at UK midnight for a day and show BST for a time", () => {
  const e = {...exam,due_at:"2027-07-02T19:42Z"};
  compareBooking(e,"2027-07-02T18:00Z","Finish before Fri 2 Jul, 20:42 UK");
  compareBooking({...e,date_only:true},"2027-07-02T22:59Z","Finish by Fri 2 Jul");
  assert.equal(interviewAgenda([], [{...e,date_only:true}], Date.parse("2027-07-02T23:00Z")).past.length,1);
});

test("only dates more than six calendar months away include the year", () => {
  for (const [date,year] of [["2026-12-30",""],["2026-07-01",""],["2026-06-30","2026"],["2027-07-01",""],["2027-07-02","2027"]]) {
    const agenda = interviewAgenda([], [{...exam,due_at:date}], Date.parse("2027-01-01"));
    const item = agenda.next[0] ?? agenda.past[0] ?? agenda.older[0];
    assert.equal(item.when.match(/\((\d{4})\)/)?.[1] ?? "",year,date);
  }
});

test("an expired test cannot return to Today as an unread invitation", () => {
  const unread = {...exam,title:"[unread] Exercise",created_at:"2026-12-28T10:00Z"};
  assert.equal(applicationTasks([{...row,followup_date:null}], [unread], Date.parse("2027-01-02T20:43Z")).length,0);
});

test("Applications uses the test time and opens the row rather than an interview pack", () => {
  const render = (event: PlanEvent) => {
    const items = applicationTasks([row], [event], Date.parse("2027-01-01T21:00Z"));
    return renderToStaticMarkup(createElement(NeedsYou,{items,later:[],onOpen(){}}));
  };
  const html = render(exam);
  assert.match(html,/Finish before Sat 2 Jan, 20:42 UK/);
  assert.doesNotMatch(html,/Booked|\/prep/);
  assert.match(html,/<button[^>]+aria-label="Open Oak [^"]+">Open<\/button>/);
  assert.match(render({...exam,kind:"take_home",date_only:true}),/Finish by Sat 2 Jan/);
  assert.match(render({...exam,starts_at:"2027-01-02T10:00Z"}),/Sat 2 Jan, 10:00 UK, finish before Sat 2 Jan, 20:42 UK/);
  const interview = render({...exam,kind:"interview"});
  assert.match(interview,/Booked/);
  assert.match(interview,/href="\/applications\/1\/prep"/);
});

test("a test that has opened stays in view until its deadline, then asks what happened", () => {
  for (const kind of ["assessment","take_home"] as const) {
    const open = {...exam,kind,starts_at:"2026-12-17T10:00Z",due_at:"2027-01-03T20:00Z"};
    const jobs = [{...row,followup_date:null}];
    const at = (time: string) => interviewAgenda([], [open], Date.parse(time));
    const before = at("2027-01-02T12:00Z");
    assert.deepEqual([before.next.length,before.past.length,before.older.length],[1,0,0]);
    compareBooking(open,"2027-01-02T12:00Z","Thu 17 Dec, 10:00 UK, finish before Sun 3 Jan, 20:00 UK");
    const after = at("2027-01-03T20:01Z");
    assert.deepEqual([after.next.length,after.past.length,after.older.length],[0,1,0]);
    assert.equal(applicationTasks(jobs,[open],Date.parse("2027-01-03T20:01Z")).length,0);
    assert.equal(at("2027-01-18T20:00Z").older.length,1);
    const day = {...open,date_only:true};
    assert.equal(interviewAgenda([], [day], Date.parse("2027-01-03T23:59Z")).next.length,1);
    assert.equal(applicationTasks(jobs,[day],Date.parse("2027-01-03T23:59Z")).length,1);
    assert.equal(interviewAgenda([], [day], Date.parse("2027-01-04T00:00Z")).past.length,1);
  }
  const interview = {...exam,kind:"interview" as const,starts_at:"2026-12-17T10:00Z",due_at:"2027-01-03T20:00Z"};
  assert.equal(interviewAgenda([], [interview], Date.parse("2027-01-02T12:00Z")).older.length,1);
});

test("only a move to Assessment without an open test or a deadline needs a date", async () => {
  const { askDeadline } = await import("../src/app/applications/AssessmentDeadline.tsx");
  assert.ok(askDeadline(row,"assessment",[]));
  assert.ok(!askDeadline(row,"interview",[]));
  assert.ok(!askDeadline({...row,next_deadline:day},"assessment",[]));
  for (const kind of ["assessment","take_home"]) {
    const event = {application_id:row.id,kind,status:"scheduled"};
    assert.ok(!askDeadline(row,"assessment",[event]));
    assert.ok(!askDeadline(row,"assessment",[{...event,status:"to_book"}]));
    assert.ok(askDeadline(row,"assessment",[{...event,status:"done"}]));
    assert.ok(askDeadline(row,"assessment",[{...event,application_id:"other"}]));
  }
});

test("the deadline prompt starts blank and writes a UK deadline, never a start", async () => {
  const { default: Prompt, deadlineInput } = await import("../src/app/applications/AssessmentDeadline.tsx");
  const html = renderToStaticMarkup(createElement(Prompt,{id:"1",onSkip(){},onSaved(){}}));
  assert.match(html,/When does it close\?.*type="date".*type="time".*Save.*Skip/);
  assert.doesNotMatch(html,/value="\d/);
  const noon = Date.parse("2027-07-05T11:00Z");
  assert.equal(deadlineInput("1","2027-07-04","",noon),null);
  assert.equal(deadlineInput("1","2027-07-05","12:00",noon),null);
  assert.equal(deadlineInput("1","2027-07-05","",noon)?.date_only,true);
  const event = deadlineInput("1","2027-07-05","17:24",noon)!;
  assert.equal(event.due_at,"2027-07-05T16:24:00.000Z");
  assert.equal(event.starts_at,null);
  assert.equal(event.date_only,false);
  assert.equal(event.kind,"assessment");
  const source = readFileSync("src/app/applications/ApplicationsBoard.tsx","utf8");
  assert.equal(source.match(/deadlineRow\(row, /g)?.length,2);
  assert.match(source,/!message && .*askDeadline/);
});
