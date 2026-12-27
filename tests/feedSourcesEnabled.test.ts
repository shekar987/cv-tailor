import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

test("when enabled, an RSS advert can show its history but never gets a verdict",async t=>{
  t.mock.module(new URL("../src/lib/agent/extraBoards.ts",import.meta.url).href,{
    namedExports:{sourcesEnabled:true, extraBoards:[]},
  });
  const {readJobs}=await import("../src/lib/agent/jobsBoard.ts");
  const {readFeed,refreshFeed}=await import("../src/lib/agent/feedStore.ts");
  const job={board:"teamtailor",slug:"demo",external_id:"123",company:"Demo",title:"Software Engineer",
    location:"London",url:"https://demo.teamtailor.com/jobs/123-software-engineer",posted_at:null};
  const db={from(table:string){
    return {
      select(){return this;},eq(){return this;},maybeSingle(){return this;},in(){return this;},
      order(){return this;},gt(){return this;},gte(){return this;},range(){return this;},
      throwOnError(){
        if (table==="master_cvs") return {data:{text:"Software Engineer with Python, SQL, React and AWS"}};
        if (table==="public_job_feed") return {data:[job]};
        if (table==="public_job_history") return {data:[{...job,first_seen_at:"2026-10-12",times_posted:2}]};
        return {data:[]};
      },
    };
  }};
  const writes:string[]=[];
  const server={from(table:string){
    return {
      select(){return this;},eq(){return this;},lt(){return this;},order(){return this;},
      range(){return this;},abortSignal(){return this;},throwOnError(){return {data:[]};},
      upsert(){writes.push(table);return this;},
      delete(){writes.push("prune");return this;},
    };
  }};
  for (const source of ["teamtailor","pinpoint"] as const) {
    const board={source,company:"Demo",slug:"demo"};
    const body=readFileSync(source==="teamtailor"?"tests/fixtures/teamtailor.rss":"tests/fixtures/pinpoint.json","utf8");
    for (const response of [new Response(body.slice(0,-12)),new Response(body,{status:206}),new Response(null,{status:503})]) {
      const result=await refreshFeed(server as never,[board],async()=>response);
      assert.deepEqual(result,{stored:0,failed:["demo"]});
      assert.deepEqual(writes,[]);
    }
    const ok=await refreshFeed(server as never,[board],async()=>new Response(body));
    assert.deepEqual(ok,{stored:1,failed:[]});
    assert.deepEqual(writes.splice(0),["public_job_feed","public_job_history","prune"]);
  }
  const page=await readJobs(db as never,"me",new URLSearchParams("tab=all"),()=>null);
  assert.equal(page.rows[0].repost,"Posted before: first seen 12 October");
  assert.equal(page.rows[0].stamp,null);
  assert.equal(page.rows[0].reason,"Open the advert to check it");
  const feed=await readFeed(db as never,"me",10);
  assert.deepEqual(feed.apply,[]);
  assert.deepEqual(feed.skipped,[]);
});
