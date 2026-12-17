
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
