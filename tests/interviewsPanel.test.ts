import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PANEL_DEFAULT_VISIBLE,
  PANEL_KINDS,
  moreActionsLabel,
  panelHiddenCount,
  panelVisible,
  rowBehind,
  stageForKind,
  upcomingInterviews,
} from "../src/lib/interviewsPanel.ts";
import InterviewsPanel from "../src/app/applications/InterviewsPanel.tsx";
import { dueWithin } from "../src/lib/deadlines.ts";

const now = Date.parse("2026-11-20T09:00:00Z");

const rows = [
  { id: "bp", company_name: "bp", role: "Software Engineer", status: "rejected" }, // booked interview, wrong stage
  { id: "mz", company_name: "Monzo", role: "Backend Engineer", status: "interview" }, // already at interview
  { id: "gg", company_name: "Google", role: "SWE", status: "applied" }, // assessment, behind
  { id: "el", company_name: "Ellipse", role: "Dev", status: "applied" }, // to-book, no date
];

const events = [
  { id: "e-bp", application_id: "bp", kind: "interview", title: "", status: "scheduled", starts_at: "2026-11-24T14:00:00Z" },
  { id: "e-mz", application_id: "mz", kind: "interview", title: "HM interview", status: "scheduled", starts_at: "2026-11-25T10:00:00Z" },
  { id: "e-gg", application_id: "gg", kind: "assessment", title: "Online assessment", status: "scheduled", due_at: "2026-11-22T00:00:00Z", date_only: true },
  { id: "e-el", application_id: "el", kind: "interview", title: "Book this", status: "to_book" },
  { id: "e-far", application_id: "mz", kind: "interview", title: "Far off", status: "scheduled", starts_at: "2026-12-30T10:00:00Z" }, // outside 14 days
  { id: "e-orphan", application_id: "gone", kind: "interview", title: "Orphan", status: "scheduled", starts_at: "2026-11-24T14:00:00Z" },
  { id: "e-done", application_id: "mz", kind: "interview", title: "Done", status: "done", starts_at: "2026-11-21T10:00:00Z" },
];

test("a booked interview on an ended row still shows, flagged to move", () => {
  const items = upcomingInterviews(rows, events, now);
  const bp = items.find((i) => i.application_id === "bp");
  assert.ok(bp, "the bp interview is listed even though the row is Rejected");
  assert.equal(bp!.needsMove, true);
  assert.equal(bp!.impliedStatus, "interview");
  assert.equal(bp!.prepHref, "/applications/bp/prep");
});

test("a row already at the right stage is not flagged to move", () => {
  const items = upcomingInterviews(rows, events, now);
  const mz = items.find((i) => i.event_id === "e-mz");
  assert.equal(mz!.needsMove, false);
});

test("the window excludes far-off, orphaned and closed events", () => {
  const ids = upcomingInterviews(rows, events, now).map((i) => i.event_id);
  assert.ok(!ids.includes("e-far"), "beyond 14 days");
  assert.ok(!ids.includes("e-orphan"), "row deleted");
  assert.ok(!ids.includes("e-done"), "event already done");
});

test("items are sorted soonest first, undated last", () => {
  const items = upcomingInterviews(rows, events, now);
  const order = items.map((i) => i.event_id);
  assert.deepEqual(order, ["e-gg", "e-bp", "e-mz", "e-el"]);
  const el = items.find((i) => i.event_id === "e-el");
  assert.equal(el!.at, null);
  assert.equal(el!.when, "Not booked yet");
});

test("stageForKind maps each panel kind to a stage", () => {
  assert.equal(stageForKind("interview"), "interview");
  assert.equal(stageForKind("screening_call"), "screening");
  assert.equal(stageForKind("assessment"), "assessment");
  assert.equal(stageForKind("take_home"), "assessment");
  assert.equal(stageForKind("video"), "interview");
});

test("rowBehind: ended or behind true, at/past the stage false", () => {
  assert.equal(rowBehind({ id: "x", company_name: "X", status: "rejected" }, "interview"), true);
  assert.equal(rowBehind({ id: "x", company_name: "X", status: "applied" }, "interview"), true);
  assert.equal(rowBehind({ id: "x", company_name: "X", status: "interview" }, "interview"), false);
  assert.equal(rowBehind({ id: "x", company_name: "X", status: "offer" }, "interview"), false);
});

// --- JH-5 (24 Nov 2026): the calmer panel — at most 3 by default, "Show all", one main action ---

const render = (items: ReturnType<typeof upcomingInterviews>, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(InterviewsPanel, { items, busyId: null, onMove: () => {}, ...extra }));

function manyInterviews(n: number) {
  const r = [];
  const e = [];
  for (let i = 0; i < n; i++) {
    r.push({ id: `c${i}`, company_name: `Co ${i}`, role: "Engineer", status: "applied" });
    e.push({ id: `ev${i}`, application_id: `c${i}`, kind: "interview", title: "", status: "scheduled", starts_at: new Date(now + (i + 1) * 3600_000).toISOString() });
  }
  return upcomingInterviews(r, e, now);
}

test("panelVisible shows at most 3, soonest (past-due) first; Show all reveals the rest (JH-5)", () => {
  const overdueRows = [
    { id: "a", company_name: "A", role: "Eng", status: "applied" },
    { id: "b", company_name: "B", role: "Eng", status: "applied" },
    { id: "c", company_name: "C", role: "Eng", status: "applied" },
    { id: "d", company_name: "D", role: "Eng", status: "applied" },
  ];
  const overdueEvents = [
    { id: "past", application_id: "a", kind: "assessment", title: "", status: "scheduled", due_at: new Date(now - 2 * 3600_000).toISOString() },
    { id: "soon", application_id: "b", kind: "interview", title: "", status: "scheduled", starts_at: new Date(now + 1 * 3600_000).toISOString() },
    { id: "later", application_id: "c", kind: "interview", title: "", status: "scheduled", starts_at: new Date(now + 2 * 3600_000).toISOString() },
    { id: "latest", application_id: "d", kind: "interview", title: "", status: "scheduled", starts_at: new Date(now + 3 * 3600_000).toISOString() },
  ];
  const items = upcomingInterviews(overdueRows, overdueEvents, now);
  assert.equal(PANEL_DEFAULT_VISIBLE, 3);
  const shown = panelVisible(items, false);
  assert.equal(shown.length, 3, "at most 3 by default");
  assert.deepEqual(shown.map((i) => i.event_id), ["past", "soon", "later"], "soonest / past-due first");
  // "Show all" shows the rest; "Show fewer" returns to the first 3.
  assert.deepEqual(panelVisible(items, true).map((i) => i.event_id), ["past", "soon", "later", "latest"]);
  assert.deepEqual(panelVisible(items, false).map((i) => i.event_id), ["past", "soon", "later"]);
  assert.equal(panelHiddenCount(items.length), 1);
  assert.equal(panelHiddenCount(3), 0);
  assert.equal(panelHiddenCount(2), 0);
});

test("by default the component renders only 3 items with a labelled 'Show all (N)' (JH-5)", () => {
  const html = render(manyInterviews(9));
  assert.equal((html.match(/data-interview-item=/g) || []).length, 3, "only 3 rendered");
  assert.match(html, /data-show-all/);
  assert.match(html, /Show all \(9\)/);
  assert.match(html, /aria-label="Show all 9 interviews and deadlines"/);
  assert.match(html, /aria-expanded="false"/);
});

test("'Show all' appears only when there are more than 3 (JH-5)", () => {
  assert.doesNotMatch(render(manyInterviews(3)), /data-show-all/);
  assert.doesNotMatch(render(manyInterviews(2)), /data-show-all/);
  assert.doesNotMatch(render(manyInterviews(1)), /data-show-all/);
  assert.match(render(manyInterviews(4)), /Show all \(4\)/);
});

test("a row behind the booking still shows 'Move to <stage>' up front (JH-5)", () => {
  // The first 3 include bp (Rejected row, booked Interview) and gg (Applied row, Assessment).
  const html = render(upcomingInterviews(rows, events, now));
  assert.match(html, /data-move-to-stage/);
  assert.match(html, /Move to Interview/);
});

test("every other action sits behind one keyboard-reachable 'More' per item (JH-5)", () => {
  const html = render(upcomingInterviews(rows, events, now));
  // The one main action: the item links to the prep pack.
  assert.match(html, /class="interviewsPanel__main"[^>]*href="\/applications\/bp\/prep"/);
  // Add to calendar is NOT a top-level button; it lives inside the <details> menu.
  assert.match(html, /<details class="interviewsPanel__more"/);
  assert.match(html, /<summary[^>]*aria-label="More actions for bp interview"/);
  assert.match(html, /data-add-to-calendar/);
  assert.equal(moreActionsLabel({ company_name: "bp", kindLabel: "Interview" }), "More actions for bp interview");
});

test("the removed sub-line is gone; the title's count stays (JH-5)", () => {
  const html = render(manyInterviews(5));
  assert.doesNotMatch(html, /Booked interviews, screenings and assessments/);
  assert.match(html, /data-interviews-panel="5"/);
  assert.match(html, /interviewsPanel__count">5</);
});

test("with 0 items the panel renders nothing (JH-5)", () => {
  assert.equal(render([]), "");
});

test("dueWithin excludes the panel's kinds, so nothing is listed twice", () => {
  const dueRows = [{ id: "bp", company_name: "bp", status: "applied", next_deadline: null }];
  const dueEvents = [{ id: "e-bp", application_id: "bp", kind: "interview", title: "Interview", status: "scheduled", starts_at: "2026-11-21T10:00:00Z" }];
  const withPanel = dueWithin(dueRows, now, 48, "Europe/London", dueEvents, new Set(PANEL_KINDS));
  assert.equal(withPanel.filter((i) => i.kind === "event").length, 0, "the interview event is left to the panel");
  const without = dueWithin(dueRows, now, 48, "Europe/London", dueEvents);
  assert.equal(without.filter((i) => i.kind === "event").length, 1, "without the exclusion it would show");
});

import { interviewAgenda } from "../src/lib/interviewAgenda.ts";

test("agenda retains closed, distant, standalone and missing-row bookings without a date cut-off", () => {
  const { next, past, pending } = interviewAgenda(rows, [...events,
    { ...events[0], id: "solo", application_id: null, title: "Solo", kind: "video" },
    { ...events[0], id: "off", status: "cancelled" },
  ], now);
  assert.deepEqual(next.map(x => x.id), ["e-gg", "e-bp", "e-orphan", "solo", "e-mz", "e-far"]);
  assert.equal(next[0].company, "Google");
  assert.equal(next[1].company, "bp");
  assert.equal(next[3].company, "Solo");
  assert.equal(past.length, 0);
  assert.equal(pending[0].id, "e-el");
});

test("still in progress and UK date-only bookings stay ahead of past interviews", () => {
  const { next, past } = interviewAgenda(rows, [
    { ...events[0], starts_at: "2026-11-20T08:45Z" },
    { ...events[1], starts_at: "2026-11-20", date_only: true },
    { ...events[4], starts_at: "2026-11-20T08:30Z", ends_at: "2026-11-20T08:50Z" },
  ], now);
  assert.deepEqual(next.map(x => x.id).sort(), ["e-bp", "e-mz"]);
  assert.deepEqual(past.map(x => x.id), ["e-far"]);
  assert.doesNotMatch(next.find(x => x.id === "e-mz")!.when, /00:00/);
});

import { unreadAssessments } from "../src/lib/interviewAgenda.ts";

test("warn on missing confirmation or a full week without contact, only for open interviews", () => {
  const contact = (days: number) => new Date(now - days * 86400000).toISOString();
  const agenda = (days: number) => interviewAgenda([rows[3], { ...rows[1], last_contact_at: contact(days) }],
    [events[1], events[3], events[6], { ...events[1], starts_at: contact(1) }], now);
  assert.deepEqual(agenda(7).warnings.map(w => w.company), ["Monzo", "Ellipse"]);
  assert.deepEqual(agenda(6.99).warnings.map(w => w.company), ["Ellipse"]);
  assert.equal(interviewAgenda([], [{ ...events[1], created_at: contact(8) }], now).warnings.length, 1);
});

test("only explicitly unread open assessment invitations older than 48 hours appear", () => {
  const invite = { ...events[2], created_at: new Date(now - 172800001).toISOString(), prep_notes: "[unread]" };
  assert.deepEqual(unreadAssessments([invite, { ...invite, status: "done" }, { ...invite, kind: "interview" },
    { ...invite, prep_notes: "not unread" }, { ...invite, created_at: "bad" }], rows, now), [{id:"e-gg", company:"Google"}]);
  assert.deepEqual(unreadAssessments([invite], rows, now - 1), []);
});

test("agenda labels each booking and shows saved UK end times, including overnight", () => {
  const kinds = ["assessment","take_home","work_trial","call","screening_call","interview","video","networking"];
  const bookings = kinds.map(kind => ({ ...events[0], kind, title: "Call with Sam", starts_at: "2027-07-20T09:00Z", ends_at: "2027-07-20T09:45Z" }));
  const { next } = interviewAgenda(rows, bookings, now);
  assert.deepEqual(next.map(x => x.label), ["Test","Test","Work trial","Call","Call","Interview","Interview","Call"]);
  assert.match(next[0].when, /10:00–10:45/);
  assert.match(interviewAgenda(rows,[{...bookings[0], ends_at:"2027-07-21T01:00Z"}],now).next[0].when, /21 Jul.*02:00/);
});

test("call and networking reminders stay off both agenda lists while real calls remain", () => {
  for (const kind of ["networking","call"]) {
    const reminder = { ...events[0], kind, title:"LinkedIn: check X replied" };
    const real = { ...reminder, id:"real", title:"Call with recruiter" };
    const {next,past} = interviewAgenda(rows,[reminder, {...reminder, starts_at:"2026-11-19T14:00Z"},
      {...real, starts_at:"", due_at:events[0].starts_at}, real, {...real, starts_at:"2026-11-19T14:00Z"}], now);
    assert.deepEqual(next.map(i=>i.id),["real"]);
    assert.deepEqual(past.map(i=>i.id),["real"]);
  }
});

test("only the next test has a browser checklist and a safe optional link", async () => {
  const { BookingAction } = await import("../src/app/interviews/BookingAction.tsx");
  const render = (kind:string, location_or_link:string, later=false) => {
    const item = interviewAgenda([], [{...events[0],kind,location_or_link}],now).next[0];
    return renderToStaticMarkup(createElement(BookingAction,{ item, later }));
  };
  for (const kind of ["assessment","take_home"]) {
    const link = "https://tests.example.org/stage/1";
    const html = render(kind,link);
    assert.equal(html.match(/type="checkbox"/g)?.length,3);
    assert.equal(html.match(/<label/g)?.length,3);
    assert.match(html,/Read the invitation email first\./);
    assert.match(html,/Check how long it takes and leave an hour spare\./);
    assert.match(html,/Try the provider&#x27;s free practice\./);
    assert.match(html,/Open the test link/);
    assert.ok(html.includes('href="'+link+'"'));
    assert.match(html,/target="_blank"/);
    assert.match(html,/rel="noopener noreferrer"/);
    assert.match(html,/It may start the clock\./);
    assert.doesNotMatch(html,/Prepare|<button/);
    assert.equal(render(kind,link,true),"");
    for (const bad of ["javascript:alert(1)","http://test.example.org","https://","https://example.org and notes","Room 5", "https://user:pass@example.org"]) {
      assert.doesNotMatch(render(kind,bad), /<a |start the clock|Room 5/);
    }
  }
  for (const kind of ["call","interview","work_trial"]) {
    for (const later of [true,false]) assert.match(render(kind,"",later),/Prepare/);
  }
});

test("only outcomes ending over 14 days ago are folded, newest end first", () => {
  const boundary = now - 14 * 86400000;
  const iso = (offset:number) => new Date(boundary + offset).toISOString();
  const ended = (id:string, offset:number) => ({...events[0],id,starts_at:iso(-7200000),ends_at:iso(offset)});
  const bookings = [ended("oldest",-120000), ended("exact",0), ended("newer",-1), ended("recent",60000)];
  const agenda = interviewAgenda([], bookings, now);
  assert.deepEqual(agenda.past.map(b=>b.id),["exact","recent"]);
  assert.deepEqual(agenda.older.map(b=>b.id),["newer","oldest"]);
  const old = interviewAgenda([], [ended("a",-1),ended("b",-2)], now);
  assert.deepEqual([old.next.length,old.past.length,old.older.length],[0,0,2]);
  assert.ok(bookings.every(b=>b.status==="scheduled"));
});

test("the outcome window uses a test deadline and the end of a UK date", () => {
  const event = {...events[2], due_at:"2027-07-01T14:00Z"};
  for (const date_only of [true,false]) {
    const edge = Date.parse(date_only ? "2027-07-15T23:00Z" : "2027-07-15T14:00Z");
    assert.equal(interviewAgenda([], [{...event,date_only}],edge).past.length,1);
    assert.equal(interviewAgenda([], [{...event,date_only}],edge+1).older.length,1);
  }
});

test("the extra Applications panel counts down to a test deadline as due", () => {
  const due = {...events[2], date_only:false, due_at:"2026-11-20T10:00Z"};
  const [test] = upcomingInterviews(rows,[due],now);
  assert.match(test.left,/^due in /);
  const [booked] = upcomingInterviews(rows,[{...due,starts_at:due.due_at}],now);
  assert.equal(booked.when, "Fri 20 Nov, 10:00 UK");
});

import { buildIcs } from "../src/lib/ics.ts";
import { eventToIcs } from "../src/lib/eventToIcs.ts";

const calendarRows = [{id:"elm",company_name:"Elm Harbour",role:"Engineer",status:"assessment"}];
const exercise = {id:"exercise",application_id:"elm",title:"Exercise",status:"scheduled",location_or_link:"Room 1"};
const stamp = "2027-01-01T09:00:00Z";

test("test downloads match the feed UID, UK finish title and hour ending at the deadline", async () => {
  const { panelIcs } = await import("../src/app/applications/InterviewsPanel.tsx");
  for (const kind of ["assessment","take_home"]) {
    for (const [due_at, start, end, time] of [
      ["2027-01-02T20:42Z","20270102T194200Z","20270102T204200Z","20:42"],
      ["2027-07-02T19:42Z","20270702T184200Z","20270702T194200Z","20:42"],
      ["2027-01-02T00:15Z","20270101T231500Z","20270102T001500Z","00:15"],
    ]) {
      const event = {...exercise,kind,due_at};
      const [item] = upcomingInterviews(calendarRows,[event],Date.parse(due_at)-60000);
      const download = panelIcs(item,stamp).split("\r\n");
      const feed = buildIcs(eventToIcs(event,"https://www.jobhuntz.app")).split("\r\n");
      for (const line of ["UID:exercise@jobhuntz.app","SUMMARY:Finish before "+time+": Exercise","DTSTART:"+start,"DTEND:"+end]) {
        assert.ok(download.includes(line),line);
        assert.ok(feed.includes(line),line);
      }
    }
  }
});

test("all-day test downloads keep the day and the feed UID", async () => {
  const { panelIcs } = await import("../src/app/applications/InterviewsPanel.tsx");
  for (const kind of ["assessment","take_home"]) {
    const event = {...exercise,kind,due_at:"2027-01-02",date_only:true};
    const [item] = upcomingInterviews(calendarRows,[event],Date.parse(stamp));
    const download = panelIcs(item,stamp).split("\r\n");
    for (const line of ["UID:exercise@jobhuntz.app","SUMMARY:Finish today: Exercise","DTSTART;VALUE=DATE:20270102","DTEND;VALUE=DATE:20270103"]) {
      assert.ok(download.includes(line),line);
    }
  }
});

test("other panel downloads keep the original bytes, including tests with real starts", async () => {
  const { panelIcs } = await import("../src/app/applications/InterviewsPanel.tsx");
  for (const kind of PANEL_KINDS) for (const date_only of [false,true]) {
    for (const starts_at of [null,"2027-01-02T10:00Z"]) for (const due_at of [null,"2027-01-02T20:42Z"]) {
      if (!starts_at && (!due_at || kind === "assessment" || kind === "take_home")) continue;
      const [item] = upcomingInterviews(calendarRows,[{...exercise,kind,date_only,starts_at,due_at}],Date.parse(stamp));
      const old = buildIcs({
        uid:"exercise@jobhuntz.app",title:"Exercise",start:starts_at || due_at!,dateOnly:date_only,
        durationMinutes:["interview","screening_call","video"].includes(kind) ? 45 : 60,
        description:item.kindLabel+" — Engineer at Elm Harbour" + (starts_at && due_at && ["assessment","take_home"].includes(kind) ? (date_only ? "\nFinish by Sat 2 Jan" : "\nFinish before Sat 2 Jan, 20:42 UK") : ""),location:"Room 1",stamp,
      });
      assert.equal(panelIcs(item,stamp),old,kind);
    }
  }
});

test("tests use UK booking words and open Interviews without offering interview answers", () => {
  for (const kind of ["assessment","take_home"]) {
    const event = {...exercise,kind,due_at:"2027-01-02T20:42Z"};
    const [item] = upcomingInterviews(calendarRows,[event],Date.parse(stamp),"America/New_York");
    assert.equal(item.when,"Finish before Sat 2 Jan, 20:42 UK");
    const html = render([item]);
    assert.match(html,/href="\/interviews"/);
    assert.doesNotMatch(html,/prep pack|\/prep/i);
  }
});

test("an open test uses the deadline for its countdown and keeps the booked block in both calendars", async () => {
  const { panelIcs } = await import("../src/app/applications/InterviewsPanel.tsx");
  for (const kind of ["assessment","take_home"]) {
    const event = {...exercise,kind,starts_at:"2027-06-01T10:00Z",ends_at:"2027-06-01T10:45Z",due_at:"2027-07-02T19:42Z",prep_notes:"Read first"};
    const now = Date.parse("2027-07-02T19:12Z");
    const [item] = upcomingInterviews(calendarRows,[event],now,"America/New_York");
    assert.ok(item && !item.isPast && !item.overdue);
    assert.equal(item.left,"due in 30m");
    assert.match(item.when,/finish before Fri 2 Jul, 20:42 UK/);
    const feed = eventToIcs(event,"https://www.jobhuntz.app");
    assert.equal(feed.description,"Read first\nFinish before Fri 2 Jul, 20:42 UK");
    for (const data of [buildIcs(feed),panelIcs(item,stamp)]) {
      const text = data.replace(/\r\n /g,"").replaceAll("\\,",",");
      assert.ok(text.includes("Finish before Fri 2 Jul, 20:42 UK"));
      assert.match(text,/DTSTART:20270601T100000Z/);
      assert.match(text,/DTEND:20270601T104500Z/);
    }
    const [day] = upcomingInterviews(calendarRows,[{...event,date_only:true}],now,"America/New_York");
    assert.equal(day.left,"due today");
    assert.ok(!day.overdue);
    assert.match(panelIcs(day,stamp),/DTSTART;VALUE=DATE:20270601/);
    assert.match(buildIcs(eventToIcs({...event,date_only:true},"")),/DTSTART;VALUE=DATE:20270601/);
  }
});

test("a test that has not opened says when it opens, and only then counts down to its deadline", () => {
  const exam = {...events[2], kind:"assessment", date_only:false, starts_at:"2026-11-26T10:00Z", due_at:"2026-11-30T10:00Z"};
  const left = (event: Parameters<typeof upcomingInterviews>[1][number], at: string) => upcomingInterviews(rows,[event],Date.parse(at))[0].left;
  assert.match(left(exam,"2026-11-24T09:00Z"),/^opens in 2 days$/);
  assert.match(left(exam,"2026-11-26T11:00Z"),/^due in /);
  assert.match(left({...exam,due_at:null},"2026-11-24T09:00Z"),/^starts in 2 days$/);
  assert.equal(left({...exam,date_only:true},"2026-11-25T09:00Z"),"opens tomorrow");
  assert.match(left({...exam,kind:"interview"},"2026-11-24T09:00Z"),/^due in 2 days$/);
});
