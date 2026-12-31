// JH-127: a finished job leaves the lists, and a job asks for one thing at a time.
// People, employers and links here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groupToday } from "../src/lib/todayView.ts";
import { groupOf, jobTitle, mainStep, nextStep, type ListedJob, type Step } from "../src/lib/agent/applyDesk.ts";
import { trackedAs, trackerRows } from "../src/lib/agent/recentApplications.ts";
import { queueDbFor } from "./support/queueDb.ts";
const queueDb = queueDbFor("me");

const NOW = new Date("2026-12-28T12:00:00Z");
const link = "https://jobs.lever.co/oakline/0881a6eb";
const strong = { verdict: "strong", reasons: [], evidence: [{ requirement: "Python", source: "Built APIs" }] };
const queued = (id: string, more: object = {}) => ({ id, status: "queued", company: "Oakline", role: "Backend Engineer", job_url: `${link}-${id}`, ats: "lever",
  created_at: "2026-12-27T09:00:00Z", fit_gate: strong, ...more });
const ids = (rows: { id: string }[]) => rows.map(row => row.id);
// Not in the types of Node 20 yet.
const { registerHooks } = nodeModule as unknown as { registerHooks(hooks: {
  resolve(id: string, context: unknown, next: (id: string, context: unknown) => unknown): unknown }): { deregister(): void } };
/** The header needs a running app. The page around it does not. */
async function withoutHeader<T>(load: () => Promise<T>) {
  const hooks = registerHooks({ resolve: (id, context, next) => id === "@/components/ui/AppHeader"
    ? { url: "data:text/javascript,export default ()=>null", shortCircuit: true } : next(id, context) });
  try { return await load(); } finally { hooks.deregister(); }
}

test("the tracker says what became of a job: by its own row, or by the same link in the notes", () => {
  const job = { application_id: null, job_url: link };
  const row = (status: string | null, notes: string | null, id = "row") => ({ id, status, notes });
  for (const status of ["applied", "Applied", "submitted_unconfirmed", "screening", "interview", "assessment", "offer", "accepted"])
    assert.equal(trackedAs(job, [row(status, link)]), "sent", status);
  for (const status of ["withdrawn", "Rejected", "ghosted"]) assert.equal(trackedAs(job, [row(status, link)]), "over", status);
  for (const status of ["saved", "Ready to submit"]) assert.equal(trackedAs(job, [row(status, link)]), undefined, "only saved: " + status);
  assert.equal(trackedAs({ ...job, application_id: "row" }, [row("withdrawn", null)]), "over", "its own row needs no link");

  // The same vacancy, however its link was written down.
  for (const notes of [`Auto-apply · strong · lever\n${link}\nThank you for applying`, `Applied on the site: ${link}?utm_source=x&lever-source=LinkedIn.`,
    `(${link}/apply)`, `${link}/apply/?source=referral, sent by hand`, `HTTP://JOBS.LEVER.CO/oakline/0881a6eb#top`])
    assert.equal(trackedAs(job, [row("applied", notes)]), "sent", notes);
  assert.equal(trackedAs({ ...job, job_url: link + "/apply" }, [row("applied", link)]), "sent");
  assert.equal(trackedAs({ ...job, job_url: "https://careers.example/jobs?gh_jid=12" }, [row("applied", "https://careers.example/jobs?gh_jid=13")]), undefined, "the number is in the question part");
  for (const notes of ["https://jobs.lever.co/oakline/0881a6ec", "https://jobs.lever.co/oakline", "Oakline, Backend Engineer", null, ""])
    assert.equal(trackedAs(job, [row("applied", notes)]), undefined, "another job, or no link: " + notes);

  // A second link in the notes counts only for the same employer: people note other jobs there too.
  const second = { ...row("rejected", `https://www.linkedin.com/jobs/view/1\n${link}`), company_name: "Oakline Ltd" };
  assert.equal(trackedAs({ ...job, company: "Oakline" }, [second]), "over");
  assert.equal(trackedAs({ ...job, company: "Fernhill" }, [second]), undefined);
  assert.equal(trackedAs(job, [second]), undefined, "the employer is not known");

  assert.equal(trackedAs(job, [row("withdrawn", link, "a"), row("applied", link, "b")]), "sent", "tried again after a withdrawal");
  assert.equal(trackedAs(job, [row("withdrawn", link, "a"), row("saved", link, "b")]), "over");
  assert.equal(trackedAs(job, []), undefined);
});

test("only rows that can match are read from the tracker, a few links in each request", async () => {
  const asked: string[] = [];
  const db = { from: (table: string) => {
    assert.equal(table, "applications");
    const chain = { select: () => chain, eq: (column: string, value: string) => { assert.deepEqual([column, value], ["user_id", "alex"]); return chain; },
      or: (filter: string) => { asked.push(filter); return chain; }, throwOnError: async () => ({ data: [{ id: "row", status: "applied", notes: link }] }) };
    return chain;
  } } as never;
  const own = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(await trackerRows(db, "alex", [{ application_id: own, job_url: link + "/apply?utm_source=x" }]), [{ id: "row", status: "applied", notes: link }]);
  assert.deepEqual(asked, [`id.eq.${own},notes.like."*jobs.lever.co/oakline/0881a6eb*"`]);
  asked.length = 0;
  assert.deepEqual(await trackerRows(db, "alex", [{ job_url: 'https://careers.example/a_b/c,d"e' }]), [{ id: "row", status: "applied", notes: link }]);
  assert.deepEqual(asked, ['notes.like."*careers.example/a\\\\_b/c,d\\\\%22e*"'], "a comma, a quote or an underscore in a link is only a character");
  asked.length = 0;
  assert.equal((await trackerRows(db, "alex", Array.from({ length: 70 }, (_, i) => ({ job_url: link + i })))).length, 1, "one row once");
  assert.deepEqual(asked.map(filter => filter.split("notes.like").length - 1), [30, 30, 10]);
  assert.deepEqual(await trackerRows({ from: () => assert.fail("nothing to look for") } as never, "alex", []), []);
});

test("Today leaves out a job that went out, is over, or was taken off the list", () => {
  const view = groupToday([queued("open"), queued("sent", { finished: "sent" }), queued("over", { finished: "over" }), queued("submitted", { status: "submitted" }),
    queued("off", { status: "cancelled" }), queued("skip", { status: "cancelled", fit_gate: { verdict: "skip", reasons: ["Security clearance: SC"] } })], NOW);
  assert.deepEqual([ids(view.apply), ids(view.stretch), view.skipped], [["open"], [], [{ reason: "Security clearance", count: 1 }]]);
});

test("Today never says Apply for an employer applied to before: the date, and Open", async () => {
  const appliedBefore = { applicationId: "prior", date: "4 Nov" };
  const jobs = [queued("before", { company: "Lightdash", appliedBefore }), queued("failed", { company: "Lightdash", status: "failed", appliedBefore }), queued("open"),
    queued("stretch", { fit_gate: { verdict: "stretch", reasons: ["Years: 3 asked"] } })];
  const view = groupToday(jobs, NOW);
  assert.deepEqual([ids(view.apply), ids(view.stretch)], [["open"], ["stretch", "before", "failed"]], "nothing to do, so it comes last");
  assert.deepEqual([view.stretch[1].appliedOn, view.stretch[0].appliedOn], ["4 Nov", undefined]);

  const { default: Today } = await withoutHeader(() => import("../src/app/today/TodayBoard.tsx"));
  const row = (list: object[]) => renderToStaticMarkup(createElement(Today, { jobs: list })).split('class="td-row"')[1].split("</li>")[0];
  const html = row([jobs[0]]);
  assert.match(html, /You applied to Lightdash on 4 Nov/);
  assert.doesNotMatch(html, /APPLY|FITS|STRETCH|td-stamp|Tailor CV|Log applied|Check the gap|td-tailor/);
  assert.match(html, /<a class="td-quiet" href="https:\/\/jobs\.lever\.co\/oakline\/0881a6eb-before"[^>]*>Open</);
  assert.equal(html.match(/<a /g)?.length, 1, "Open is the only thing to press");
  assert.doesNotMatch(html, /<button/);
  assert.match(row([jobs[2]]), /FITS[\s\S]*Tailor CV/, "the others keep their stamp and button");
});

test("the list says what is finished, and warns about an employer on every job it still offers", async t => {
  const day = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  const jobs = [queued("ready"), queued("logged"), queued("gone"), queued("own", { application_id: "own-row" }), queued("saved"), queued("other", { company: "Fernhill" }),
    queued("failed", { status: "failed" }), queued("off", { status: "cancelled" }), queued("submitted", { status: "submitted", application_id: "sent-row" })];
  const rows = [
    { id: "logged-row", status: "applied", notes: `${link}-logged`, tailor_session_id: null, company_name: "Oakline Ltd", date_applied: day },
    { id: "gone-row", status: "withdrawn", notes: `Changed my mind. ${link}-gone/apply`, tailor_session_id: null, company_name: "Birch", date_applied: day },
    { id: "own-row", status: "rejected", notes: null, tailor_session_id: "extension-own", company_name: "Birch", date_applied: day },
    { id: "saved-row", status: "saved", notes: `${link}-saved`, tailor_session_id: null, company_name: "Fernhill", date_applied: null },
  ];
  let down = false;
  const fit = jobs.map(job => ({ job_id: job.id, step: "fit_gate", ts: day, data: strong }));
  const { db } = queueDb({ apply_jobs: jobs, apply_events: fit }, asked => {
    if (asked.table !== "applications") return;
    if (asked.or?.includes("notes.like") && down) throw Error("no answer");
    return asked.or?.includes("notes.like") ? rows : rows.filter(row => row.date_applied);
  });
  const mockLib = (path: string, namedExports: Record<string, unknown>) => t.mock.module(new URL(`../src/lib/${path}.ts`, import.meta.url).href, { namedExports });
  mockLib("routeAuth", { signedIn: async () => ({ supabase: db, userId: "me" }), readJsonBody() {}, unauthorized() {}, invalidBody() {} });
  mockLib("agent/queueTailor", { confirmHeldJob() {}, releaseExpiredCvWaits() {}, remakeCv() {}, tailorNewJobs() {} });
  mockLib("readApplicationFlags", { readApplicationFlags: async () => [
    { id: "gone-row", company_name: "Birch", role: "Engineer", tailor_session_id: null, notes: `[jh:own-answer]\n${link}-gone` }] });
  const { GET } = await import("../src/app/api/agent/jobs/route.ts");
  const { NextRequest } = await import("next/server.js");
  const load = () => GET(new NextRequest("https://example.test/api/agent/jobs"));
  const answer = await (await load()).json();
  const list = answer.jobs as { id: string; finished: string | null; appliedBefore?: { date: string } }[];
  assert.equal(list.length, jobs.length, "nothing is deleted");
  assert.deepEqual(Object.fromEntries(list.map(job => [job.id, job.finished])), { ready: null, logged: "sent", gone: "over", own: "over", saved: null, other: null, failed: null, off: null, submitted: null });
  assert.deepEqual(list.filter(job => job.appliedBefore).map(job => job.id), ["ready", "saved", "failed"]);
  assert.deepEqual(answer.flaggedApplications.map((row: { id: string }) => row.id), ["gone-row"], "its job is not on Today, so the note about it is shown by itself");
  const today = groupToday(list, NOW);
  assert.deepEqual([ids(today.apply), ids(today.stretch)], [["other"], ["ready", "saved", "failed"]]);

  down = true;
  t.mock.method(console, "error", () => {});
  const without = await load();
  assert.equal(without.status, 200, "the list still opens when the tracker cannot be searched");
  assert.ok((await without.json()).jobs.every((job: { finished: string | null }) => job.finished === null));
});

const HOUR = 3600000, now = NOW.getTime();
const appliedBefore = { applicationId: "prior", date: "4 Nov" };
const review = { asks: [], consents: [], filled: [], blank: [], blocks: [] };
const listed = (more: object = {}) => ({ ...queued("a"), created_at: new Date(now - HOUR).toISOString(), tailored_cv: { stored: true, cvFileName: "CV.pdf", letterFileName: "Letter.pdf" }, ...more }) as ListedJob;
const made = { tailored_cv: null, created_at: new Date(now - 60000).toISOString() };
const old = { tailored_cv: { stored: false, old: true, cvFileName: "CV.pdf", letterFileName: "Letter.pdf" } };
const held = (...flaggedLines: string[]) => ({ status: "needs_review", cv_hold: { kind: "needs_check", flaggedLines } });
const stretch = { status: "needs_review", tailored_cv: null, fit_gate: { verdict: "stretch", reasons: ["Years: the advert asks for 3."] } };
const elsewhere = { job_url: "https://maple.wd3.myworkdayjobs.com/careers/job/1" };
const report = (status: string, more: object = {}) => ({ status: "needs_human", extension: { jobId: "a", status, review: { ...review, ...more } } });

/** Every kind of job on Apply: the list it is in, and the one thing to do next. */
const KINDS: [string, ListedJob, ReturnType<typeof groupOf>, Step | null][] = [
  ["ready", listed(), "check", "send"],
  ["its CV is not complete", listed(old), "check", "cv"],
  ["not complete, taken off the queue", listed({ ...old, status: "needs_review" }), "finish", "cv"],
  ["no CV after an hour", listed({ tailored_cv: null }), "check", "cv"],
  ["its CV is being made", listed(made), "check", null],
  ["lines to check", listed(held("Cut query time by 30%")), "finish", "cv"],
  ["waits for tomorrow", listed({ status: "needs_review", tailored_cv: null, cv_hold: { kind: "waiting" } }), "finish", null],
  ["a stretch", listed(stretch), "finish", "stretch"],
  ["applied there before", listed({ appliedBefore }), "check", "leave"],
  ["applied there before, a stretch", listed({ ...stretch, appliedBefore }), "finish", "leave"],
  ["applied there before, not complete", listed({ ...old, status: "needs_review", appliedBefore }), "finish", "leave"],
  ["a referral is on its way", listed({ applicationFlags: { referralPending: true } }), "check", null],
  ["a site we cannot fill", listed({ ...elsewhere, tailored_cv: null }), "finish", "tailor"],
  ["a site we cannot fill, with a CV", listed(elsewhere), "finish", "form"],
  ["a site we cannot fill, checked and strong", listed({ ...elsewhere, status: "needs_review", tailored_cv: null }), "finish", "tailor"],
  ["a step in the form only they can do", listed(report("needs_you", { blocks: ["Complete the security check in the form’s tab."] })), "finish", "form"],
  ["failed", listed({ status: "failed" }), "finish", "retry"],
  ["taken off the list", listed({ status: "cancelled" }), "cancelled", "retry"],
  ["being filled", listed({ status: "processing" }), "check", null],
  ["stopped on the PC worker", listed({ status: "needs_human" }), "finish", "retry"],
  ["pressed, no confirmation", listed(report("check_needed")), "finish", "sent"],
  ["pressed, no confirmation, applied there before", listed({ ...report("check_needed"), appliedBefore }), "finish", "sent"],
  ["sent", listed({ status: "submitted" }), "sent", null],
  ["sent, then rejected", listed({ status: "submitted", finished: "over" }), "sent", null],
  ["applied to on the employer’s site", listed({ finished: "sent" }), "sent", null],
  ["applied to, and taken off the list", listed({ finished: "sent", status: "cancelled" }), "sent", null],
  ["withdrawn", listed({ finished: "over" }), null, null],
  ["rejected, its CV not complete", listed({ ...old, finished: "over", status: "needs_review" }), null, null],
];

test("every job on Apply is in one list and has one next step", () => {
  for (const [name, job, group, step] of KINDS) assert.deepEqual([groupOf(job), nextStep(job, now)], [group, step], name);
});

test("the page has one orange button, on the job that is closest to sent", () => {
  const cards = [{ id: "job-1", step: "leave" as const }, { id: "job-2", step: "cv" as const }, { id: "job-3", step: "send" as const }, { id: "job-4", step: "send" as const }];
  const none = { send: false, answers: false, ask: false, all: false, cards };
  assert.equal(mainStep({ ...none, send: true, answers: true, ask: true, all: true }), "send");
  assert.equal(mainStep({ ...none, answers: true, ask: true }), "answers");
  assert.equal(mainStep({ ...none, ask: true, all: true }), "ask");
  assert.equal(mainStep({ ...none, all: true }), "all");
  assert.equal(mainStep(none), "job-3", "before a CV that has to be made first");
  assert.equal(mainStep({ ...none, cards: cards.slice(0, 2) }), "job-2");
  assert.equal(mainStep({ ...none, cards: [cards[0], { id: "job-5", step: "retry" }, { id: "job-6", step: null }] }), "paste", "leaving a job or trying a failed one again is never the orange one");
});

test("a job is named the same way everywhere on the page", () => {
  assert.equal(jobTitle(listed()), "Backend Engineer · Oakline");
  assert.equal(jobTitle({ company: "Oakline", role: null, job_url: link }), "Oakline");
  assert.equal(jobTitle({ company: null, role: null, job_url: "https://www.oakline.example/jobs/1?x=2" }), "oakline.example/jobs/1");
});

/** What a card shows: its buttons, and what is behind its "More". */
function read(html: string) {
  const [shown, more = ""] = html.split(/<details class="ad-rest">/);
  const names = (part: string) => [...part.matchAll(/<(button|a|label) [^>]*class="(ad-main|ad-setup-btn|ad-quiet)[^"]*"[^>]*>([^<]+)/g)].map(match => match[3]);
  return { buttons: names(shown), more: names(more.split("</details>")[0]), summaries: html.match(/<summary/g)?.length ?? 0, orange: html.match(/ad-main/g)?.length ?? 0 };
}
const card = async (job: ListedJob, more: object = {}) => {
  const { JobCard } = await import("../src/app/agent/JobCard.tsx");
  return renderToStaticMarkup(createElement(JobCard, { job: { ats: "lever", last_error: null, ...job } as never, step: nextStep(job, now), main: false, now, oneClick: true,
    off: false, busy: false, held: false, fieldsOpen: false, on: {} as never, ...more }));
};

test("each job card has one button and one More", async () => {
  const buttons: Record<string, string | null> = {};
  for (const [name, job, group] of KINDS) {
    if (!group || group === "sent" || job.extension) continue; // Not shown, a plain line under Sent, or on the desk.
    const seen = read(await card(job));
    assert.ok(seen.buttons.length <= 1 && seen.summaries <= 1 && !seen.orange, name + JSON.stringify(seen));
    assert.deepEqual([...seen.buttons, ...seen.more].filter((label, i, all) => all.indexOf(label) !== i), [], "nothing is there twice: " + name);
    assert.match(await card(job), group === "check" ? /data-check-job/ : /data-finish-job/, name);
    buttons[name] = seen.buttons[0] ?? null;
  }
  assert.deepEqual(buttons, { ready: "Apply now", "its CV is not complete": "Make a new CV", "not complete, taken off the queue": "Make a new CV", "no CV after an hour": "Make a new CV",
    "its CV is being made": null, "lines to check": "Use this CV (1 to tick)", "waits for tomorrow": null, "a stretch": "Go ahead anyway", "applied there before": "Take it off this list",
    "applied there before, a stretch": "Take it off this list", "applied there before, not complete": "Take it off this list", "a referral is on its way": null, "a site we cannot fill": "Open it in Tailor",
    "a site we cannot fill, with a CV": "Open the form", "a site we cannot fill, checked and strong": "Open it in Tailor", failed: "Retry", "taken off the list": "Retry", "being filled": null,
    "stopped on the PC worker": "Retry" });
});

test("an earlier application takes priority over an incomplete CV", async () => {
  const blocked = listed({ ...old, status: "needs_review", appliedBefore });
  const seen = read(await card(blocked));
  assert.deepEqual([seen.buttons, seen.more], [["Take it off this list"], ["Read the CV", "Read the letter", "Use my own CV", "Apply anyway", "Retry"]]);
  const html = await card(blocked);
  assert.match(html, /You applied to Oakline on 4 Nov\./);
  assert.doesNotMatch(html, /Make a new CV/);
  assert.match(html, /<summary>More<span class="srOnly"> for Backend Engineer · Oakline<\/span>/);
  assert.deepEqual(read(await card(listed())).more, ["Read the CV", "Read the letter", "Use my own CV", "Take it off this list"]);
  assert.deepEqual(read(await card(listed({ appliedBefore }))).more, ["Read the CV", "Read the letter", "Use my own CV", "Apply anyway"]);
  assert.deepEqual(read(await card(listed(held("Cut query time by 30%")))).more, ["Read the CV", "Read the letter", "Use my own CV", "Make a new CV", "Take it off this list"]);
  assert.deepEqual(read(await card(listed({ status: "failed", appliedBefore }))).more, ["Take it off this list"], "the server refuses Apply anyway until it is tried again");
  assert.match(await card(listed(), { main: true }), /class="ad-main"[^>]*>Apply now/);
  assert.match(await card(listed(), { oneClick: false, off: true }), /<button[^>]*disabled=""[^>]*>Fill the form/);
});

test("a job on the desk has one button too, and one with no confirmation is listed once", async () => {
  const { default: ApplyDesk } = await import("../src/app/agent/ApplyDesk.tsx");
  const none = () => {};
  const desk = (job: ListedJob, more: object = {}) => read(renderToStaticMarkup(createElement(ApplyDesk, { jobs: [job], working: {}, disabled: false, left: 5,
    onAnswer: none, onSend: none, onShow: none, onAgain: none, onDrop: none, onSent: none, onRetry: none, ...more })));
  const stopped = desk(listed(report("needs_you", { blocks: ["Complete the security check in the form’s tab."] })));
  assert.deepEqual([stopped.buttons, stopped.more, stopped.orange], [["Open the form"], ["Check it again", "I sent it myself", "Take it off this list"], 1]);
  for (const more of [{}, { appliedBefore }]) {
    const unsure = desk(listed({ ...report("check_needed"), ...more }));
    assert.deepEqual([unsure.buttons, unsure.more], [["I sent it myself"], ["Open the form", "Retry"]]);
  }
  const filled = desk(listed({ status: "dry_run_done", extension: { jobId: "a", status: "filled_dry_run", review } }));
  assert.deepEqual([filled.more, filled.orange], [["Open the form", "I sent it myself", "Take it off this list"], 1]);
  assert.equal(desk(listed({ status: "dry_run_done", extension: { jobId: "a", status: "filled_dry_run", review } }), { main: "connect" }).orange, 0, "the page keeps its one orange button");
  assert.deepEqual(desk(listed({ status: "dry_run_done", extension: { jobId: "a", status: "filled_dry_run", review }, appliedBefore })).buttons, ["Take it off this list"]);
});

test("Jobs starts empty and the top five action respects support, employer, verdict, age and cap",async()=>{
  const {JobResults,topJobs,selectionLabel}=await import("../src/app/jobs/JobResults.tsx");
  const rows=["Alder","Alder Ltd","Blue","Green","Elm","Oak","Teal","Lake","Birch","Flint","Brook"].map((company,i)=>({
    company,title:i===3?"Engineering Intern":"Engineer",url:"https://jobs.lever.co/fiction/"+i,
    board:i===2?"other":"lever",stamp:i===4?"Stretch":"Apply",older:i===5,age:"",reason:"",location:"London",
  })) as never as Parameters<typeof topJobs>[0];
  assert.deepEqual(topJobs(rows,10),[0,6,7,8,9].map(i=>rows[i].url));
  assert.deepEqual(topJobs(rows,2),[rows[0].url,rows[6].url]);
  assert.deepEqual(topJobs(rows,0),[]);
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  for (const all of [false,true]) {
    const html=renderToStaticMarkup(createElement(JobResults,{all,remaining:2,page:{rows,total:rows.length} as never}));
    assert.doesNotMatch(html,/checked=""/);
    assert.match(html,/disabled="">Select jobs/);
    if (!all) assert.match(html,/Select the top 2.*jobs-list/);
  }
  assert.equal(selectionLabel(0,true),"Select jobs");
  assert.equal(selectionLabel(1,false),"Prepare 1 application");
  assert.equal(selectionLabel(5,false),"Prepare 5 applications");
  assert.equal(selectionLabel(5,true),"Apply to 5 jobs");
});
