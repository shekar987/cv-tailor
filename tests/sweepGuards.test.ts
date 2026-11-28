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

test("Submitted, unconfirmed sits on the Applied tab and outside confirmed counts", () => {
  assert.equal(tabOfRow("submitted_unconfirmed"), "applied");
  assert.equal(tabOfRow("Submitted, unconfirmed"), "applied");
  assert.equal(isSubmitted("submitted_unconfirmed"), true);
  assert.equal(isConfirmedApplication("submitted_unconfirmed"), false);
  const rows = [
    { id: "u", status: "submitted_unconfirmed", date_applied: TODAY, source: "manual" },
    { id: "a", status: "applied", date_applied: TODAY, source: "manual" },
    { id: "c", status: "applied", date_applied: TODAY, source: "cold-email" },
    { id: "s", status: "screening", date_applied: TODAY, source: "tailored" },
    { id: "y", status: "applied", date_applied: "2026-11-01", source: "manual" },
  ];
  const counts = trackerCounts(rows, TODAY);
  assert.equal(counts.counts.applied, 4, "the unconfirmed row shares the Applied tab with the three Applied rows");
  assert.equal(counts.daily.confirmed_today, 2, "applied and screening today, not the unconfirmed row and not the cold email");
  assert.equal(counts.daily.unconfirmed_today, 1);
  assert.equal(counts.daily.unconfirmed_open, 1);
  assert.equal(counts.daily.cold_emails_today, 1);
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
