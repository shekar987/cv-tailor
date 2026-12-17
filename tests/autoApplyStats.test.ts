
import test from "node:test";
import assert from "node:assert/strict";
import { trackerDetail, onToday } from "../src/lib/agent/outcomes.ts";

test("confirmed applications use the UK date and follow up seven days later", () => {
  const row = trackerDetail("stretch","lever",Date.parse("2026-06-30T23:10Z"));
  assert.equal(row.date_applied,"2026-07-01");
  assert.equal(row.followup_date,"2026-07-08");
  assert.equal(row.detail,"Auto-apply · stretch · lever");
  assert.ok(onToday({...row,status:"applied"},"2026-07-01"));
  assert.ok(onToday({...row,status:"applied"},"2026-07-08"));
  assert.ok(!onToday({...row,status:"rejected"},"2026-07-08"));
});

const entry = {id:"1",status:"interview",role:"Junior Backend Developer",notes:"Auto-apply · strong · lever",date_applied:"2026-11-18"};
test("30 UK calendar days, unique sends, rates per ten and separate groups", async () => {
  const { autoApplyStats } = await import("../src/lib/autoApplyStats.ts");
  const s = autoApplyStats([entry,entry,{...entry,id:"2",status:"rejected"},{...entry,id:"3",date_applied:"2026-11-17"},
    {...entry,id:"4",date_applied:"2026-12-18"},{...entry,id:"5",status:"applied",notes:"Auto-apply · stretch · ashby"}],"2026-12-17");
  assert.equal(s.total.sent,3);
  assert.equal(s.byFit.strong.perTen.interviews,5);
  assert.equal(s.byBoard.lever.perTen.rejections,5);
  assert.equal(s.byFamily.backend.replies,2);
  assert.equal(s.byFit.stretch.perTen.replies,0);
});

test("the summary is withheld until ten confirmed sends", async () => {
  const { summary } = await import("../src/lib/autoApplyStats.ts");
  assert.equal(summary({sent:9,replies:4}),"Not enough sent yet");
  assert.equal(summary({sent:14,replies:4}),"4 replies from 14 sent");
});

test("hold new stretch roles at ten without replies, lift on a response", async () => {
  const { stretchHold } = await import("../src/lib/autoApplyStats.ts");
  assert.ok(!stretchHold({sent:9,replies:0}));
  assert.ok(stretchHold({sent:10,replies:0}));
  assert.ok(!stretchHold({sent:11,replies:1}));
  assert.ok(!stretchHold(undefined));
});
