
import test from "node:test";
import assert from "node:assert/strict";
import { parseBoard, boardUrl } from "../src/lib/agent/feed.ts";

const text = "Work alongside developers building and testing software for our customers.";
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

test("fifty distinct employer boards use documented HTTPS hosts", async () => {
  const { employers } = await import("../src/lib/agent/employers.ts");
  assert.equal(new Set(employers.map(boardUrl)).size,50);
  assert.equal(new Set(employers.map(b => b.company)).size,50);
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
  const { matches } = await import("../src/lib/agent/feedMatch.ts");
  const [job] = parseBoard({source:"lever",slug:"demo",company:"Demo"},lever);
  const role = {...job,posted_at:null,description:text+" We cannot provide visa sponsorship."};
  assert.equal(matches(role,{rightToWork:{status:"needs_sponsorship"}},[]),false);
  assert.equal(matches(role,{rightToWork:{status:"full"}},[]),true);
  assert.equal(matches({...role,title:"Senior Software Engineer"},{earlyCareerOnly:true},[]),false);
  assert.equal(matches({...role,description:text+" Current SC clearance is required."},{clearance:{held:"none"}},[]),false);
  assert.equal(matches({...role,description:text+" A contract role."},{employmentTypes:["permanent"]},[]),false);
  assert.equal(matches(role,{},[{company:"Demo",date_applied:new Date().toISOString()}]),false);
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
