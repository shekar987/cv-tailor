
import test from "node:test";
import assert from "node:assert/strict";
import { withServerOnly } from "./support/serverOnly.mjs";
import { parseBoard, boardUrl } from "../src/lib/agent/feed.ts";

import { matches } from "../src/lib/agent/feedMatch.ts";
const software = "Alex Green\nBackend Engineer\nSkills: Python, SQL, React, AWS";
const nurse = "Alex Green\nRegistered Nurse\nSkills: triage, wound care, medication administration";
const text = "Work alongside developers building and testing software with Python, SQL, React and AWS.";
const title = "Graduate Software Engineer";
const id = "8451";
const greenhouse = {jobs:[{id, title, location:{name:"Bristol"}, content:"&lt;p&gt;" + text + "&lt;/p&gt;"}]};
const lever = [{id,text:title,categories:{location:"Remote - UK"},descriptionPlain:text,createdAt:1780272000000}];
const ashby = {jobs:[{id,title,location:"London",descriptionPlain:text,isListed:true,publishedAt:"2026-11-30T09:00:00Z"}]};
test("fixed public endpoints and offline posting fixtures", () => {
  for (const source of ["greenhouse","lever","ashby"] as const) {
    const board = {source,slug:"demo",company:"Demo"};
    assert.equal(new URL(boardUrl(board)).protocol,"https:");
    const [job] = parseBoard(board,{greenhouse,lever,ashby}[source]);
    assert.equal(job.title,title);
    assert.ok(job.description.includes(text));
    assert.equal(job.company,"Demo");
    assert.equal(job.board,source);
    if (source === "greenhouse") assert.equal(job.posted_at,null);
    else assert.ok(job.posted_at);
  }
});
test("unlisted Ashby jobs and invalid payloads never enter the feed", () => {
  const board = {source:"ashby" as const,slug:"demo",company:"Demo"};
  assert.deepEqual(parseBoard(board,{jobs:[{...ashby.jobs[0],isListed:false}]}),[]);
  assert.throws(() => parseBoard(board,{error:"unavailable"}));
});

test("distinct employer boards use documented HTTPS hosts", async () => {
  const { employers } = await import("../src/lib/agent/employers.ts");
  assert.equal(employers.length,306);
  assert.equal(new Set(employers.map(boardUrl)).size,employers.length);
  assert.equal(new Set(employers.map(b => b.company)).size,employers.length);
  // Five at a time, ten seconds each at worst and a second between: one part must end within Vercel's 300.
  assert.ok(Math.ceil(Math.ceil(employers.length/4)/5)*11 < 300);
  // The 25 extra boards share the same four runs once they are switched on.
  assert.ok(Math.ceil(Math.ceil((employers.length+25)/4)/5)*11 < 300);
  assert.equal(new Set(employers.map(b => b.source)).size,3);
});

test("UK only, including explicit remote UK, with one row per canonical URL", async () => {
  const { ukOnly } = await import("../src/lib/agent/feedMatch.ts");
  const [job] = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  const places = ["London, Ontario","London, ON, Canada","Cambridge, MA","Remote","Remote EMEA","Birmingham, AL","Leeds","United Kingdom (Remote)","UK","Dublin"];
  const jobs = places.map((location,i) => ({...job,location,url:job.url+i}));
  assert.equal(ukOnly([job,job,...jobs]).length,4);
});
test("same job, different saved eligibility, with hard flags and duplicates excluded", async () => {
  const [job] = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  const role = {...job,posted_at:null,description:text+" We cannot provide visa sponsorship."};
  assert.equal(matches(role,{rightToWork:{status:"needs_sponsorship"}},[],software),false);
  assert.equal(matches(role,{rightToWork:{status:"full"}},[],software),true);
  assert.equal(matches({...role,title:"Senior Software Engineer"},{earlyCareerOnly:true},[],software),false);
  assert.equal(matches({...role,description:text+" Current SC clearance is required."},{clearance:{held:"none"}},[],software),false);
  assert.equal(matches({...role,description:text+" A contract role."},{employmentTypes:["permanent"]},[],software),false);
  assert.equal(matches(role,{},[{company:"Demo",date_applied:new Date().toISOString()}],software),false);
});

test("missing storage hides the feed without affecting the queue", async () => {
  const { availableFeed } = await import("../src/lib/agent/feedStore.ts");
  const unavailable = () => { throw {code:"42P01"}; };
  assert.deepEqual(await availableFeed({from:unavailable} as never,"demo",3),[]);
});

test("an outdated batch never substitutes a different job or accepts an injected URL", async () => {
  const { selectBatch } = await import("../src/lib/agent/feedStore.ts");
  const jobs = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  assert.deepEqual(selectBatch(jobs,[jobs[0].url]),jobs);
  assert.equal(selectBatch(jobs,["https://other.invalid"]),null);
  assert.equal(selectBatch(jobs,[jobs[0].url,jobs[0].url]),null);
  assert.equal(selectBatch([], [jobs[0].url]),null);
});

test("daily feed only offers jobs that fit today's free CV and extension allowances", async () => {
  const { feedSlots } = await import("../src/lib/agent/feedStore.ts");
  assert.equal(feedSlots(4,9,5),1);
  assert.equal(feedSlots(3,2,1),1);
  assert.equal(feedSlots(3,2,0),0);
  assert.equal(feedSlots(0,0,5),0);
});

const advert = (title: string, description = text) => ({
  ...parseBoard({source:"lever",slug:"demo",company:"Demo"},lever)[0], title, description, posted_at:null,
});
for (const title of ["Software Engineer","Junior Backend Engineer","Full Stack Developer","AI Engineer","Graduate Software Engineer"]) {
  test("software accepts " + title, () => assert.ok(matches(advert(title),{},[],software)));
}
for (const title of ["HR Manager","Account Executive","Sales Engineer","Mechanical Engineer","Product Designer",
  "Data Centre Technician","Recruiter","Finance Analyst","Software Sales Engineer"]) {
  test("software rejects " + title + " despite shared skills", () => {
    assert.equal(matches(advert(title,"Work with a Software Engineer. "+text),{},[],software),false);
  });
}
for (const title of ["Software Engineer","Staff Nurse"]) {
  test("nursing CV versus " + title, () => {
    const job = advert(title,"Experience in wound care, triage and medication administration.");
    assert.equal(matches(job,{},[],nurse), title === "Staff Nurse");
  });
}
test("three distinct skills must be evidenced outside the headline, summary, education and learning lines", () => {
  const job = advert("Software Engineer");
  for (const cv of ["","Backend Engineer | AWS\nSkills: Python, SQL",
    "Backend Engineer\nSummary\nUsed AWS and React.\nSkills: Python, SQL\nEducation\nAWS, React",
    "Backend Engineer\nSkills: Python, SQL\nCurrently learning: AWS, React",
    "Backend Engineer\nSkills: Python, SQL\nLearning\nAWS, React",
    "Backend Engineer\nSkills: React.js, React, Python"]) {
    assert.equal(matches(job,{},[],cv,["Software Engineer"]),false,cv);
  }
  assert.equal(matches(advert(job.title,"Python, Python, SQL and MySQL"),{},[],software),false);
});
test("job history, projects and saved roles count without treating a bullet as a job title", () => {
  const cv = "Experience\nBackend Engineer | Demo | 2022 - 2025\n- Used Python and SQL.\nProjects\n- Built tools with React.";
  assert.ok(matches(advert("AI Engineer"),{},[],cv));
  const skills = "Skills: AWS, Python, SQL\nProjects\n- Worked with a Software Engineer.";
  assert.equal(matches(advert("Software Engineer"),{},[],skills),false);
  assert.ok(matches(advert("Software Engineer"),{},[],skills,["Backend Engineer"]));
});

test("rank all pages by overlap then newest, using only this account's saved roles and CV", async () => {
  const { availableFeed, readFeed } = await import("../src/lib/agent/feedStore.ts");
  const postings = Array.from({length:52}, (_,i) => ({
    ...advert("Software Engineer", i < 50 ? "Python SQL React" : text),
    external_id:String(i),
    url:"https://jobs.lever.co/demo/"+i,
    posted_at:new Date(Date.now()-i*3600000).toISOString(),
  }));
  const db = (id: string) => ({
    from(table: string) {
      let first = 0, last = 49, owner = "", urls: string[] | undefined;
      return {
        select() {return this;}, gte(){return this;}, order(){return this;}, in(key:string,values:string[]){if(key==="url") urls=values;return this;},
        range(a:number,b:number){first=a;last=b;return this;},
        eq(column:string,value:string){if(column==="user_id") owner=value;return this;},
        maybeSingle(){return this;},
        throwOnError() {
          if (table === "public_job_feed") return {data:(urls ? postings.filter(row=>urls?.includes(row.url)) : postings.slice(first,last+1)).reverse()};
          assert.equal(owner,id);
          if (table === "master_cvs") return {data:{text:id==="empty" ? "" : "Skills: Python, SQL, React, AWS"}};
          if (table === "cv_profiles") return {data:{data:{tagline:id==="headline" ? "Backend Engineer" : ""}}};
          if (table === "user_settings") return {data:{variants:{variants:[{id:"demo",name:"Target",roleTypes:id==="other"||id==="headline"?[]:["backend"]}]}}};
          return {data:[]};
        },
      };
    },
  });
  for (const user of ["variant","headline","other","empty"]) {
    const jobs = await availableFeed(db(user) as never,user,2);
    const result = await readFeed(db(user) as never,user,2);
    if (user === "other") {
      assert.match(result.message ?? "", /No new UK jobs/);
      assert.deepEqual(result.skipped, [], "No role in this CV passes the field check");
    } else if (user === "empty") assert.match(result.message ?? "", /need your CV/);
    else assert.ok(result.apply.every(item=>item.verdict === "Apply" && item.reason));
    assert.deepEqual(jobs.map(j=>j.url),["variant","headline"].includes(user)?postings.slice(50).map(j=>j.url):[]);
  }
});

test("inline learning labels, repeated tool names and unsupported summaries cannot supply a third skill", () => {
  for (const evidence of [
    "Skills: Python, SQL | Currently learning: AWS",
    "Skills: Python, SQL | Learning: React",
    "Skills: Python and SQL",
    "Work Experience\n- Built services in Python, SQL, and Python.",
    "Skills: Python, AWS, Amazon Web Services",
    "Skills: Python, SQL\nLearning: React",
  ]) assert.equal(matches(advert("Software Engineer"),{},[],"Backend Engineer\n"+evidence),false,evidence);
});
test("nursing experience remains eligible for staff nurse with a year of experience", () => {
  const job = advert("Staff Nurse","Staff Nurse\nTriage, wound care, medication administration.");
  assert.ok(matches(job,{yearsExperience:1},[],nurse));
});

for (const title of ["Software Engineer Recruiter","Software Developer Sales Manager","Software Engineering Manager",
  "Software Engineer Talent Partner","Web Developer Marketing Lead"]) {
  test("software rejects " + title + " that only starts like a software job", () =>
    assert.equal(matches(advert(title),{},[],software),false));
}
for (const title of ["Product Engineer","Forward Deployed Engineer","Founding Engineer","Software Development Engineer",
  "LLM Engineer","Generative AI Engineer","Applied AI Engineer","API Engineer"]) {
  test("software accepts " + title, () => assert.ok(matches(advert(title),{},[],software)));
}

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readBoard, type Board } from "../src/lib/agent/feed.ts";

test("the public feed keys adverts by provider identity and keeps first sight on a URL change", () => {
  const sql = readFileSync("supabase/migrations/20261217120000_public_job_feed.sql","utf8");
  assert.match(sql,/primary key \(board, slug, external_id\)/i);
  assert.match(sql,/first_seen_at timestamptz not null default now\(\)/);
  assert.match(sql,/url .*\^https:\/\//);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/grant select on public.public_job_feed to authenticated/);
  assert.equal(advert(title).external_id,id);
});

test("the 180-day cutoff prefers publication and never uses refresh time", () => {
  const now = Date.parse("2026-12-20T00:00Z");
  const boundary = new Date(now - 180*86400000).toISOString();
  const older = new Date(Date.parse(boundary)-1).toISOString();
  const check = (first_seen_at:string, posted_at:string|null) =>
    matches({...advert(title),first_seen_at,posted_at},{},[],software,[],now);
  assert.ok(check(boundary,null));
  assert.ok(!check(older,null));
  assert.ok(!check(boundary,older));
  assert.ok(check(older,boundary));
});

const demo: Board = {source:"greenhouse",slug:"demo",company:"Demo"};
test("malformed, partial and paginated reads never count as a complete employer", async () => {
  for (const payload of [{jobs:[{}]}, {jobs:[greenhouse.jobs[0],null]}, {jobs:[],meta:{total:2}}, {jobs:[],next:"page2"}, {jobs:[],error:"busy"}, {jobs:[],success:false}, {jobs:[],has_more:true}, {jobs:[],meta:{next_page:2}}])
    await assert.rejects(readBoard(demo, async()=>Response.json(payload)));
  await assert.rejects(readBoard(demo,async()=>Response.json(greenhouse,{status:206})));
  await assert.rejects(readBoard(demo,async()=>Response.json(greenhouse,{headers:{Link:'<page>; rel="next"'}})));
});

test("refresh isolates failed reads and writes, prunes only complete employers, and preserves first sight", async () => {
  const {refreshFeed} = await import("../src/lib/agent/feedStore.ts");
  assert.ok(refreshFeed.length >= 2, "the test must be able to supply the board list");
  const boards = ["down","partial","broken","empty","demo"].map(slug=>({...demo,slug}));
  const deletes: string[] = [];
  const writes: Record<string,unknown>[] = [];
  const db = {from(table:string) {
    assert.equal(table,"public_job_feed");
    const filters:Record<string,string> = {};
    let rows:Record<string,unknown>[] | undefined;
    return {
      upsert(data:Record<string,unknown>[],opts:{onConflict:string}) {
        assert.equal(opts.onConflict,"board,slug,external_id");
        rows=data; return this;
      },
      delete(){return this;}, eq(k:string,v:string){filters[k]=v;return this;},
      lt(k:string,v:string){filters[k]=v;return this;}, abortSignal(){return this;},
      throwOnError(){
        if(rows){
          if(rows[0].slug==="broken"){
            if (rows.length < 50) throw Error("last batch failed");
            return;
          }
          writes.push(...rows);
        } else {
          assert.equal(filters.board,"greenhouse");
          assert.ok(Date.parse(filters.refreshed_at));
          deletes.push(filters.slug);
        }
      }
    };
  }};
  const get = async (url: RequestInfo | URL) => {
    if(String(url).includes("/down/")) return new Response(null,{status:429});
    if(String(url).includes("/broken/")) return Response.json({jobs:Array.from({length:51},(_,i)=>({...greenhouse.jobs[0],id:i+1}))});
    if(String(url).includes("/partial/")) return Response.json({jobs:[...greenhouse.jobs,{}]});
    return Response.json(String(url).includes("/empty/") ? {jobs:[]} : greenhouse);
  };
  const waits:number[]=[];
  const result = await refreshFeed(db as never,boards,get,async ms=>{waits.push(ms);});
  assert.deepEqual(result,{stored:1,failed:["down","partial","broken"]});
  assert.deepEqual(deletes,["empty","demo"]);
  assert.equal(writes[0].external_id,id);
  assert.ok(!("first_seen_at" in writes[0]));
  assert.equal(waits.length,0);
  assert.ok(waits.every(ms=>ms>=1000));
});

test("daily routes reject missing authorization and split all boards within Hobby limits",async()=>{
  const {GET,maxDuration} = await withServerOnly(() => import("../src/app/api/cron/job-feed/[part]/route.ts"));
  const {feedBoards} = await import("../src/lib/agent/feedStore.ts");
  const {employers} = await import("../src/lib/agent/employers.ts");
  const paths = JSON.parse(readFileSync("vercel.json","utf8")).crons;
  // One line for each part, each at an hour of its own.
  assert.deepEqual(paths.map((cron:{path:string}) => cron.path).sort(),["1","2","3","4"].map(part => "/api/cron/job-feed/"+part));
  assert.equal(new Set(paths.map((cron:{schedule:string}) => cron.schedule)).size,4);
  const sizes = ["1","2","3","4"].map(part => feedBoards(part).length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  const all: unknown[] = [];
  for(const {path,schedule} of paths){
    const part = path.split("/").pop();
    assert.match(schedule,/^0 \d+ \* \* \*$/);
    const res = await GET(new Request("https://example.org"+path),{params:Promise.resolve({part})});
    assert.equal(res.status,401);
    const group = feedBoards(part);
    assert.ok(group.length > 0 && group.length <= 130);
    const batches = Math.ceil(group.length / 5);
    const seconds = batches * 10 + batches - 1;
    assert.ok(seconds < 290 && seconds < maxDuration && maxDuration <= 300);
    all.push(...group);
  }
  // Every employer in exactly one part.
  assert.equal(all.length,employers.length);
  assert.deepEqual(new Set(all),new Set(employers));
  for (const part of ["invalid","","0","5","01","1.0","-1"]) assert.deepEqual(feedBoards(part),[]);
});

test("a board that moves to another part keeps its jobs, and no part touches another's", async () => {
  const {feedBoards,refreshFeed} = await import("../src/lib/agent/feedStore.ts");
  type Row = {board:string;slug:string;external_id:string;refreshed_at:string;first_seen_at?:string};
  const stored = new Map<string,Row>();
  const db = {from() {
    const tests: ((row:Row) => boolean)[] = [];
    let rows: Row[] | undefined;
    const query = {
      upsert(data:Row[]) { rows = data; return query; }, delete() { return query; }, abortSignal() { return query; },
      eq(name:keyof Row,value:string) { tests.push(row => row[name] === value); return query; },
      lt(name:keyof Row,value:string) { tests.push(row => row[name]! < value); return query; },
      throwOnError() {
        const id = (row:Row) => [row.board,row.slug,row.external_id].join("/");
        if (rows) for (const row of rows) stored.set(id(row),{first_seen_at:row.refreshed_at,...stored.get(id(row)),...row});
        else for (const [key,row] of stored) if (tests.every(passes => passes(row))) stored.delete(key);
      },
    };
    return query;
  }};
  const get = async (url:RequestInfo | URL) => Response.json(String(url).includes("lever.co") ? lever : String(url).includes("ashbyhq") ? ashby : greenhouse);
  const run = (part:string) => refreshFeed(db as never,feedBoards(part),get,async () => {});
  // Last night: every board, wherever it was, with one job that has since closed.
  const every = ["1","2","3","4"].flatMap(part => feedBoards(part));
  const before = "2026-12-27T03:00:00.000Z";
  for (const {source:board,slug} of every) for (const external_id of [id,"closed"])
    stored.set([board,slug,external_id].join("/"),{board,slug,external_id,refreshed_at:before,first_seen_at:before});
  const own = new Set(feedBoards("3").map(board => board.source+"/"+board.slug));
  assert.deepEqual((await run("3")).failed,[]);
  for (const {source,slug} of every) {
    const left = [...stored.values()].filter(row => row.board === source && row.slug === slug);
    if (own.has(source+"/"+slug)) {
      assert.deepEqual(left.map(row => row.external_id),[id]);
      assert.equal(left[0].first_seen_at,before,"the day it was first seen stays");
      assert.ok(left[0].refreshed_at > before);
    } else assert.deepEqual(left.map(row => row.refreshed_at),[before,before]);
  }
  for (const part of ["1","2","4"]) await run(part);
  assert.equal(stored.size,every.length);
});

test("the four runs are close enough that a move between them never hides a board's jobs", async () => {
  const hours = JSON.parse(readFileSync("vercel.json","utf8")).crons.map(({schedule}:{schedule:string}) => Number(schedule.split(" ")[1]));
  // A job shows for 36 hours after its last refresh. Vercel's free plan starts a run at any minute of its hour.
  assert.ok(24 + Math.max(...hours) - Math.min(...hours) + 1 < 36);
});

test("an employer added at the end of the list moves no other board", async () => {
  const {feedBoards} = await import("../src/lib/agent/feedStore.ts");
  const {employers} = await import("../src/lib/agent/employers.ts");
  const more = [...employers,...Array.from({length:520-employers.length},(_,i) => ({...demo,slug:"new"+i}))];
  for (const part of ["1","2","3","4"]) {
    assert.deepEqual(feedBoards(part,more).slice(0,feedBoards(part,employers).length),feedBoards(part,employers));
    assert.equal(feedBoards(part,more).length,130);
  }
});

test("the feed explains both decisions and never lets skipped adverts into the batch",async()=>{
  const {feedVerdict} = await import("../src/lib/agent/feedMatch.ts");
  const {selectBatch} = await import("../src/lib/agent/feedStore.ts");
  const decide = feedVerdict(software,[],{},[],Date.now());
  const job = advert(title);
  const yes = decide(job);
  const no = decide({...job,title:"HR Manager"});
  assert.equal(yes.verdict,"Apply");
  const duplicate = feedVerdict(software,[],{},[{company:job.company,date_applied:new Date().toISOString()}],Date.now())(job);
  assert.equal(duplicate.verdict,"Skip");
  assert.match(duplicate.reason,/90 days/);
  assert.equal(no.verdict,"Skip");
  for(const item of [yes,no]) {assert.ok(item.reason);assert.doesNotMatch(item.reason,/[%\n]/);}
  assert.equal(selectBatch([{...job,...no}],[job.url]),null);
});

test("missing or empty storage keeps the old screen, no matches offer a single paste button",async()=>{
  const {readFeed} = await import("../src/lib/agent/feedStore.ts");
  const {default: JobFeed} = await import("../src/app/agent/JobFeed.tsx");
  const render = (data:React.ComponentProps<typeof JobFeed>["data"]) =>
    renderToStaticMarkup(createElement(JobFeed,{data}));
  for (const from of [()=>{throw {code:"PGRST205"};},()=>({
    select(){return this;},gte(){return this;},order(){return this;},range(){return this;},throwOnError(){return {data:[]};}
  })]) assert.equal(render(await readFeed({from} as never,"demo",3)),"");
  const job = {...advert(title),verdict:"Skip" as const,reason:"Requires clearance."};
  const empty = render({apply:[],skipped:[job],message:"No roles match your CV today."});
  assert.match(empty,/No roles match your CV today\./);
  assert.match(empty,/Paste a job link/);
  assert.equal(empty.match(/<button/g)?.length,1);
  const html = render({apply:[{...job,verdict:"Apply",reason:"Three skills match."}],skipped:[job]});
  assert.match(html,/1 job you can win/);
  assert.match(html,/href="\/jobs">Choose jobs/);
  assert.doesNotMatch(html,/Three skills match|Requires clearance|<button/);
  assert.match(render({apply:[job,job,job],total:40,skipped:[]}),/40 jobs you can win/);
  assert.match(empty,/Skip.*Requires clearance/);
  assert.doesNotMatch(html,/%/);
});

test("still-listed adverts use six months for eligibility and label only known posting ages over 30 days", async () => {
  const {feedVerdict} = await import("../src/lib/agent/feedMatch.ts");
  const {default: JobFeed} = await import("../src/app/agent/JobFeed.tsx");
  const now = Date.now();
  const decide = feedVerdict(software, [], {}, [], now);
  for (const days of [29,30,31,179,181,null]) {
    const job = {...advert(title), posted_at: days === null ? null : new Date(now - days*86400000).toISOString()};
    const result = decide(job);
    if (days === 181) {
      assert.equal(result.reason, "This advert is over 6 months old.");
      continue;
    }
    assert.equal(result.verdict, "Apply");
    const html = renderToStaticMarkup(createElement(JobFeed, {data:{apply:[],skipped:[{...job,...result}],closest:true,message:"No matches"}}));
    if (days && days > 30) assert.ok(html.includes(`Posted ${days} days ago. Still listed by the employer.`));
    else assert.doesNotMatch(html,/Still listed/);
  }
});

test("light pages and 50-job reads preserve full verdicts, skip reasons and ranking across mixed pages", async () => {
  const {readFeed} = await import("../src/lib/agent/feedStore.ts");
  const {feedVerdict} = await import("../src/lib/agent/feedMatch.ts");
  const now = Date.now();
  const date = new Date(now).toISOString();
  const past = [{company:"Maple Studio",date_applied:date}];
  const row = (i:number) => ({...advert(title),external_id:String(i),url:"https://jobs.example/"+i,
    posted_at:new Date(now-i*60000).toISOString()});
  const rows = [
    {...row(0), company:"Maple Studio",description:"Python"},
    {...row(1), company:"Maple Studio"},
    {...row(2), location:"Paris"},
    {...row(3), company:"Maple Studio"},
    ...Array.from({length:445},(_,i)=>({...row(4+i),title:"HR Manager"})),
    ...Array.from({length:53},(_,i)=>({...row(449+i),description:i%2 ? text : "Python SQL React"})),
    {...row(502),posted_at:new Date(now-181*86400000).toISOString()},
  ];
  const pages:number[] = [], reads:string[][] = [];
  const db = {from(table:string){
    let start=0,end=0,columns="",urls:string[]=[];
    return {
      select(s:string){columns=s;return this;},gte(){return this;},order(){return this;},eq(){return this;},
      maybeSingle(){return this;},range(a:number,b:number){start=a;end=b;return this;},
      in(key:string,values:string[]){if(key==="url") urls=values;return this;},
      throwOnError(){
        if(table==="master_cvs") return {data:{text:software}};
        if(table==="applications") return {data:[{company_name:past[0].company,date_applied:date}]};
        if(table!=="public_job_feed") return {data:[]};
        if(columns.includes("description")){
          assert.ok(urls.length && urls.length<=50);
          reads.push(urls);
          return {data:rows.filter(r=>urls.includes(r.url)).reverse()};
        }
        assert.equal(end-start,499);
        pages.push(start);
        return {data:rows.slice(start,end+1).map(({description,...light})=>light)};
      },
    };
  }};
  const decide = feedVerdict(software,[],{},past,now);
  const full = rows.map(r=>({...r,...decide(r)}));
  const ranked = full.filter(j=>j.verdict==="Apply").sort((a,b)=>b.score-a.score ||
    Date.parse(b.posted_at)-Date.parse(a.posted_at) || a.url.localeCompare(b.url));
  const result = await readFeed(db as never,"demo",10);
  const visible = ({url,verdict,reason,score}:typeof full[number] | typeof result.apply[number]) => ({url,verdict,reason,score});
  assert.deepEqual(result.apply.map(visible),ranked.slice(0,10).map(visible));
  assert.deepEqual(result.skipped.map(visible),full.filter(j=>j.verdict==="Skip").slice(0,3).map(visible));
  assert.notEqual(result.skipped[0].reason,result.skipped[1].reason);
  assert.deepEqual(result.skipped.map(job=>job.reason), [
    "We couldn’t match both the role and three skills in your CV.",
    "You applied to this employer in the last 90 days.",
    "The location is outside the UK.",
  ]);
  assert.deepEqual(result.apply.map(job=>job.external_id),Array.from({length:10},(_,i)=>String(450+2*i)));
  assert.deepEqual(pages,[0,500]);
  assert.deepEqual(reads.flat().sort(),rows.filter((_,i)=>i<2 || (i>=449 && i<502)).map(r=>r.url).sort());
});

async function closestFixture(withMatch = false, hardOnly = false) {
  const {readFeed} = await import("../src/lib/agent/feedStore.ts");
  const row = (company:string, role=title, description=text, location="London") => ({
    ...advert(role,description), company, location, external_id:company, url:"https://jobs.example/"+company,
  });
  const postings = [
    row("Overseas", title, text, "Paris"),
    row("WrongField","HR Manager"),
    row("Clearance",title,"Python. Current SC clearance is required."),
    row("Visa","Senior Software Engineer",text+" We cannot provide visa sponsorship."),
    row("Oak",title,"Python SQL"),
    row("Elm","Senior Software Engineer"),
    row("Ash",title,text+" This is a fixed-term contract for 12 months."),
  ];
  if (hardOnly) postings.splice(4);
  if (withMatch) postings.push(row("Pine"));
  const data: Record<string,unknown> = {
    public_job_feed:postings, master_cvs:{text:software}, cv_profiles:{},
    user_settings:{eligibility:{earlyCareerOnly:true,rightToWork:{status:"needs_sponsorship"},clearance:{held:"none"}}},
  };
  const db = {from(table:string) {return {
    select(){return this;},gte(){return this;},order(){return this;},range(){return this;},
    eq(){return this;},in(){return this;},maybeSingle(){return this;},
    throwOnError(){return {data:data[table]??[]};},
  };}};
  const result = await readFeed(db as never,"demo",3);
  const {default: JobFeed} = await import("../src/app/agent/JobFeed.tsx");
  const html = renderToStaticMarkup(createElement(JobFeed,{data:result}));
  return {result,html};
}

test("closest jobs favour later checks and exclude overseas and hard failures even after an earlier skip",async()=>{
  const {result,html} = await closestFixture();
  assert.deepEqual(result.skipped.map(j=>j.company),["Ash","Elm","Oak"]);
  assert.ok(result.skipped.length && result.skipped.every(item=>item.verdict === "Skip" && item.reason));
  assert.match(html,/Nothing you can win today\. The 3 closest:/);
  assert.equal(html.match(/>Open<\/a>/g)?.length,3);
  for(const job of result.skipped) assert.ok(html.includes(job.reason));
  assert.doesNotMatch(html,/Clearance|Visa|Overseas|%|add this skill/i);
});

test("a match links to Jobs without closest suggestions", async()=>{
  const {result,html} = await closestFixture(true);
  assert.deepEqual(result.apply.map(j=>j.company),["Pine"]);
  assert.match(html,/1 job you can win.*Choose jobs/);
  assert.doesNotMatch(html,/closest|Nothing you can win/);
});

test("no unsafe suggestion fills a gap when every job fails a hard or location check",async()=>{
  const {result,html} = await closestFixture(false,true);
  assert.deepEqual(result.skipped,[]);
  assert.doesNotMatch(html,/closest|Open|Clearance|Visa/i);
  assert.match(html,/Paste a job link/);
});

test("refresh runs groups of five with a second between groups and isolates a failed board", async () => {
  const {refreshFeed} = await import("../src/lib/agent/feedStore.ts");
  const boards = Array.from({length:12}, (_, i) => ({...demo, slug:"oak" + i}));
  const pruned: string[] = [];
  let active = 0, peak = 0, started = 0;
  const waits: number[] = [];
  const db = {from() {
    let slug = "";
    return {
      delete(){return this;}, lt(){return this;}, abortSignal(){return this;},
      eq(key:string,value:string){if(key==="slug") slug=value; return this;},
      throwOnError(){pruned.push(slug);}
    };
  }};
  const result = await refreshFeed(db as never, boards, async (url, init) => {
    assert.ok(init?.signal);
    started++;
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    if (String(url).includes("/oak2/")) throw Error("offline");
    return Response.json({jobs:[]});
  }, async ms => {
    assert.equal(active,0);
    assert.equal(ms,1000);
    waits.push(started);
  });
  assert.equal(peak,5);
  assert.deepEqual(waits,[5,10]);
  assert.deepEqual(result.failed,["oak2"]);
  assert.deepEqual(pruned, boards.map(b=>b.slug).filter(slug=>slug!=="oak2"));
});

test("example reads one description for the CV field, falls back to a junior UK job and never writes", async () => {
  const {readExample} = await import("../src/lib/agent/feedStore.ts");
  const jobs = ["Graduate Nurse","Senior Software Engineer","Junior Backend Engineer"].map((role,i)=>({
    ...advert(role),external_id:String(i),url:"https://jobs.example/"+i,company:"Oak",
  }));
  jobs.unshift({...jobs[2],location:"Paris",external_id:"away"});
  const reads:string[]=[];
  let cv=software;
  const db = {from(table:string){
    let fields="",id="";
    return {
      select(s:string){fields=s;return this;},gte(){return this;},order(){return this;},range(){return this;},
      eq(key:string,value:string){if(key==="external_id")id=value;if(key==="user_id")assert.equal(value,"demo");return this;},
      maybeSingle(){return this;},
      throwOnError(){
        if(table==="master_cvs")return {data:{text:cv}};
        if(table==="user_settings" || table==="cv_profiles")return {data:null};
        assert.equal(table,"public_job_feed");
        if(fields.includes("description")){
          assert.equal(fields,"description");
          reads.push(id);
          return {data:{description:text}};
        }
        return {data:jobs.map(({description,...light})=>light)};
      },
    };
  }};
  assert.deepEqual(await readExample(db as never,"demo"),{title:"Junior Backend Engineer",company:"Oak",description:text});
  assert.deepEqual(reads,["2"]);
  cv="School Teacher";
  assert.equal((await readExample(db as never,"demo"))?.title,"Graduate Nurse");
  assert.deepEqual(reads,["2","0"]);
  cv=software;
  jobs.splice(0,jobs.length,...["Senior Backend Engineer","Staff Software Engineer"].map((role,i)=>({
    ...advert(role),external_id:"s"+i,url:"https://jobs.example/s"+i,company:"Oak"})));
  assert.equal(await readExample(db as never,"demo"),null,"never a job above the user's level");
  jobs.push({...jobs[0],title:"Backend Engineer",external_id:"plain",url:"https://jobs.example/plain"});
  assert.equal((await readExample(db as never,"demo"))?.title,"Backend Engineer");
  jobs.length=0;
  assert.equal(await readExample(db as never,"demo"),null);
  assert.equal(await readExample({from(){throw Error("offline")}} as never,"demo"),null);
});

test("a missing language or framework in the title prevents Apply and explains why",async()=>{
  const {feedVerdict}=await import("../src/lib/agent/feedMatch.ts");
  const rate=feedVerdict(software,[],{},[],Date.now());
  for(const name of ["Go","Ruby","C++","Rust","Django"]) {
    const result=rate(advert("Software Engineer - "+name));
    assert.equal(result.verdict,"Skip");
    assert.ok(result.reason.includes(name), result.reason);
  }
  assert.equal(rate(advert("Software Engineer - React")).verdict,"Apply");
});

function jobsFixture(cv=software){
  const rows=Array.from({length:65},(_,i)=>({...advert(i<40?title:"Software Engineer - Rust"),
    company:"River "+i, external_id:String(i), url:"https://jobs.lever.co/demo/"+i,
    location:i===1?"Leeds":"Bristol", refreshed_at:new Date().toISOString()}));
  const queries:string[]=[];
  const settings={eligibility:{rightToWork:{status:"needs_sponsorship"},clearance:{held:"none"}},preferences:{agentDailySubmitCap:10}};
  const queue=[{user_id:"other",job_url_norm:rows[0].url}];
  const db={from(table:string){
    let values:Record<string,unknown>[]=table==="public_job_feed"?rows:table==="apply_jobs"?queue:[];
    let single=false;
    return {
      select(fields:string){if(table==="public_job_feed")queries.push(fields);return this;},
      eq(key:string,v:string){values=values.filter(row=>row[key]===v);return this;},
      gte(key:string,v:string){values=values.filter(row=>(row[key] as string)>=v);return this;},
      in(key:string,v:string[]){values=values.filter(row=>v.includes(row[key] as string));return this;},
      or(){return this;},order(){return this;},range(a:number,b:number){values=values.slice(a,b+1);return this;},
      maybeSingle(){single=true;return this;},
      get data(){return values;},
      insert(records:Record<string,unknown>[]){values=records;return this;},
      throwOnError(){return {count:values.length,data:single?(table==="user_settings"?settings:table==="master_cvs"?{text:cv}:{}):values};}
    };
  }};
  return {db:db as never,rows,queries,queue,settings};
}

test("For you returns every match and 20 stretches, All uses light columns, server filters and pages",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {db,queries}=jobsFixture();
  const read=(q:string)=>readJobs(db,"me",new URLSearchParams(q),company=>company==="River 1"?"On the UK sponsor register (checked today)":null);
  const all=await read("tab=all");
  assert.equal(all.total,65);
  assert.equal(all.rows.length,30);
  assert.equal((await read("tab=all&offset=60")).rows.length,5);
  assert.equal((await read("tab=all&q=river&place=leeds&level=junior&sponsor=1")).total,1);
  assert.equal((await read("tab=all&q=rust")).total,25);
  assert.equal((await read("tab=all&level=intern")).total,0);
  assert.ok(queries.every(q=>!q.includes("description")&&!q.includes("*")));
  const mine=await read("");
  assert.equal(mine.total,40);
  assert.equal(mine.rows.length,60);
  assert.ok(mine.rows.slice(40).every(r=>r.stamp==="Stretch"&&r.reason.includes("Rust")));
  assert.ok(!JSON.stringify(mine).includes("description"));
  assert.equal((await read("place=Leeds")).total,1);
});

test("a search for two letters, as in See all UK HR jobs, finds words that start with them",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {db,rows}=jobsFixture();
  const adverts=[["HR Advisor","Oak"],["Senior HR Officer","Elm"],["Office Lead (HR)","Ash"],["Threat Analyst","Fir"],["Cook","Anthropic"],["Cook","Three"],["Retail Assistant","Schroders"],["AI Engineer","Bay"],["C# Developer","Yew"]];
  rows.splice(adverts.length);
  rows.forEach((row,i)=>{[row.title,row.company]=adverts[i];});
  const find=async(q:string)=>(await readJobs(db,"me",new URLSearchParams({tab:"all",q}),()=>null)).rows.map(row=>row.title+", "+row.company);
  assert.deepEqual(await find("HR"),["HR Advisor, Oak","Senior HR Officer, Elm","Office Lead (HR), Ash"]);
  assert.deepEqual(await find("ai"),["AI Engineer, Bay"]);
  assert.deepEqual(await find("c#"),["C# Developer, Yew"]);
  // A word that is still being typed, and a longer part of a word, work as they did.
  assert.deepEqual(await find("th"),["Threat Analyst, Fir","Cook, Three"]);
  assert.deepEqual(await find("throp"),["Cook, Anthropic"]);
});

test("board validation honours daily and batch limits, fresh membership, hard gates and queue ownership",async()=>{
  const {validateBoard}=await import("../src/lib/agent/jobsBoard.ts");
  const {db,rows,queue}=jobsFixture();
  const check=(urls:string[],left=10)=>validateBoard(db,"me",urls,left);
  const urls=rows.map(row=>row.url);
  for(const list of [[],urls.slice(0,11),[urls[0],urls[0]]]) assert.ok((await check(list)).error);
  assert.ok((await check(urls.slice(0,3),2)).error);
  assert.equal((await check(urls.slice(0,10))).jobs?.length,10);
  assert.equal((await check([urls[41]])).jobs?.length,1);
  rows[1].refreshed_at=new Date(Date.now()-37*3600000).toISOString();
  rows[2].description+=" We cannot provide visa sponsorship.";
  rows[3].description+=" Current SC clearance is required.";
  queue.push({user_id:"me",job_url_norm:urls[4]});
  const bad=[...urls.slice(1,5),"https://jobs.lever.co/demo/unknown"];
  const result=await check(bad);
  assert.deepEqual(result.rejected?.map(x=>x.url),bad);
  assert.ok(result.error);
  assert.equal(queue[0].user_id,"other");
});

test("Jobs offers five labelled choices without selecting them, keeps stretches optional and pages All without stamps",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {JobResults,TodayMatches}=await import("../src/app/jobs/JobResults.tsx");
  const page=await readJobs(jobsFixture().db,"me",new URLSearchParams(),()=>null);
  const html=renderToStaticMarkup(createElement(JobResults,{page,remaining:10,all:false}));
  assert.doesNotMatch(html,/checked=""/);
  assert.match(html,/Select the top 5.*Select jobs/);
  assert.match(html,/Worth a stretch/);
  assert.match(html,/aria-label="Select Graduate Software Engineer at River 0"/);
  const today=renderToStaticMarkup(createElement(TodayMatches,{page}));
  assert.match(today,/40 jobs you can win today/);
  assert.match(today,/href="\/jobs">See and apply/);
  assert.equal(today.match(/jobs.lever.co/g)?.length,3);
  const all=await readJobs(jobsFixture().db,"me",new URLSearchParams("tab=all"),()=>null);
  const list=renderToStaticMarkup(createElement(JobResults,{page:all,remaining:2,all:true}));
  assert.match(list,/Show more/);
  assert.doesNotMatch(list,/td-stamp|checked=""/);
});

test("board POST uses the signed-in user's cap, accepts the selected stretch and never sets submit mode", async t=>{
  const {db,rows,queue,settings}=jobsFixture();
  settings.preferences.agentDailySubmitCap=1;
  rows[0].description+=" This is a fixed-term contract for 12 months.";
  let called=0;
  const mockLib=(path:string,namedExports:Record<string,unknown>)=>t.mock.module(
    new URL("../src/lib/"+path+".ts",import.meta.url).href,{namedExports});
  mockLib("routeAuth",{
    signedIn:async()=>({supabase:db,userId:"me"}),readJsonBody:(r:Request)=>r.json(),
    unauthorized:()=>new Response(null,{status:401}),invalidBody:()=>new Response(null,{status:400}),
  });
  mockLib("apiRateLimit",{checkBurstLimit:async()=>({ok:true})});
  mockLib("agent/queueTailor",{
    confirmHeldJob(){},releaseExpiredCvWaits(){},remakeCv(){},
    tailorNewJobs:async (_db:unknown,user:string,jobs:{user_id:string;mode:string}[],feed:{url:string}[],accepted:boolean)=>{
      called++;
      assert.equal(user,"me");
      assert.equal(jobs[0].user_id,"me");
      assert.equal(jobs[0].mode,undefined);
      assert.equal(feed[0].url,rows[0].url);
      assert.equal(accepted,true);
    },
  });
  const {POST}=await import("../src/app/api/agent/jobs/route.ts");
  const {NextRequest}=await import("next/server");
  const send=(urls:string[])=>POST(new NextRequest("https://example.test/api/agent/jobs",{
    method:"POST",body:JSON.stringify({board:true,urls,userId:"other",mode:"submit"}),
  }));
  assert.equal((await send([rows[0].url,rows[1].url])).status,400);
  assert.equal((await send(["https://jobs.lever.co/demo/expired"])).status,409);
  assert.equal(called,0);
  const result=await send([rows[0].url]);
  assert.equal(result.status,200);
  assert.equal((await result.json()).queuedCount,1);
  assert.equal(called,1);
  assert.deepEqual(queue,[{user_id:"other",job_url_norm:rows[0].url}]);
});

test("Today receives only three ranked previews with the full count, even when sends are used up",async()=>{
  const {readJobs,slotsLeft}=await import("../src/lib/agent/jobsBoard.ts");
  const {db,queue,settings}=jobsFixture();
  settings.preferences.agentDailySubmitCap=1;
  queue.push({...{status:"queued",created_at:new Date().toISOString()},user_id:"me",job_url_norm:"https://jobs.lever.co/demo/other"});
  assert.equal(await slotsLeft(db,"me"),0);
  const today=await readJobs(db,"me",new URLSearchParams("today=1"),()=>null);
  assert.equal(today.total,40);
  assert.equal(today.rows.length,3);
});

test("pay holds a job back only when it is below what this user asked for", async () => {
  const {feedVerdict} = await import("../src/lib/agent/feedMatch.ts");
  const {payFloor} = await import("../src/lib/fitGate.ts");
  assert.deepEqual(["£35,000", "around 32k to 36k", "Open", "", undefined, "£250 a day", "£30-35k", "£35k, 10000 bonus"].map(payFloor), [35000, 32000, 0, 0, 0, 0, 30000, 35000]);
  const job = {...advert(title)};
  const paid = {...job, description: job.description + "\nSalary: £31,000 per annum"};
  const read = (settings: object, item = paid) => feedVerdict(software, [], settings, [], Date.now())(item);
  assert.equal(read({}).verdict, "Apply");
  assert.equal(read({salaryExpectation: "£30,000"}).verdict, "Apply");
  assert.deepEqual([read({salaryExpectation: "£35,000"}).verdict, read({salaryExpectation: "£35,000"}).reason], ["Skip", "The pay is below what you asked for."]);
  assert.equal(read({salaryExpectation: "£35,000"}, {...job, description: job.description + "\nFTSE 200 clients. Competitive salary, 25 days off."}).verdict, "Apply");
});

test("the jobs list shows a sponsor only when the register has it", async () => {
  const {readJobs} = await import("../src/lib/agent/jobsBoard.ts");
  const {db} = jobsFixture();
  const page = (note: string) => readJobs(db, "me", new URLSearchParams("tab=all"), () => note);
  assert.ok((await page("Not found on the UK sponsor register.")).rows.every(row => row.sponsor === null));
});

test("the top picks keep the first supported job per employer and respect the remaining allowance",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {JobResults}=await import("../src/app/jobs/JobResults.tsx");
  const page=await readJobs(jobsFixture().db,"me",new URLSearchParams(),()=>null);
  const rows=["Quantexa Ltd","QUANTEXA","Quantexa Limited","River"].map((company,i)=>({...page.rows[i],company,title:"Job "+i}));
  const render=(remaining:number)=>renderToStaticMarkup(createElement(JobResults,{page:{...page,rows},remaining,all:false}));
  const boxes=render(2).match(/<input[^>]*>/g)!;
  assert.deepEqual(boxes.map(x=>x.includes('checked=""')),[false,false,false,false]);
  const {topJobs}=await import("../src/app/jobs/JobResults.tsx");
  assert.deepEqual(topJobs(rows,2),[rows[0].url,rows[3].url]);
  assert.doesNotMatch(render(0),/checked=""/);
  assert.match(render(1),/Select the top 1/);
  assert.deepEqual(topJobs(rows,1),[rows[0].url]);
  assert.doesNotMatch(render(5).match(/<input[^>]*>/g)![1],/disabled/);
});

test("mobile titles need platform evidence without relaxing Swift or Kotlin titles",async()=>{
  const {feedEvidence}=await import("../src/lib/agent/feedEvidence.ts");
  const {feedVerdict}=await import("../src/lib/agent/feedMatch.ts");
  for(const [platform,tools] of Object.entries({iOS:["iOS","Swift","SwiftUI","Objective-C"],Android:["Android","Kotlin"]})){
    const role="Junior "+platform+" Engineer";
    assert.equal(feedVerdict(software,[],{},[],Date.now())(advert(role)).reason,
      "The title asks for "+platform+", which your CV does not show.");
    for(const tool of tools) for(const heading of ["Skills","Experience","Projects"])
      assert.equal(feedEvidence(software+"\n"+heading+"\n"+tool,[]).missing(role),undefined);
    assert.equal(feedEvidence(software+"\nEducation\n"+platform,[]).missing(role),platform);
  }
  const evidence=feedEvidence(software+", iOS, SwiftUI, Android",[]);
  assert.equal(evidence.missing("Swift Developer"),"Swift");
  assert.equal(evidence.missing("Kotlin Developer"),"Kotlin");
});

test("agent total excludes queued roles without enlarging the application allowance", async()=>{
  const {readFeed}=await import("../src/lib/agent/feedStore.ts");
  const {db,queue,rows}=jobsFixture();
  queue.push({user_id:"me",job_url_norm:rows[0].url});
  const result=await readFeed(db,"me",2,undefined,true);
  assert.equal(result.total,39);
  assert.equal(result.apply.length,2);
  assert.equal((await readFeed(db,"me",2)).apply.length,2);
});

test("Copy for review removes saved and patterned contacts throughout every section", async()=>{
  const {reviewPack}=await import("../src/lib/reviewPack.ts");
  const person={name:"Ava Stone",phone:"07700 900123",email:"ava@example.org",location:"West Park, Leeds",linkedin:"ava-profile",github:"avacode",website:"example.dev"};
  const contacts=[
    "Ava Stone","AVA  STONE","ava@example.org","other@sample.co.uk","West Park, Leeds","ava-profile","avacode",
    "https://www.linkedin.com/in/other","github.com/other/portfolio","https://folio.dev/me","www.work.co.uk","example.dev",
    "07700900123","7700 900123","+44 (0) 7700 900 123","(+44) 7700-900-123","(020) 7946 0958","0044 7700 900456",
    "12 Garden Road, Bristol, BS1 4AA","Flat 4, 18 High Street, Leeds LS1 1AA",
  ];
  for (const contact of contacts) {
    const raw="Ava Stone\nWriter\n"+contact+"\nFooter: "+contact;
    const pack=reviewPack(raw,raw,raw,person)!;
    assert.ok(pack.includes("the candidate"));
    for (const secret of [contact,"900123","900456","0958","Garden Road","High Street","BS1","LS1","Stone"])
      assert.ok(!pack.includes(secret),contact+" leaked "+secret);
  }
});

test("review keeps figures, dates and pay, skips an absent letter and refuses unreadable CVs", async()=>{
  const {reviewPack}=await import("../src/lib/reviewPack.ts");
  const text="01.01.2025 - 01.02.2026, 2021-2024, 12/09/2026, 2,413 tests, 40%, £45,000";
  assert.equal(reviewPack("Job","  ","Letter",null),null);
  const pack=reviewPack("Role",text,"",null)!;
  assert.ok(pack.endsWith("JOB\nRole\n\nCV\n"+text));
  assert.doesNotMatch(pack,/LETTER/);
});

test("review reads the current document edits at click time and uses no network",async t=>{
  const {copyReview}=await import("../src/lib/reviewPack.ts");
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected network");});
  let copied="";
  const write=async(text:string)=>{copied=text;};
  let cv="Old CV",letter="Old letter";
  const read=()=>({cv,letter});
  cv="Edited CV";letter="Edited letter";
  assert.equal(await copyReview("Job",read,null,write),"Copied without your name or contact details.");
  assert.ok(copied.endsWith("CV\nEdited CV\n\nLETTER\nEdited letter"));
  copied="";
  assert.equal(await copyReview("Job",()=>{throw Error()},null,write),"We could not prepare this. Copy the CV yourself.");
  assert.equal(copied,"");
  assert.equal(network.mock.callCount(),0);
});

test("review keeps CV lines that only look like contacts, the job's town, and hides a first-name sign-off",async()=>{
  const {reviewPack}=await import("../src/lib/reviewPack.ts");
  const lines=["Mentored 3 juniors and helped drive adoption of CI","Wrote 500 records per row and cut 2 steps on the way",
    "Built 4 services with ASP.NET, Socket.io and Node.js","2 years at Booking.com"];
  for (const location of ["London","London, UK"]) {
    const pack=reviewPack("Engineer in London, UK",lines.join("\n")+"\navastone.com","I am in London.\nThanks,\nAva",
      {name:"Ava Stone",location})!;
    for (const line of [...lines,"Engineer in London, UK","I am in London."]) assert.ok(pack.includes(line),line);
    assert.doesNotMatch(pack,/\bAva\b|avastone/);
  }
});

test("an application past the first 1,000 recent rows still hides its employer from the feed",async()=>{
  const {readFeed}=await import("../src/lib/agent/feedStore.ts");
  const {recentApplications}=await import("../src/lib/agent/recentApplications.ts");
  const today=new Date().toISOString().slice(0,10);
  const history=Array.from({length:2300},(_,i)=>({company_name:"Shop "+i,date_applied:today}));
  history[1700].company_name="Oak";
  const jobs=["Oak","Elm"].map((company,i)=>({...advert(title),company,external_id:String(i),
    url:"https://jobs.example/"+i,refreshed_at:new Date().toISOString()}));
  let offline=false;
  const db={from(table:string){
    let from=0,to=999;
    return {
      select(){return this;},eq(){return this;},gte(){return this;},in(){return this;},order(){return this;},maybeSingle(){return this;},
      range(a:number,b:number){from=a;to=Math.min(b,a+999);return this;},
      throwOnError(){
        if(table==="applications"){
          if(offline)throw Error("offline");
          return {data:history.slice(from,to+1)};
        }
        if(table==="public_job_feed")return {data:jobs.slice(from,to+1)};
        return {data:table==="master_cvs"?{text:software}:table==="apply_jobs"?[]:null};
      },
    };
  }};
  assert.equal((await recentApplications(db as never,"demo",91)).length,2300);
  assert.deepEqual((await readFeed(db as never,"demo",10)).apply.map(j=>j.company),["Elm"]);
  offline=true;
  await assert.rejects(readFeed(db as never,"demo",10),/offline/);
});

test("For you keeps day 60 in the picks and puts day 61 after stretches, unticked", async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {JobResults}=await import("../src/app/jobs/JobResults.tsx");
  const {db,rows}=jobsFixture();
  Object.assign(rows[0], {posted_at:new Date(Date.now()-61*86400000).toISOString()});
  Object.assign(rows[1], {posted_at:new Date(Date.now()-60*86400000).toISOString()});
  const page=await readJobs(db,"me",new URLSearchParams(),()=>null);
  const recent=page.rows.find(r=>r.company==="River 1")!;
  const old=page.rows.find(r=>r.company==="River 0")!;
  const render=(remaining:number,all=false)=>renderToStaticMarkup(createElement(JobResults,{
    page:{...page,rows:[old,recent,page.rows[2],page.rows[3],page.rows.at(-1)!]},remaining,all}));
  const html=render(10);
  assert.match(html,/River 1.*Worth a stretch.*Older, still listed.*River 0/);
  assert.doesNotMatch(html.split("Older, still listed")[1],/checked=""/);
  assert.match(html,/Select the top 3.*0 selected.*Select jobs.*You check each one before it is sent\./);
  assert.doesNotMatch(html,/more today/);
  assert.doesNotMatch(render(1),/more today/);
  assert.match(render(0),/You can apply to 0 more today\./);
  assert.match(render(1),/Select the top 1</);
  assert.doesNotMatch(render(10,true),/Older, still listed/);
});

test("JH-82: internships sit under the permanent jobs and start unticked", async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {JobResults}=await import("../src/app/jobs/JobResults.tsx");
  const page=await readJobs(jobsFixture().db,"me",new URLSearchParams(),()=>null);
  const intern={...page.rows[0], title:"Software Engineering Intern", company:"Oak Interns", url:"https://jobs.lever.co/demo/intern"};
  const html=renderToStaticMarkup(createElement(JobResults,{page:{...page,rows:[intern, ...page.rows.slice(0,6)]},remaining:10,all:false}));
  const internAt=html.indexOf("Internships");
  const internJob=html.indexOf("Software Engineering Intern");
  const perm=html.indexOf("Graduate Software Engineer");
  assert.ok(internAt>=0 && internJob>internAt);
  assert.ok(perm>=0 && perm<internAt);
  const internBox=html.match(/<input[^>]*aria-label="Select Software Engineering Intern at Oak Interns"[^>]*>/);
  assert.ok(internBox);
  assert.doesNotMatch(internBox[0], /checked=""/);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html,/Select the top 5/);
  const jobsPage=readFileSync("src/app/jobs/Jobs.tsx","utf8")+readFileSync("src/app/jobs/JobResults.tsx","utf8")+readFileSync("src/app/jobs/jobs.css","utf8");
  // It was shown by the width of the window, so Chrome on a computer said it needs Chrome on a computer (JH-140).
  assert.doesNotMatch(jobsPage, /Applying needs Chrome|jobs-phone/);
});

test("one advert with no text never hides the employer's other jobs, many mean a changed format", async () => {
  const { parseBoard } = await import("../src/lib/agent/feed.ts");
  const board = { source: "greenhouse", slug: "demo", company: "Demo" } as const;
  const advert = (id: number, content = "<p>Build and run the booking service with Python and SQL for our UK customers.</p>") =>
    ({ id, title: "Software Engineer", location: { name: "London" }, content, first_published: "2026-12-01T09:00:00Z" });
  const good = [1, 2, 3, 4, 5].map(id => advert(id));
  assert.deepEqual(parseBoard(board, { jobs: [...good, advert(6, "<p>TBC</p>")] }).map(job => job.external_id), ["1", "2", "3", "4", "5"]);
  assert.throws(() => parseBoard(board, { jobs: [advert(1), advert(2, ""), advert(3, "")] }), /Incomplete posting/);
});

test("the Jobs page and Tailor give one advert the same stamp", async () => {
  const { feedVerdict } = await import("../src/lib/agent/feedMatch.ts");
  const { stretchReason, triageJd } = await import("../src/lib/triage/jdTriage.ts");
  const user = { yearsExperience: 2, employmentTypes: ["permanent"], rightToWork: { status: "time_limited" } };
  const rate = (text: string, settings: unknown = user, rules: unknown[] = [], past: { company: string; date_applied: string }[] = []) =>
    feedVerdict(software, [], settings, past, Date.now(), rules as never)({ ...advert("Software Engineer"), company: "Oak", description: advert("Software Engineer").description + "\n" + text });
  assert.equal(rate("").verdict, "Apply");
  assert.equal(rate("Requirements:\n2+ years of experience with Python.").verdict, "Apply", "two years asked, two years held");
  assert.equal(rate("Nice to have:\nExperience with Scala.").verdict, "Apply", "a wish is not a stretch");
  assert.equal(rate("A job, internship, substantial project, or similar experience counts.").verdict, "Apply", "the applicant's past is not the role");
  const intern = rate("This is a 12-week internship in London.");
  assert.equal(intern.verdict, "Skip");
  assert.match(intern.reason, /internship role; your profile lists permanent/);
  const rule = { company_name: "Oak", rule_type: "no_reapply_until", value: "2099-01-01", source_text: "no new applications this year", dismissed_at: null };
  assert.match(rate("", user, [rule]).reason, /^No reapply until 1 Jan 2099/);
  assert.equal(rate("", user, [{ ...rule, dismissed_at: "2026-12-01" }]).verdict, "Apply");
  assert.equal(stretchReason(triageJd("Software Engineer\nRequirements:\n2+ years of experience with Python.", { yearsExperience: 1 }), 1), "It asks for 2+ years.");
});

test("the number on Jobs counts the list under it: no internships, no adverts over 60 days old", async () => {
  const { readJobs } = await import("../src/lib/agent/jobsBoard.ts");
  const { db, rows } = jobsFixture();
  rows[0].title = "Software Engineer Internship";
  (rows[1] as { posted_at: string | null }).posted_at = new Date(Date.now() - 90 * 86400000).toISOString();
  const page = await readJobs(db, "me", new URLSearchParams(), () => null);
  assert.equal(page.total, 38);
  assert.equal(page.rows.filter(row => row.stamp === "Apply").length, 40, "both are still listed in their own groups");
  const today = await readJobs(jobsFixture().db, "me", new URLSearchParams("today=1"), () => null);
  assert.equal(today.rows.length, 3);
});

test("Jobs and Today show place and a match count, with a plain FITS label",async()=>{
  const {JobResults,TodayMatches}=await import("../src/app/jobs/JobResults.tsx");
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const page=await readJobs(jobsFixture().db,"me",new URLSearchParams(),()=>null);
  page.rows=[{...page.rows[0],location:"Leeds",reason:"The role and 4 skills match your CV."}];
  for(const html of [renderToStaticMarkup(createElement(JobResults,{page,remaining:1,all:false})),renderToStaticMarkup(createElement(TodayMatches,{page}))]){
    assert.match(html,/Leeds.*The role and 4 skills match your CV.*<span class="td-stamp td-stamp--apply">FITS<\/span>/);

  }
});

test("queued cards read only the place",async()=>{
  const {visibleFacts}=await import("../src/lib/agent/visibleFacts.ts");
  const {db,rows}=jobsFixture();
  rows[1].description="Salary: £35,000 per year. Python and ClockworkFiction.";
  const facts=await visibleFacts(db,[rows[1].url]);
  assert.equal(facts.size,1);
  const row=facts.get(rows[1].url)!;
  assert.deepEqual(Object.keys(row),["location"]);
  assert.equal(row.location,"Leeds");
  assert.doesNotMatch(JSON.stringify(row),/ClockworkFiction|description/);
});

test("All orders the light list before paging and honours the saved order",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {db,rows,settings,queries}=jobsFixture("Robin Oak\nManchester | robin@example.test");
  rows[63].location="Remote, UK";
  rows[64].location="Salford, UK";
  const read=()=>readJobs(db,"me",new URLSearchParams("tab=all"),()=>null);
  const near=await read();
  assert.equal(near.total,65);
  assert.deepEqual(near.rows.slice(0,2).map(job=>job.location),["Remote, UK","Salford, UK"]);
  Object.assign(settings.preferences,{jobOrder:"remote"});
  assert.deepEqual((await read()).rows.slice(0,2).map(job=>job.location),["Remote, UK","Bristol"]);
  Object.assign(settings.preferences,{jobOrder:"anywhere"});
  assert.equal((await read()).rows[0].url,rows[0].url);
  assert.ok(queries.every(q=>!q.includes("description")&&!q.includes("*")));
});

test("Apply and Jobs count the same fresh job and keep the other groups on Jobs",async()=>{
  const { readFeed } = await import("../src/lib/agent/feedStore.ts");
  const { readJobs } = await import("../src/lib/agent/jobsBoard.ts");
  const { default: JobFeed } = await import("../src/app/agent/JobFeed.tsx");
  const { JobResults } = await import("../src/app/jobs/JobResults.tsx");
  const {db,rows,queue} = jobsFixture();
  rows.splice(4);
  rows[0].title = "Software Engineer Internship";
  (rows[1] as {posted_at:string|null}).posted_at = new Date(Date.now()-90*86400000).toISOString();
  queue.push({user_id:"me",job_url_norm:rows[3].url});
  const page = await readJobs(db,"me",new URLSearchParams(),()=>null);
  assert.equal(page.total,1);
  const jobs = renderToStaticMarkup(createElement(JobResults,{page,remaining:3,all:false}));
  assert.match(jobs,/Older, still listed.*River 1/);
  assert.match(jobs,/Internships.*River 0/);
  assert.doesNotMatch(jobs,/River 3/);
  for (const limit of [3,1,0]) {
    const data = await readFeed(db,"me",limit,undefined,true);
    assert.equal(data.total,page.total);
    assert.ok(data.apply.length <= limit);
    assert.match(renderToStaticMarkup(createElement(JobFeed,{data})),/1 job you can win/);
    if (limit===3) assert.match(renderToStaticMarkup(createElement(JobFeed,{data:{...data,total:undefined}})),/1 job you can win/);
  }
});

test("an internship with no slots left is still listed, not reported as queued",async()=>{
  const {readFeed}=await import("../src/lib/agent/feedStore.ts");
  const {db,rows}=jobsFixture();
  rows.splice(1);
  rows[0].title="Software Engineer Internship";
  const data=await readFeed(db,"me",0,undefined,true);
  assert.equal(data.total,0);
  assert.doesNotMatch(data.message ?? "",/queue/);
});
