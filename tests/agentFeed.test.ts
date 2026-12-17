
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
