import { test } from "node:test";
import assert from "node:assert/strict";
import { byFollowupPriority, followupPriority } from "../src/lib/followupPriority.ts";

const due = (over: Record<string, unknown>) => ({ followup_date: "2026-11-10", status: "applied", ...over });

test("stage outranks every lesser signal combined", () => {
  const interview = followupPriority(due({ status: "interview" }));
  const atsWithEverything = followupPriority(
    due({ status: "applied", last_contact_from: "them", contact_email: "x@y.com", referral: true })
  );
  assert.ok(interview > atsWithEverything, "an interview-stage follow-up is always read first");
});

test("the order is stage > human replied > named contact > referral > ATS-only", () => {
  const stage = followupPriority(due({ status: "screening" }));
  const replied = followupPriority(due({ last_contact_from: "them" }));
  const named = followupPriority(due({ contact_email: "a@b.com" }));
  const referral = followupPriority(due({ referral: true }));
  const ats = followupPriority(due({}));
  assert.ok(stage > replied && replied > named && named > referral && referral > ats);
  assert.equal(ats, 0);
});

test("assessment and offer count as progressed stages", () => {
  assert.ok(followupPriority(due({ status: "assessment" })) >= 1000);
  assert.ok(followupPriority(due({ status: "offer" })) >= 1000);
});

test("byFollowupPriority ranks high first, and the one that fell due last breaks a tie", () => {
  const rows = [
    { id: "a", followup_date: "2026-11-15", status: "applied" },
    { id: "b", followup_date: "2026-11-01", status: "applied" },
    { id: "c", followup_date: "2026-11-02", status: "interview" },
    { id: "d", followup_date: null, status: "applied" },
  ];
  const ranked = byFollowupPriority(rows).map((r) => r.row.id);
  assert.deepEqual(ranked, ["c", "a", "b", "d"], "interview first, then the newer chase, and a row with no date last");
});

test("ATS parser and no-reply addresses never receive the named-contact priority boost", () => {
  const parserAddresses = [
    "holiday-extras@jobs.workablemail.com",
    "no-reply@hire.lever.co",
    "hello+noreply@ably.com",
    "noreply@pinpoint.email",
    "notifications@smartrecruiters.com",
    "mailer-daemon@googlemail.com",
  ];
  for (const addr of parserAddresses) {
    assert.equal(followupPriority(due({ contact_email: addr })), 0, `${addr} should rank as ATS-only`);
  }
  assert.equal(followupPriority(due({ contact_email: "tom.mcdonnell@fanvue.com" })), 10);
  assert.equal(followupPriority(due({ contact_email: "no-reply@hire.lever.co", referrer_name: "Alex" })), 10);
});
