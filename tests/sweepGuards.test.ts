// Sweep guardrails (28 Nov 2026): notes stay append-only for an agent, the
// 90-day same-role and company-wide checks, Submitted unconfirmed against
// confirmed counts, and the day's targets. Made-up companies throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOTES_APPEND_ONLY, NOTES_APPEND_ONLY_MESSAGE, decideNotesWrite, stampNoteLine } from "../src/lib/notesWrite.ts";
import { readLoggedBy } from "../src/lib/applicationFields.ts";
import { isAdminEmail } from "../src/lib/admin.ts";
import { reconcileNotes, stripAgentMarks } from "../src/lib/notePrivacy.ts";
import {
  companyWindow,
  guardNewApplication,
  precheckApplication,
  type LoggedRow,
} from "../src/lib/applicationLog.ts";
import { tabOfRow } from "../src/lib/applicationStage.ts";
import { dailyTargets, trackerCounts } from "../src/lib/trackerCounts.ts";
import { isConfirmedApplication, isSubmitted } from "../src/lib/tracker.ts";
import { coldLeadDecision } from "../src/lib/coldLeads.ts";

const TODAY = "2026-11-28";

function row(partial: Partial<LoggedRow> & Pick<LoggedRow, "id" | "company_name" | "role">): LoggedRow {
  return { status: "applied", date_applied: "2026-11-01", ...partial };
}

test("an agent cannot replace notes, even with if_updated_at; the page still can", () => {
  const version = "2026-11-28T17:00:00.000Z";
  const agent = decideNotesWrite({ id: "x", notes: "Replacement that drops the history", if_updated_at: version }, { automated: true });
  assert.ok("refuse" in agent);
  assert.equal(agent.refuse.status, 409);
  assert.equal(agent.refuse.body.error, NOTES_APPEND_ONLY);
  const page = decideNotesWrite({ id: "x", notes: "Restored from history", if_updated_at: version });
  assert.deepEqual(page, { mode: "replace", ifUpdatedAt: version });
  const append = decideNotesWrite({ id: "x", append_note: "Confirmation received" }, { automated: true });
  assert.deepEqual(append, { mode: "append", line: "Confirmation received" });
});

test("an appended line is stamped with the date and the time only, and logged_by stays optional", () => {
  assert.equal(stampNoteLine("Confirmation received", Date.parse("2026-11-28T17:52:00Z")), "28 Nov 2026 17:52 Confirmation received");
  assert.equal(stampNoteLine("Done", Date.parse("2026-11-28T17:52:00Z"), "Europe/London"), "28 Nov 2026 17:52 Done");
  assert.doesNotMatch(NOTES_APPEND_ONLY_MESSAGE, /agent/i);
  assert.deepEqual(readLoggedBy(undefined), { loggedBy: null });
  assert.deepEqual(readLoggedBy("Grok"), { loggedBy: "Grok" });
});

test("admin addresses come from ADMIN_EMAILS and match ignoring case", () => {
  const list = "keesarishekar99@gmail.com, Other@Example.com";
  assert.equal(isAdminEmail("KeesariShekar99@gmail.com", list), true);
  assert.equal(isAdminEmail("  other@example.com ", list), true);
  assert.equal(isAdminEmail("someone@example.com", list), false);
  assert.equal(isAdminEmail("keesarishekar99@gmail.com", ""), false);
  assert.equal(isAdminEmail("", list), false);
});

test("stored Agent marks are hidden for everyone but an unchanged save keeps them", () => {
  const stored = "28 Nov 2026 17:52 Agent: Grok Confirmation received\n28 Nov 2026 18:01 Agent: Claude sweep Follow-up sent";
  assert.equal(
    stripAgentMarks(stored),
    "28 Nov 2026 17:52 Confirmation received\n28 Nov 2026 18:01 Follow-up sent"
  );
  assert.equal(stripAgentMarks("28 Nov 2026 17:52 Agent: Grok applied via the form"), "28 Nov 2026 17:52 applied via the form");
  assert.equal(reconcileNotes(stored, stripAgentMarks(stored)), stored);
  const edited = "28 Nov 2026 17:52 Confirmation received\n28 Nov 2026 18:01 Called them";
  assert.equal(reconcileNotes(stored, edited), "28 Nov 2026 17:52 Agent: Grok Confirmation received\n28 Nov 2026 18:01 Called them");
  const older = "28 Nov 2026 09:00 Agent: Grok First line";
  assert.equal(reconcileNotes("something else", stripAgentMarks(older), [older]), older);
});

test("the same company and role within 90 days is refused, and Wise is not Wise Owl", () => {
  const existing = [row({ id: "a", company_name: "Abound", role: "Software Engineer" })];
  const again = guardNewApplication(existing, { company_name: "abound", role: "Software Engineer - London", date_applied: TODAY }, TODAY, { force: false, reason: null });
  assert.equal(again.ok, false);
  if (!again.ok) {
    assert.equal(again.status, 409);
    assert.equal(again.body.error, "duplicate");
    assert.equal((again.body.existing as { id: string }).id, "a");
  }
  const wise = guardNewApplication(
    [row({ id: "w", company_name: "Wise", role: "Software Engineer" })],
    { company_name: "Wise Owl Consulting", role: "Software Engineer", date_applied: TODAY },
    TODAY,
    { force: false, reason: null }
  );
  assert.equal(wise.ok, true);
  if (wise.ok) assert.equal(wise.warning, null);
  const forced = guardNewApplication(existing, { company_name: "Abound", role: "Software Engineer", date_applied: TODAY }, TODAY, { force: true, reason: null });
  assert.equal(forced.ok, true);
});

test("one live application to a company warns, and two are refused unless force and a reason", () => {
  const one = [row({ id: "1", company_name: "Abound", role: "Backend Engineer" })];
  const warn = guardNewApplication(one, { company_name: "Abound", role: "Data Engineer", date_applied: TODAY }, TODAY, { force: false, reason: null });
  assert.equal(warn.ok, true);
  if (warn.ok) {
    assert.ok(warn.warning);
    assert.equal(warn.warning.matches.length, 1);
    assert.match(warn.warning.message, /One live application/);
  }
  const two = [
    row({ id: "1", company_name: "Abound", role: "Backend Engineer" }),
    row({ id: "2", company_name: "Abound", role: "Data Engineer", date_applied: "2026-10-15" }),
  ];
  const blocked = guardNewApplication(two, { company_name: "Abound", role: "Platform Engineer", date_applied: TODAY }, TODAY, { force: false, reason: null });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.body.error, "company_cap");
    assert.equal((blocked.body.matches as { id: string }[]).length, 2);
  }
  const forceOnly = guardNewApplication(two, { company_name: "Abound", role: "Platform Engineer", date_applied: TODAY }, TODAY, { force: true, reason: null });
  assert.equal(forceOnly.ok, false);
  const allowed = guardNewApplication(two, { company_name: "Abound", role: "Platform Engineer", date_applied: TODAY }, TODAY, { force: true, reason: "Different team, hiring manager asked" });
  assert.equal(allowed.ok, true);
  // A rejection is not live, so it does not count toward the cap.
  const closed = [
    row({ id: "r", company_name: "Abound", role: "Backend Engineer", status: "rejected" }),
    row({ id: "s", company_name: "Abound", role: "Data Engineer", status: "rejected" }),
  ];
  const afterClosed = companyWindow(closed, { company_name: "Abound", role: "Platform Engineer", date_applied: TODAY }, TODAY);
  assert.equal(afterClosed.level, "ok");
  // Outside 90 days is not a match.
  const old = [row({ id: "old", company_name: "Abound", role: "Backend Engineer", date_applied: "2026-01-01" })];
  assert.equal(companyWindow(old, { company_name: "Abound", role: "Data Engineer", date_applied: TODAY }, TODAY).level, "ok");
});

type PrecheckRow = LoggedRow & { source?: string | null };

function preRow(partial: Partial<PrecheckRow> & Pick<PrecheckRow, "id" | "company_name" | "role">): PrecheckRow {
  return { status: "applied", date_applied: "2026-11-01", ...partial };
}

const CHECK = { company_name: "Northwind", role: "Platform Engineer" };

test("a pre-apply check with no history is ok", () => {
  const result = precheckApplication([], CHECK, TODAY);
  assert.equal(result.verdict, "ok");
  assert.equal(result.window_days, 90);
  assert.deepEqual(result.matches, []);
  assert.equal(result.message, null);
});

test("the same role rejected 6 days ago is a duplicate, and a withdrawn row is included", () => {
  const rows = [
    preRow({ id: "rejected", company_name: "Northwind Ltd", role: "Junior Software Engineer - London", status: "rejected", date_applied: "2026-11-22" }),
    preRow({ id: "withdrawn", company_name: "northwind", role: "Junior Software Engineer", status: "withdrawn", date_applied: "2026-11-08" }),
    preRow({ id: "other", company_name: "Northwind Ltd", role: "Data Engineer", status: "applied", date_applied: "2026-11-20" }),
  ];
  const result = precheckApplication(rows, { company_name: "northwind", role: "Junior Software Engineer" }, TODAY);
  assert.equal(result.verdict, "duplicate");
  assert.equal(result.window_days, 90);
  assert.deepEqual(result.matches.map((m) => m.id), ["rejected", "withdrawn"]);
  assert.equal(result.matches[0].status, "Rejected");
  assert.equal(result.matches[1].status, "Withdrawn");
  assert.equal(result.matches[0].date_applied, "2026-11-22");
  assert.match(result.message ?? "", /Already in your tracker/);
});

test("two live applications at a company are the cap, and one is a warning", () => {
  const one = [preRow({ id: "1", company_name: "Contoso Ltd", role: "Backend Engineer", date_applied: "2026-11-01" })];
  const warn = precheckApplication(one, { company_name: "contoso", role: "Data Engineer" }, TODAY);
  assert.equal(warn.verdict, "warn");
  assert.equal(warn.matches.length, 1);
  assert.match(warn.message ?? "", /One live application/);

  const two = [
    ...one,
    preRow({ id: "2", company_name: "Contoso", role: "Data Engineer", status: "screening", date_applied: "2026-10-15" }),
  ];
  const blocked = precheckApplication(two, { company_name: "Contoso Ltd", role: "Platform Engineer" }, TODAY);
  assert.equal(blocked.verdict, "company_cap");
  assert.deepEqual(blocked.matches.map((m) => m.id), ["1", "2"]);
  assert.match(blocked.message ?? "", /2 live applications/);
});

test("cold-email rows do not count toward the company cap", () => {
  const onlyCold = [
    preRow({ id: "c1", company_name: "Fabrikam", role: "Cold email", source: "cold-email", status: "applied", date_applied: "2026-11-02" }),
    preRow({ id: "c2", company_name: "Fabrikam Ltd", role: "Cold email to the hiring manager", status: "applied", date_applied: "2026-11-10" }),
    // A real title still does not count when the row was a cold email.
    preRow({ id: "c3", company_name: "Fabrikam", role: "Backend Engineer", source: "cold-email", status: "applied", date_applied: "2026-11-18" }),
  ];
  const clear = precheckApplication(onlyCold, { company_name: "fabrikam", role: "Software Engineer" }, TODAY);
  assert.equal(clear.verdict, "ok");
  assert.deepEqual(clear.matches, []);

  // One real application still warns; the cold emails beside it do not make a cap.
  const withOne = [...onlyCold, preRow({ id: "real", company_name: "Fabrikam", role: "Backend Engineer", date_applied: "2026-11-12" })];
  const warn = precheckApplication(withOne, { company_name: "Fabrikam", role: "Platform Engineer" }, TODAY);
  assert.equal(warn.verdict, "warn");
  assert.deepEqual(warn.matches.map((m) => m.id), ["real"]);
});

test("history older than 90 days is not a duplicate or a cap", () => {
  const old = [
    preRow({ id: "same", company_name: "Litware", role: "Platform Engineer", status: "rejected", date_applied: "2026-08-29" }),
    preRow({ id: "a", company_name: "Litware Ltd", role: "Backend Engineer", date_applied: "2026-01-01" }),
    preRow({ id: "b", company_name: "Litware", role: "Data Engineer", status: "interview", date_applied: "2026-01-15" }),
  ];
  const result = precheckApplication(old, { company_name: "Litware", role: "Platform Engineer" }, TODAY);
  assert.equal(result.verdict, "ok");
  assert.equal(result.window_days, 90);
  assert.deepEqual(result.matches, []);
});

test("Submitted, unconfirmed sits on the Applied tab and outside confirmed counts", () => {
  assert.equal(tabOfRow("submitted_unconfirmed"), "applied");
  assert.equal(tabOfRow("Submitted, unconfirmed"), "applied");
  assert.equal(isSubmitted("submitted_unconfirmed"), true);
  assert.equal(isConfirmedApplication("submitted_unconfirmed"), false);
  const rows = [
    { id: "u", status: "submitted_unconfirmed", date_applied: TODAY, source: "manual" },
    { id: "a", status: "applied", date_applied: TODAY, source: "manual" },
    { id: "c", status: "applied", date_applied: TODAY, source: "cold-email" },
    { id: "cb", status: "withdrawn", date_applied: TODAY, source: "cold-email" },
    { id: "cs", status: "saved", date_applied: TODAY, source: "cold-email" },
    { id: "s", status: "screening", date_applied: TODAY, source: "tailored" },
    { id: "y", status: "applied", date_applied: "2026-11-01", source: "manual" },
  ];
  const counts = trackerCounts(rows, TODAY);
  assert.equal(counts.counts.applied, 4, "the unconfirmed row shares the Applied tab with the three Applied rows");
  assert.equal(counts.daily.confirmed_today, 2, "applied and screening today, not the unconfirmed row and not the cold email");
  assert.equal(counts.daily.unconfirmed_today, 1);
  assert.equal(counts.daily.unconfirmed_open, 1);
  assert.equal(counts.daily.cold_emails_today, 1, "bounced (withdrawn) and draft (saved) cold emails do not count toward today's delivered target");
  assert.equal(counts.daily.confirmed_target, 15);
  assert.equal(counts.daily.cold_emails_target, 20);
  assert.equal(counts.daily.linkedin_invites_today, null);
  assert.equal(counts.daily.linkedin_dms_today, null);
  const logged = trackerCounts(rows, TODAY, { invites: 2, dms: 0 });
  assert.equal(logged.daily.linkedin_invites_today, 2);
  assert.equal(logged.daily.linkedin_dms_today, 0);
});

test("follow-ups sent today are the stamped lines, and a cleared date is not one", () => {
  const rows = [
    { status: "applied", notes: "28 Nov 2026 17:52 Agent: Grok Follow-up sent\nOlder line", followup_date: null },
    { status: "applied", notes: "Follow-up 2026-11-20 cleared when marked Rejected on 2026-11-28.", followup_date: null },
    { status: "applied", notes: "27 Nov 2026 09:00 Follow-up sent", followup_date: TODAY },
  ];
  const daily = dailyTargets(rows, TODAY);
  assert.equal(daily.followups_sent_today, 1);
  assert.equal(daily.followups_due, 1);
});

test("a catch-all address and a company contacted in 90 days are not emailed", () => {
  const catchAll = coldLeadDecision({ company: "Northwind", verify: "CATCHALL" }, [], TODAY);
  assert.equal(catchAll.mayEmail, false);
  assert.match(catchAll.reasons[0], /Catch-all/);
  const failed = coldLeadDecision({ company: "Northwind", verify: "FAIL" }, [], TODAY);
  assert.equal(failed.mayEmail, false);
  const recent = coldLeadDecision({ company: "Northwind Apps", verify: "VERIFIED_MAILBOX" }, [{ company: "Northwind Apps Ltd", on: "2026-11-01" }], TODAY);
  assert.equal(recent.mayEmail, false);
  assert.match(recent.reasons.join(" "), /90 days/);
  const other = coldLeadDecision({ company: "Northwind", verify: "VERIFIED_MAILBOX" }, [{ company: "Contoso", on: "2026-11-01" }], TODAY);
  assert.equal(other.mayEmail, true);
  const old = coldLeadDecision({ company: "Northwind", verify: "VERIFIED_MAILBOX" }, [{ company: "Northwind", on: "2026-01-01" }], TODAY);
  assert.equal(old.mayEmail, true);
});

test("shared inbox reviews do not create follow-up sends", () => {
  const notes = [
    "T+7 reviewed against Gmail Sent. Generic inbox only. No chase, no follow-up sent. Cleared reminder dated 28 Nov.",
    "Email application to a shared inbox verified in Gmail Sent. Retired 27 Nov follow-up reminder, no chase sent.",
    "Follow-up not sent",
    "No follow-up was sent",
    "Checked Gmail Sent for a follow-up.",
    "Follow-up reminder done",
    "Follow-up: nothing sent",
  ];
  for (const note of notes) {
    const rows = [{ status: "applied", notes: "28 Nov 2026 | " + note, followup_date: null }];
    assert.equal(dailyTargets(rows, TODAY).followups_sent_today, 0, note);
  }
});

test("bracketed and plain day stamps count only confirmed follow-ups", () => {
  const notes = [
    "[28 Nov 2026] Final follow-up (T+21) sent in the same Gmail thread; no further follow-ups planned.",
    "28 Nov 2026 16:10 Sent T+7 follow-up in thread.",
    "[27 Nov 2026] Follow-up sent",
    "28 Nov 2026 | No chase sent. Follow-up emailed to Sam.",
    "28 Nov 2026 | Follow-up sent. No reply yet.",
    "28 Nov 20261 follow-up sent",
  ].join("\n");
  const rows = [{ status: "applied", notes, followup_date: null }];
  assert.equal(dailyTargets(rows, TODAY).followups_sent_today, 4);
  assert.equal(dailyTargets([{ ...rows[0], notes: "[28 Nov 2026] Final follow-up (T+21) sent" }], TODAY).followups_sent_today, 1);
});

import { mock } from "node:test";
import { NextRequest } from "next/server";

test("precheck batches name and website history beyond 2,000 rows without changing the 90-day decision", async (t) => {
  const base = { company_name:"Other", role:"Developer", status:"Rejected", date_applied:"2020-02-01", created_at:null };
  const records = [
    {...base,id:"name",company_name:"The Oak Group Ltd"},
    {...base,id:"email",contact_email:"jobs@careers.oak.co.uk"},
    {...base,id:"near",contact_email:"jobs@fakeoak.co.uk"},
    {...base,id:"another",company_name:"Pine",status:"Applied",date_applied:new Date().toISOString().slice(0,10)},
    ...Array.from({length:2000},(_,i)=>({...base,id:String(i)})),
    {...base,id:"url",notes:"Apply https://www.oak.co.uk/jobs/1"},
  ];
  let reads = 0;
  const db = {from(table:string) {
    assert.equal(table,"applications");
    let owner = "";
    return {
      select(){ return this; }, order(){return this;}, or(){return this;},
      eq(key:string,value:string){assert.equal(key,"user_id");owner=value;return this;},
      range(a:number,b:number){assert.equal(owner,"owner");reads++;return {data:records.slice(a,b+1),error:null};},
    };
  }};
  const auth = mock.module(new URL("../src/lib/routeAuth.ts",import.meta.url).href,{namedExports:{
    signedIn:async()=>({userId:"owner",supabase:db}),unauthorized:()=>new Response(null,{status:401}),
  }});
  try {
    const {GET} = await import("../src/app/api/applications/precheck/route.ts");
    const get = (query:string)=>GET(new NextRequest("https://example.org/api/applications/precheck?"+query));
    const response = await get("company=Oak&domain=https://www.oak.co.uk&role=Developer&company=Pine&domain=pine.com");
    assert.equal(response.status,200);
    const body = await response.json();
    assert.equal(body.verdict,"ok");
    assert.equal(body.window_days,90);
    assert.deepEqual(body.matches,[]);
    assert.equal(body.message,null);
    assert.deepEqual(body.history.map((r:{id:string})=>r.id),["name","email","url"]);
    assert.equal(body.results[1].verdict,"duplicate");
    assert.equal(body.results[1].history[0].id,"another");
    assert.equal(reads,3);
    assert.doesNotMatch(JSON.stringify(body),/jobs@|Apply https/);
    assert.equal((await get("company=Oak&role=Developer&domain=co.uk")).status,400);
    assert.equal((await get("company=Oak&company=Pine&role=Developer&domain=oak.co.uk")).status,400);

    await t.test("one company keeps the same response and 25 is accepted", async () => {
      const single = await get("company=Oak&domain=oak.co.uk&role=Developer");
      assert.equal(single.status, 200);
      assert.deepEqual(await single.json(), {...body, results: [body.results[0]]});
      const batch = await get("company=Oak&".repeat(25) + "role=Developer");
      assert.equal(batch.status, 200);
      assert.equal((await batch.json()).results.length, 25);
    });
    await t.test("26 companies are rejected before reading any application rows", async () => {
      const before = reads;
      const response = await get("company=Oak&".repeat(26) + "role=Developer");
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /25 companies/);
      assert.equal(reads, before);
    });
  } finally { auth.restore(); }
});

test("a named owner is information only and counts only recent live applications", async () => {
  const { relatedEmployer } = await import("../src/lib/applicationLog.ts");
  function check(company_name: string, text: string) {
    const jobs = Array.from({length:4},(_,i)=>row({company_name,role:"Designer",id:String(i)}));
    return relatedEmployer([...jobs, {...jobs[0],status:"rejected"}, {...jobs[0],date_applied:"2025-12-31"},
      {...jobs[0],date_applied:"2027-01-01"}], "Act", text, TODAY);
  }
  for (const text of ["Act is part of Bjak.", "Act, a Bjak company", "Your legal employer will be Bjak Ltd.",
    "Act by Bjak is hiring", "Act is owned by Bjak", "Act is a subsidiary of Bjak", "Act is operated by Bjak.",
    "You will be employed by Bjak.", "Act is a Bjak group company", "On behalf of the employer Bjak."]) {
    assert.deepEqual(check("Bjak", text), {name:"Bjak", count:4}, text);
  }
  assert.deepEqual(check("Acme","Acme Ltd, trading as Act"),{name:"Acme", count:4});
  assert.deepEqual(check("Acme","Acme t/a Act"),{name:"Acme", count:4});
  assert.deepEqual(check("A+B (UK)","Owned by A+B (UK)."),{name:"A+B (UK)", count:4});
  for (const [name,text] of [["Barclays","clients such as Barclays"],["Monzo","our customers include Monzo"],
    ["Google","founders from Google"],["Stripe","we use Stripe"],["Seal","backed by Seal Ventures"],
    ["Act","act on feedback"],["Wise","a wise choice"],["Ocado","you will work on behalf of our client Ocado"],
    ["Google","part of Google Cloud Partner network"],["Revolut","integrates with Revolut"],["Wise","previously at Wise"],
    ["Act Ltd","Owned by Act."],["Bjak","Owned by bjak"],["Bjak","Owned by Bjakal"],["BT","Part of BT"],
    ["Bjak","Our employer. On behalf of Bjak."],["Bjak","By Bjak"],["Bjak","Act is part of another business. Bjak"]]) {
    assert.equal(check(name,text),null,text);
  }
  for (const text of ["Act is part of the Bjak group.","We are part of Bjak Group, based in London.","Owned by Bjak Group plc.",
    "Your employer will be Bjak UK Ltd.","Your employer will be Bjak Sdn Bhd.","Act is a wholly owned subsidiary of Bjak.",
    "We are proudly part of\nBjak.","Act was founded in 2015 and is part of Bjak","We are a Bjak company and we are hiring",
    "This role is employed by Bjak.","Act (operated by Bjak) is hiring","Act, a Bjak company\n\nAbout you","Act (a Bjak company) is hiring"]) {
    assert.deepEqual(check("Bjak", text), {name:"Bjak", count:4}, text);
  }
  assert.deepEqual(check("Acme","Acme Ltd (trading as Act)"),{name:"Acme", count:4});
  for (const [name,text] of [["Stripe","You get the Stripe company card"],["Stripe","You get a Stripe company card"],
    ["Wise","You will love the Wise company culture"],["Wise","We are not part of Wise."],["Wise","We aren't part of Wise."],
    ["Wise","Act is no longer owned by Wise."],["Wise","Act was owned by Wise."],["Deloitte","You were previously employed by Deloitte."],
    ["Seal","Act, formerly part of Seal, is hiring"],["Stripe","Our payments are operated by Stripe."],
    ["Stripe","You will be part of the Stripe integration team"],["Stripe","A key part of Stripe integration work"],
    ["Wise","We are part of Wise's partner list"],["Bjak","You will be part of\n\nBjak"],["Wise","We are not a Wise company."]]) {
    assert.equal(check(name,text),null,text);
  }
  for (const c of [" ","-","["]) assert.equal(check(c.repeat(19000),c.repeat(19000)),null);
});
