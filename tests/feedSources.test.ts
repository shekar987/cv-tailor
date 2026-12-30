import { bestOfThree } from "./support/timing.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardUrl, readBoard, type Board } from "../src/lib/agent/feed.ts";
import { feedBoards, refreshFeed } from "../src/lib/agent/feedStore.ts";
import { employers } from "../src/lib/agent/employers.ts";
import { extraBoards, sourcesEnabled } from "../src/lib/agent/extraBoards.ts";
import { historyChanges, repostLine } from "../src/lib/agent/feedHistory.ts";

const rss = readFileSync("tests/fixtures/teamtailor.rss","utf8");
const json = readFileSync("tests/fixtures/pinpoint.json","utf8");
for (const source of ["teamtailor","pinpoint"] as const) {
  const board: Board = {source, slug:"demo", company:"Demo"};
  const xml = source === "teamtailor";
  const good = xml ? rss : json;
  const empty = xml ? rss.replace(/<item>[\s\S]*<\/item>/,"") : '{"data":[]}';
  const partial = xml ? rss.replace("</channel>",'<atom:link rel="next"/></channel>') : '{"data":[],"links":{"next":"more"}}';
  const broken = xml ? rss.replace("</channel>","<item/></channel>") : json.replace("}]", "},{}]");
  test(source+" reads only a complete board at the employer host", async () => {
    assert.equal(boardUrl(board),xml?"https://demo.teamtailor.com/jobs.rss":"https://demo.pinpointhq.com/postings.json");
    const [row] = await readBoard(board,async (_,init)=>{
      assert.equal(init?.redirect,"error");
      return new Response(good);
    });
    assert.equal(row.title,"Software Engineer");
    if (xml) {
      assert.equal(row.posted_at,"2026-12-17T10:56:39.000Z");
      assert.equal(row.description,"");
    } else assert.match(row.description,/Build systems.[\s\S]*Maintain APIs.[\s\S]*Python and SQL/);
    assert.deepEqual(await readBoard(board,async()=>new Response(empty)),[]);
    assert.throws(()=>boardUrl({...board,slug:"demo.evil"}));
    for (const body of [good.slice(0,-10),broken,partial,good.replaceAll(".com/",".com.evil/")," ".repeat(5_000_001)+good]) {
      await assert.rejects(readBoard(board,async()=>new Response(body)));
    }
    await assert.rejects(readBoard(board,async()=>new Response(empty,{status:206})));
  });
}

test("the switch leaves the daily lists unchanged",async()=>{
  let called=false;
  await refreshFeed({} as never,extraBoards,async()=>{called=true;throw Error();},async()=>{});
  assert.equal(called,false);
  assert.equal(sourcesEnabled,false);
  assert.deepEqual(new Set(["1","2","3","4"].flatMap(part=>feedBoards(part))),new Set(employers));
  assert.equal(new Set(extraBoards.map(boardUrl)).size,25);
  assert.equal(new Set([...employers,...extraBoards].map(b=>b.company)).size,employers.length+25);
});

test("daily sightings, closures, new dates and separate places",()=>{
  const job={company:"Demo",title:"Developer",location:"London",posted_at:"2026-10-11"};
  const other={...job,location:"Leeds"};
  const first=historyChanges([],[],[job,other],"2026-10-12");
  assert.equal(first.length,2);
  const daily=historyChanges(first,[job,other],[job,other],"2026-10-13");
  assert.ok(daily.every(row=>row.times_posted===1 && !repostLine(row)));
  const closed=historyChanges(daily,[job,other],[other],"2026-10-14");
  assert.equal(closed.find(r=>r.location==="London")?.last_closed_at,"2026-10-14");
  const back=historyChanges(closed,[other],[job,other],"2026-10-15");
  assert.equal(repostLine(back.find(r=>r.location==="London")!),"Posted before: first seen 12 October");
  assert.equal(back.find(r=>r.location==="Leeds")?.times_posted,1);
  const moved={...job,posted_at:"2026-10-16"};
  const [again]=historyChanges(back,[job],[moved,moved],"2026-10-16");
  assert.equal(again.times_posted,3);
  assert.equal(historyChanges([again],[moved],[moved],"2026-10-17")[0].times_posted,3);
});

test("off hides extra jobs and never asks for history on the jobs page",async()=>{
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const db={from(table:string){
    assert.ok(["user_settings","master_cvs","public_job_feed"].includes(table));
    return {
      select(){return this;},eq(){return this;},maybeSingle(){return this;},
      order(){return this;},gte(){return this;},range(){return this;},
      throwOnError(){return {data:table!=="public_job_feed"?{}:["lever","teamtailor","pinpoint"].map(board=>({
        board,company:"Example",url:"https://example.com",title:"Software Engineer",location:"London",
      }))};},
    };
  }};
  const page=await readJobs(db as never,"me",new URLSearchParams("tab=all"),()=>null);
  assert.deepEqual(page.rows.map(row=>row.board),["lever"]);
  assert.equal(page.rows[0].repost,undefined);
});

test("the board finder counts UK jobs by the kind of work in the title",async()=>{
  const {countBoard,kindOf,readLines}=await import("../scripts/find-boards.mjs");
  const kinds:Record<string,string[]>={
    data:["Data Analyst","Graduate Data Scientist","Analytics Manager","Business Intelligence Analyst","Data Engineer"],
    product:["Product Manager, Finance Engineering","Associate Product Owner","Head of Product"],
    marketing:["Marketing Executive","Product Marketing Manager","Social Media Assistant","SEO Specialist","Marketing Operations Manager"],
    design:["Product Designer","UX Researcher","Graphic Designer"],
    finance:["Accounts Assistant","Finance Analyst","Audit Senior","Revenue Accounting Manager","Payroll Officer"],
    hr:["Recruiter, Sales","HR Advisor","People Partner","Talent Acquisition Partner","Software Engineer Recruiter"],
    operations:["Operations Associate","Supply Chain Planner","Project Coordinator","Office Manager"],
    support:["Customer Support Advisor","Customer Service Assistant","Customer Success Manager","IT Support Analyst"],
    sales:["Sales Executive","Account Manager, Software","Business Development Representative","Sales Engineer","Business Developer"],
    qa:["QA Engineer","Software Tester","Software Engineer in Test"],
    health:["Registered Nurse","Clinical Psychologist","Pharmacist"],
    legal:["Legal Counsel, Employment & HR","Paralegal","Senior Legal Counsel","Trainee Solicitor"],
    software:["Software Engineer (Data)","Backend Developer","DevOps Engineer","Product Engineer","Senior Software Engineer, People"],
    "":["Chef de Partie","Mechanical Engineer","Primary School Teacher"],
  };
  for (const [kind,titles] of Object.entries(kinds)) for (const title of titles) assert.equal(kindOf(title),kind,title);
  const job=(title:string,location:string,id:number)=>({board:"ashby" as const,slug:"demo",company:"Demo",external_id:String(id),url:"https://jobs.ashbyhq.com/demo/"+id,title,location,description:"",posted_at:null});
  const found=countBoard([job("Data Analyst","London",1),job("Data Analyst","London",1),job("Chef","Leeds",2),job("Data Analyst","London, Ontario",3),job("Marketing Executive","Remote - UK",4)]);
  assert.equal(found.uk,3);
  assert.equal(found.kinds.data,1);
  assert.equal(found.kinds.marketing,1);
  assert.equal(Object.values(found.kinds).reduce((sum,n)=>sum+n,0),2);
  assert.deepEqual(readLines("# notes\nashby demo Demo & Sons Ltd\n\nlever two  Two\nworkable x X\nashby\n"),{
    boards:[{source:"ashby",slug:"demo",company:"Demo & Sons Ltd"},{source:"lever",slug:"two",company:"Two"}],
    unread:["workable x X","ashby"],
  });
  for (const junk of [" ","-","(","customer ","people "]) {
    const ms = bestOfThree(() => {
      kindOf(junk.repeat(19_000));
    });
    assert.ok(ms<100);
  }
});
