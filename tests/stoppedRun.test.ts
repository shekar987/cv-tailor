// JH-133: Chrome was closed, or the computer slept, while a form was being filled or sent.
// People, employers and links here are made up.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QUIET_MS, stoppedRun } from "../src/lib/agent/stoppedRun.ts";
import { groupOf, nextStep, type ListedJob } from "../src/lib/agent/applyDesk.ts";
import { queueDbFor } from "./support/queueDb.ts";
const queueDb = queueDbFor("viewer");

const minute = 60_000, now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * minute).toISOString();
const taken = (minutes: number, more: object = {}) => ({ status: "processing", claimed_at: ago(minutes), heartbeat_at: null as string | null, ...more });

test("a run counts as stopped only when no real fill can still be going on", () => {
  for (const step of ["extension_start", "send_approved"]) for (const minutes of [0, 5, 20, 29]) assert.equal(stoppedRun(taken(minutes), step, now), null, `${step}, ${minutes} minutes`);
  for (const minutes of [31, 600]) assert.equal(stoppedRun(taken(minutes), "extension_start", now), "filling");
  // The extension says nothing between taking a job and its result. Here every wait it knows runs out, on a form with 40 searched lists.
  // Drafting up to three answers on the device has no limit of its own: the other half of the time is for that, and for a slow connection.
  const waits = (file: string, find: RegExp) => [...readFileSync("extension/src/" + file, "utf8").matchAll(find)].map(match => Number(match[1]));
  const [load, answer] = waits("background.ts", /stop = Date\.now\(\) \+ (\d+)/g);
  const [upload, form, search] = waits("content-board.ts", /until\(.*, (\d+)\)/g).sort((a, b) => b - a);
  assert.deepEqual([load, answer, upload, form, search], [45000, 30000, 25000, 10000, 6000], "the waits changed: count again");
  const longest = 2 * load + form + 2 * 2 * upload + 2 * 40 * search + answer;
  assert.ok(longest < QUIET_MS / 2, `${longest / minute} minutes`);
});

test("it is known that nothing was sent only when that run could not send", () => {
  assert.equal(stoppedRun(taken(40), "extension_start", now), "filling", "a first fill never presses Submit");
  assert.equal(stoppedRun(taken(40), "extension", now), "filling", "it went on after the user's answers, and still waits for Send");
  assert.equal(stoppedRun(taken(40), "send_approved", now), "sending");
  for (const step of ["retry_checked", undefined, null]) assert.equal(stoppedRun(taken(40), step, now), "sending", "not known, so the careful way");
  assert.equal(stoppedRun(taken(40, { heartbeat_at: ago(35) }), "extension_start", now), "sending", "a PC worker may send, and does not say");
  assert.equal(stoppedRun(taken(600, { heartbeat_at: ago(1) }), "extension_start", now), null, "a worker that is alive");
  for (const status of ["queued", "needs_human", "dry_run_done", "submitted", "cancelled"]) assert.equal(stoppedRun(taken(600, { status }), "extension_start", now), null, status);
});

const files = { stored: true, source: "smart", cvFileName: "Alex_Green_Oakline_CV.pdf", letterFileName: "Letter.pdf" };
const job = (more: object = {}) => ({ id: "job", status: "processing", company: "Oakline", role: "Backend Engineer", job_url: "https://jobs.lever.co/oakline/0881a6eb", ats: "lever",
  created_at: ago(600), last_error: null, tailored_cv: files, ...more }) as unknown as ListedJob;
const draw = async (item: ListedJob, byHand: boolean, more: object = {}) => {
  const { JobCard } = await import("../src/app/agent/JobCard.tsx");
  const html = renderToStaticMarkup(createElement(JobCard, { job: item as never, step: nextStep(item, now, byHand), main: false, now, oneClick: false, off: false, busy: false, held: false, fieldsOpen: false, on: {} as never, ...more }));
  const [shown, rest = ""] = html.split('<details class="ad-rest">');
  const names = (part: string) => [...part.matchAll(/<(?:button|a|label) [^>]*class="(?:ad-main|ad-setup-btn|ad-quiet)[^"]*"[^>]*>([^<]+)/g)].map(match => match[1]);
  return { shown, buttons: names(shown), more: names(rest), lines: shown.match(/<p /g)?.length ?? 0 };
};

test("nothing was sent: one line, and the next step the job had before", async () => {
  const stopped = job({ stopped: "filling" });
  const said = /Chrome on your computer stopped before this form was ready\. We sent nothing\./;
  assert.deepEqual([nextStep(stopped, now), nextStep(stopped, now, true), groupOf(stopped), groupOf(stopped, true)], ["send", "by_hand", "check", "check"]);
  const chrome = await draw(stopped, false);
  assert.match(chrome.shown, said);
  assert.deepEqual([chrome.buttons, chrome.more, chrome.lines], [["Fill the form"], ["Read the CV", "Read the letter", "Use my own CV", "Take it off this list"], 1]);
  assert.deepEqual((await draw(stopped, false, { oneClick: true })).buttons, ["Apply now"]);
  const phone = await draw(stopped, true);
  assert.match(phone.shown, said);
  assert.deepEqual(phone.buttons, ["Open the form", "Download CV", "Copy letter", "I applied"]);
  // What has to be put right first is still first.
  assert.deepEqual((await draw(job({ stopped: "filling", tailored_cv: { ...files, stored: false, old: true } }), false)).buttons, ["Make a new CV"]);
  assert.deepEqual((await draw(job({ stopped: "filling", appliedBefore: { applicationId: "a", date: "4 Nov" } }), false)).buttons, ["Take it off this list"]);
});

test("it may have been sent: the email comes first, and nothing here starts again by itself", async () => {
  const stopped = job({ stopped: "sending" });
  for (const byHand of [false, true]) {
    assert.deepEqual([nextStep(stopped, now, byHand), groupOf(stopped, byHand)], ["retry", "finish"]);
    const card = await draw(stopped, byHand, { oneClick: true });
    assert.match(card.shown, /Chrome on your computer stopped\. This form may have been sent, so check your email first\./);
    assert.deepEqual([card.buttons, card.more, card.lines], [["Retry"], ["It was sent"], 1]);
  }
});

test("why a CV waits is said in a few words, and how long a new one takes when it is being made", async () => {
  const { HeldCv } = await import("../src/app/agent/HeldCv.tsx");
  const none = () => {}, held = (more: object) => renderToStaticMarkup(createElement(HeldCv, { jobId: "a", lines: [], old: false, letter: false, busy: false, onAccept: none, onRemake: none, onOwn: none, ...more }))
    .replace(/<details[\s\S]*<\/details>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(held({ old: true }), "This CV is not complete. Make a new CV");
  assert.equal(held({ none: true }), "This job has no CV yet. Make a new CV");
  assert.equal(held({ unchecked: true }), "Some lines in this CV still need your check. Make a new CV");
  assert.equal(held({ lines: ["Fix first: It says Python 4"] }), "This has to be put right first. It says Python 4 Make a new CV");
  assert.equal(held({ old: true, busy: true }), "This CV is not complete. A new one takes about a minute. Making the CV…");
  assert.doesNotMatch(held({ lines: ["Cut query time"], busy: true }), /a minute/, "ticking its lines takes no time");
  const site = await draw(job({ status: "queued", job_url: "https://maple.wd3.myworkdayjobs.com/careers/job/1", tailored_cv: null }), false);
  assert.match(site.shown, /We cannot fill forms on this site yet\. Make your CV in Tailor, then send the form yourself\./);
});

test("Today says who fills the forms in this browser", async () => {
  // The header needs a running app, and only a real browser says what it is.
  const stand: Record<string, string> = { "@/components/ui/AppHeader": "export default ()=>null", "@/components/useBrowser": "export const useBrowser=()=>globalThis.testBrowser" };
  const { registerHooks } = nodeModule as unknown as { registerHooks(hooks: { resolve(id: string, context: unknown, next: (id: string, context: unknown) => unknown): unknown }): { deregister(): void } };
  const hooks = registerHooks({ resolve: (id, context, next) => stand[id] ? { url: "data:text/javascript," + encodeURIComponent(stand[id]), shortCircuit: true } : next(id, context) });
  const { default: TodayBoard } = await import("../src/app/today/TodayBoard.tsx").finally(() => hooks.deregister());
  const said = (from?: string) => { (globalThis as { testBrowser?: string }).testBrowser = from; return /Before anything is sent<\/h2><p>([^<]+)/.exec(renderToStaticMarkup(createElement(TodayBoard, { jobs: [] })))?.[1]; };
  for (const from of [undefined, "chrome"]) assert.equal(said(from), "We fill the forms in your own Chrome. Nothing goes without your press.");
  assert.equal(said("phone"), "On a phone you send each form yourself.");
  assert.equal(said("computer"), "We fill forms only in Chrome or Edge. Here you send each form yourself.");
});

test("a job that is being filled has no button", async () => {
  const card = await draw(job({ stopped: null }), false);
  assert.deepEqual([card.buttons, card.more], [[], []]);
  assert.match(card.shown, />Filling</);
});

let db: ReturnType<typeof queueDb>["db"];
const mockLib = (path: string, namedExports: Record<string, unknown>) => mock.module(new URL(`../src/lib/${path}.ts`, import.meta.url).href, { namedExports });
mockLib("routeAuth", { signedIn: async () => ({ userId: "viewer", supabase: db }), unauthorized: () => new Response(null, { status: 401 }),
  readJsonBody: (request: Request) => request.json(), invalidBody: () => new Response(null, { status: 400 }) });
mockLib("agent/queueTailor", { confirmHeldJob() {}, releaseExpiredCvWaits() {}, remakeCv() {}, tailorNewJobs() {} });
const request = async (path: string, method: string, body?: object) => {
  const { NextRequest } = await import("next/server.js");
  return new NextRequest("https://jobhuntz.app" + path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
};
const event = (step: string, minutes: number, data: object = {}, job_id = "job") => ({ job_id, step, ts: ago(minutes), data });
const made = (job_id = "job") => event("tailored_cv", 700, { cvPath: `viewer/${job_id}/cv.pdf`, cvFileName: "cv.pdf", whole: true }, job_id);
const row = (minutes: number, more: object = {}) => ({ id: "job", company: "Oakline", role: "Backend Engineer", job_url: "https://jobs.lever.co/oakline/0881a6eb", ats: "lever", created_at: ago(700),
  confirmation_url: null, application_id: null as string | null, claimed_by: "chrome" as string | null, ...taken(minutes), ...more });
const SENDING = (minutes: number) => [event("send_approved", minutes, { approved: true }), event("extension", minutes + 1, { status: "filled_dry_run" }), event("extension_start", minutes + 2), made()];

test("the list says which runs have stopped, and how", async () => {
  const jobs = ["live", "filling", "sending", "worker", "ready"].map(id => row(id === "live" ? 12 : 45, { id, job_url: "https://jobs.lever.co/oakline/" + id,
    ...(id === "worker" ? { heartbeat_at: ago(40) } : id === "ready" ? { status: "queued" } : {}) }));
  ({ db } = queueDb({ apply_jobs: jobs, applications: [], apply_events: [event("extension_start", 12, {}, "live"), event("extension_start", 45, {}, "filling"), event("send_approved", 45, {}, "sending"),
    event("extension", 46, {}, "sending"), event("extension_start", 47, {}, "sending"), event("claimed", 45, {}, "worker"), ...jobs.map(item => made(item.id))] }));
  const { GET } = await import("../src/app/api/agent/jobs/route.ts");
  const list = (await (await GET(await request("/api/agent/jobs", "GET"))).json()).jobs as { id: string; stopped: string | null }[];
  assert.deepEqual(Object.fromEntries(list.map(item => [item.id, item.stopped])), { live: null, filling: "filling", sending: "sending", worker: "sending", ready: null });
});

test("a run that could not send goes back on the queue without a question, and only after the wait", async () => {
  const { PATCH } = await import("../src/app/api/agent/jobs/route.ts");
  const retry = async (item: ReturnType<typeof row>, events: object[], body: object = {}) => {
    const tables = queueDb({ apply_jobs: [item], apply_events: events as Record<string, unknown>[], applications: [] });
    db = tables.db;
    const answer = await PATCH(await request("/api/agent/jobs", "PATCH", { id: "job", action: "retry", ...body }));
    return { status: answer.status, error: (await answer.json()).error, ...tables, steps: tables.written.filter(item => item.table === "apply_events").flatMap(item => item.insert!.map(made => made.step)) };
  };
  const live = row(10);
  for (const body of [{}, { checked: true }]) assert.equal((await retry(live, [event("extension_start", 10), made()], body)).status, 409);
  assert.equal(live.status, "processing", "a form that is being filled is left alone");

  const stopped = row(31), claimed = stopped.claimed_at;
  const done = await retry(stopped, [event("extension_start", 31), event("one_click", 32), made()]);
  assert.deepEqual([done.status, stopped.status, stopped.claimed_at, stopped.claimed_by], [200, "queued", null, null]);
  assert.deepEqual(done.steps, ["one_click_off", "run_stopped"], "an old press never counts, and nobody is said to have checked an email");
  const update = done.written.find(item => item.table === "apply_jobs")!;
  assert.deepEqual([update.eq!.status, update.eq!.claimed_at], ["processing", claimed], "only if nothing was heard in between");

  const sent = row(31);
  const first = await retry(sent, SENDING(31));
  assert.deepEqual([first.status, first.error, sent.status], [409, "Check your email before retrying", "processing"]);
  const checked = await retry(sent, SENDING(31), { checked: true });
  assert.deepEqual([checked.status, sent.status, checked.steps], [200, "queued", ["retry_checked"]]);
});

test("It was sent: kept with the day it went out, and never for a form that is being filled", async () => {
  const { POST } = await import("../src/app/api/agent/extension/route.ts");
  const sent = async (item: ReturnType<typeof row>, events: object[]) => {
    const tables = queueDb({ apply_jobs: [item], apply_events: events as Record<string, unknown>[], applications: [] });
    db = tables.db;
    return { status: (await POST(await request("/api/agent/extension", "POST", { jobId: "job", action: "sent" }))).status, written: tables.written };
  };
  const live = row(5);
  assert.equal((await sent(live, SENDING(5))).status, 409);
  assert.equal(live.status, "processing");
  const old = row(3 * 24 * 60);
  const kept = await sent(old, SENDING(3 * 24 * 60));
  assert.deepEqual([kept.status, old.status], [200, "submitted"]);
  const [application] = kept.written.filter(item => item.table === "applications" && item.insert).flatMap(item => item.insert!);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(old.claimed_at!));
  assert.deepEqual([application.status, application.date_applied], ["applied", day]);
  assert.match(String(application.notes), /You told us that this was sent\./);
  assert.doesNotMatch(String(application.notes), /yourself/);
});

test("a run that wakes up late sends nothing by itself, and the employer's thanks still counts", async () => {
  const { POST } = await import("../src/app/api/agent/extension/route.ts");
  const { NextRequest } = await import("next/server.js");
  const device = { id: "chrome", token_hash: createHash("sha256").update("made-up").digest("hex"), created_at: ago(120), revoked: false };
  const report = async (item: ReturnType<typeof row>, events: object[], result: object) => {
    const tables = queueDb({ apply_jobs: [item], apply_events: events as Record<string, unknown>[], applications: [], agent_devices: [device] });
    db = tables.db;
    const answer = await POST(new NextRequest("https://jobhuntz.app/api/agent/extension", { method: "POST", headers: { "x-jh-device": "made-up" },
      body: JSON.stringify({ jobId: "job", deviceId: "chrome", action: "report", result: { jobId: "job", ...result } }) }));
    return { status: answer.status, steps: tables.written.filter(one => one.table === "apply_events").flatMap(one => one.insert!.map(made => made.step)),
      logged: tables.written.filter(one => one.table === "applications" && one.insert).length };
  };
  const filled = { status: "filled_dry_run", review: { asks: [], blank: [], blocks: [], sources: true, filled: [], consents: [] } };
  // The lid was closed for 40 minutes. Meanwhile Apply offered the form on the phone.
  const late = row(40);
  const woke = await report(late, [event("one_click", 41), event("extension_start", 40), made()], filled);
  assert.deepEqual([woke.status, late.status, woke.steps], [200, "dry_run_done", ["one_click_off", "extension"]], "it waits for a new press");
  const quick = await report(row(3), [event("one_click", 4), event("extension_start", 3), made()], filled);
  assert.deepEqual([quick.status, quick.steps], [200, ["extension"]], "a normal run keeps its press");

  // They pressed Retry, and then the first run tells us that it had gone out.
  const thanks = { status: "submitted", proofText: "Thank you for applying", proofUrl: "https://jobs.lever.co/oakline/0881a6eb/thanks" };
  const again = row(0, { status: "queued", claimed_by: null, claimed_at: null });
  const known = await report(again, [event("retry_checked", 5), ...SENDING(45)], thanks);
  assert.deepEqual([known.status, again.status, known.logged], [200, "submitted", 1], "not offered again");
  const told = row(0, { status: "submitted", application_id:"manual", confirmation_url:null });
  assert.equal((await report(told, SENDING(45), thanks)).status,200);
  assert.equal(told.confirmation_url,thanks.proofUrl,"a late employer confirmation rules out undo");
  const other = row(0, { status: "queued", claimed_by: null, claimed_at: null });
  assert.equal((await report(other, [event("retry_checked", 5), ...SENDING(45)], filled)).status, 409, "a filled form of an old run is not news");
  assert.equal(other.status, "queued");
});

test("Sent says on which day, where that is known", async () => {
  const at = (id: string, more: object = {}) => row(0, { id, status: "submitted", claimed_at: null, job_url: "https://jobs.lever.co/oakline/" + id, ...more });
  const jobs = [at("tracked", { application_id: "tracked-row" }), at("by-hand"), at("unknown"), at("proof", { confirmation_url: "https://jobs.lever.co/thanks" }), at("elsewhere", { status: "queued" }), at("undated", { application_id: "undated-row" })];
  const rows = [{ id: "tracked-row", status: "interview", notes: null, date_applied: "2026-11-04" }, { id: "link-row", status: "applied", notes: "https://jobs.lever.co/oakline/elsewhere/apply", date_applied: "2026-12-01" },
    { id: "undated-row", status: "applied", notes: null, date_applied: null }];
  ({ db } = queueDb({ apply_jobs: jobs, apply_events: [{ job_id: "by-hand", step: "sent_by_user", ts: "2026-11-30T23:30:00Z", data: {} }, ...jobs.map(item => made(item.id))] }, asked => asked.table === "applications" ? rows : undefined));
  const { GET } = await import("../src/app/api/agent/jobs/route.ts");
  const list = (await (await GET(await request("/api/agent/jobs", "GET"))).json()).jobs as { id: string; sent_on: string | null }[];
  assert.deepEqual(Object.fromEntries(list.map(item => [item.id, item.sent_on])), { tracked: "4 Nov", "by-hand": "30 Nov", unknown: null, proof: null, elsewhere: "1 Dec", undated: null });

  // How long it took is said only for a form that we saw go out. The time of the filling is not the time of the sending.
  const press = (id: string, status: string) => [{ job_id: id, step: "extension", ts: "2026-11-30T10:00:40Z", data: { status } }, { job_id: id, step: "one_click", ts: "2026-11-30T10:00:00Z", data: {} }];
  ({ db } = queueDb({ apply_jobs: [at("seen", { confirmation_url: "https://jobs.lever.co/thanks" }), at("told")], applications: [], apply_events: [{ job_id: "told", step: "sent_by_user", ts: "2026-11-30T18:00:00Z", data: {} },
    ...press("seen", "submitted"), ...press("told", "filled_dry_run")] }));
  const took = (await (await GET(await request("/api/agent/jobs", "GET"))).json()).jobs as { id: string; took: string | null; sent_on: string | null }[];
  assert.deepEqual(took.map(item => [item.id, item.took, item.sent_on]), [["seen", "40 s", null], ["told", null, "30 Nov"]]);

  const { SentJob } = await import("../src/app/agent/SentJob.tsx");
  const line = (more: object) => renderToStaticMarkup(createElement(SentJob, { job: job({ status: "submitted", confirmation_url: null, ...more }) as never })).replace(/<[^>]+>/g, "|").split("|").filter(Boolean);
  assert.deepEqual(line({ sent_on: "4 Nov" }), ["Backend Engineer · Oakline", "Sent on 4 Nov."]);
  assert.deepEqual(line({ sent_on: null }), ["Backend Engineer · Oakline"]);
  assert.deepEqual(line({ confirmation_url: "https://jobs.lever.co/thanks", took: "40 s", sent_on: "4 Nov" }), ["Backend Engineer · Oakline", "View confirmation", "Sent 40 s after you pressed Apply."]);
});

test("It was sent then Undo restores the email warning for a stopped send",async()=>{
  const item=row(45);
  const tables=queueDb({apply_jobs:[item],applications:[],apply_events:SENDING(45)},undefined,true);
  db=tables.db;
  const {POST}=await import("../src/app/api/agent/extension/route.ts");
  const {GET}=await import("../src/app/api/agent/jobs/route.ts");
  for(const action of ["sent","undo_sent"])
    assert.equal((await POST(await request("/api/agent/extension","POST",{jobId:"job",action}))).status,200);
  const [back]=(await (await GET(await request("/api/agent/jobs","GET"))).json()).jobs;
  assert.equal(back.stopped,"sending");
  assert.equal(back.by_hand,true);
  assert.match((await draw(back,false)).shown,/check your email first/);
});
