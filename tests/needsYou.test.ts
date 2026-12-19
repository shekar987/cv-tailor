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
test("12 due show five, oldest first, with the real total", () => {
  const rows = Array.from({length:12},(_,i)=>({...row,id:String(i),followup_date:"2026-12-"+(10+i%10)}));
  const items = collect(rows.reverse());
  assert.equal(items.length,todayCount([],rows.map(r=>r.id)));
  assert.equal(items[0].date,"2026-12-10");
  const html = renderToStaticMarkup(createElement(NeedsYou,{items,onOpen(){}}));
  assert.equal(html.match(/data-need=/g)?.length,5);
  assert.match(html,/Show all 12/);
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
