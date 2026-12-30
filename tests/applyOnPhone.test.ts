import {createHash} from "node:crypto";
import { readFileSync } from "node:fs";
// JH-128: where no extension can run, Apply gives the user the form, the CV and the letter.
// People, employers and links here are made up. The browser names are real ones.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groupOf, mainStep, nextStep, type ListedJob, type Step } from "../src/lib/agent/applyDesk.ts";
import { byHandLine, canUseExtension, onPhone } from "../src/lib/agent/canUseExtension.ts";
import { trackedAs } from "../src/lib/agent/recentApplications.ts";
import { logAppliedBody } from "../src/lib/todayView.ts";
import { queueDbFor } from "./support/queueDb.ts";
const queueDb = queueDbFor("viewer");

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const finger = { touch: 5, finger: true };

test("the extension runs in Chrome, Edge, Brave and Opera on a computer, and nowhere else", () => {
  const can: Record<string, [string, object?]> = {
    "Chrome or Brave on Windows": [WINDOWS],
    "Chrome on a Windows laptop with a touch screen": [WINDOWS, { touch: 10, finger: false }],
    "Edge on Windows": [WINDOWS + " Edg/143.0.0.0"],
    "Opera on Windows": [WINDOWS + " OPR/126.0.0.0"],
    "Chrome on a Mac": ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"],
    "Chrome on Linux": [LINUX],
    "a Chromebook used as a tablet": ["Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36", { touch: 10, finger: true }],
  };
  const phones: Record<string, [string, object?]> = {
    "Pixel": ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", finger],
    "older Pixel": ["Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36"],
    "Samsung Internet": ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36"],
    "Edge on Android": ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 EdgA/143.0.0.0"],
    "Android tablet": ["Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"],
    "Android asking for the desktop site": [LINUX, finger],
    "Firefox on Android": ["Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0"],
    "iPhone": ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1", finger],
    "Chrome on iPhone": ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1"],
    "a link opened inside the LinkedIn app": ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.31.1234"],
    "iPad, which says it is a Mac": [MAC_SAFARI, finger],
    "Chrome on iPad": ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143 Version/11.1.1 Safari/605.1.15", finger],
    "older iPad": ["Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1"],
  };
  const others: Record<string, [string, object?]> = {
    "Safari on a Mac": [MAC_SAFARI, { touch: 0, finger: false }],
    "Firefox on Windows": ["Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0"],
    "Firefox on a Mac": ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0"],
    "Firefox on Linux": ["Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0"],
  };
  for (const [name, [agent, hints]] of Object.entries(can)) assert.deepEqual([canUseExtension(agent, hints), onPhone(agent, hints)], [true, false], name);
  for (const [name, [agent, hints]] of Object.entries(phones)) assert.deepEqual([canUseExtension(agent, hints), onPhone(agent, hints)], [false, true], name);
  for (const [name, [agent, hints]] of Object.entries(others)) assert.deepEqual([canUseExtension(agent, hints), onPhone(agent, hints)], [false, false], name);
});

test("one line says who sends the form, and promises files only when there are some", () => {
  assert.equal(byHandLine(true, true), "On a phone you send each form yourself. Your CV and letter are ready for it.");
  assert.equal(byHandLine(true, false), "On a phone you send each form yourself.");
  // JH-133: shorter. With a job that is ready, its buttons say the rest.
  assert.equal(byHandLine(false, true), "We fill forms only in Chrome or Edge.");
  assert.equal(byHandLine(false, false), "We fill forms only in Chrome or Edge. Here you send each form yourself.");
});

const now = Date.parse("2026-12-28T12:00:00Z");
const files = { stored: true, source: "smart", cvFileName: "Alex_Green_Oakline_CV.pdf", letterFileName: "Alex_Green_Oakline_Letter.pdf" };
const job = (more: object = {}) => ({ id: "a b", status: "queued", company: "Oakline", role: "Backend Engineer", job_url: "https://jobs.lever.co/oakline/0881a6eb?lever-source=x", ats: "lever",
  created_at: "2026-12-28T10:00:00Z", last_error: null, tailored_cv: files, ...more }) as unknown as ListedJob;
const review = { asks: [], consents: [], filled: [], blank: [], blocks: [] };
const old = { tailored_cv: { ...files, stored: false, old: true } };
const lines = { status: "needs_review", cv_hold: { kind: "needs_check", flaggedLines: ["Cut query time by 30%"] } };
const appliedBefore = { applicationId: "prior", date: "4 Nov" };

/** Each kind of job: its next step in Chrome on a computer, and where the user sends it. */
const KINDS: [string, ListedJob, Step | null, Step | null][] = [
  ["ready", job(), "send", "by_hand"],
  ["filled in Chrome at home", job({ status: "dry_run_done", extension: { jobId: "a", status: "filled_dry_run", review } }), null, "by_hand"],
  ["its form has a question", job({ status: "needs_human", extension: { jobId: "a", status: "needs_you", review: { ...review, asks: [{ label: "Can you drive?" }] } } }), null, "by_hand"],
  ["its form has a security check", job({ status: "needs_human", extension: { jobId: "a", status: "needs_you", review: { ...review, blocks: ["Complete the security check."] } } }), "form", "by_hand"],
  ["on a site we never fill", job({ job_url: "https://maple.wd3.myworkdayjobs.com/careers/job/1" }), "form", "by_hand"],
  ["pressed, no confirmation", job({ status: "needs_human", extension: { jobId: "a", status: "check_needed" } }), "sent", "sent"],
  ["stopped by the PC worker, perhaps after it pressed Submit", job({ status: "needs_human", last_event: { step: "submit_unconfirmed" } }), "retry", "retry"],
  ["its CV is not complete", job(old), "cv", "cv"],
  ["its CV has lines to check", job(lines), "cv", "cv"],
  ["back on the queue with lines nobody ticked", job({ tailored_cv: { ...files, unchecked: true } }), "send", "cv"],
  ["no CV", job({ tailored_cv: null }), "cv", "cv"],
  ["applied there before", job({ appliedBefore }), "leave", "leave"],
  ["a referral is on its way", job({ applicationFlags: { referralPending: true } }), null, null],
  ["finished", job({ finished: "sent" }), null, null],
  ["failed", job({ status: "failed" }), "retry", "retry"],
  ["no CV, on a site we never fill", job({ tailored_cv: null, job_url: "https://maple.wd3.myworkdayjobs.com/careers/job/1" }), "tailor", "tailor"],
];

test("where no extension can run, a job with a complete CV is sent by hand. In Chrome nothing changes", () => {
  for (const [name, item, chrome, hand] of KINDS) {
    assert.deepEqual([nextStep(item, now), nextStep(item, now, true)], [chrome, hand], name);
    if (hand === "by_hand") assert.equal(groupOf(item, true), "check", name);
    else assert.equal(groupOf(item, true), groupOf(item), name);
  }
  const cards = [{ id: "one", step: "cv" as const }, { id: "two", step: "by_hand" as const }, { id: "three", step: "by_hand" as const }];
  assert.equal(mainStep({ send: false, answers: false, ask: false, all: false, cards }), "two", "one orange button here too");
});

const draw = async (item: ListedJob, byHand: boolean, more: object = {}) => {
  const { JobCard } = await import("../src/app/agent/JobCard.tsx");
  return renderToStaticMarkup(createElement(JobCard, { job: item as never, step: nextStep(item, now, byHand), main: true, now, oneClick: false, off: false, busy: false, held: false, fieldsOpen: false, on: {} as never, ...more }));
};
const labels = (html: string) => [...html.matchAll(/<(?:button|a|label) [^>]*class="(?:ad-main|ad-setup-btn|ad-quiet)[^"]*"[^>]*>([^<]+)/g)].map(match => match[1]);

test("a ready job on a phone: open the form, and three things under it that are always there", async () => {
  const html = await draw(job(), true);
  const [shown, more] = html.split('<details class="ad-rest">');
  assert.deepEqual(labels(shown), ["Open the form", "Download CV", "Copy letter", "I applied"]);
  assert.deepEqual(labels(more), ["Read the CV", "Read the letter", "Use my own CV", "Take it off this list"]);
  assert.equal(html.match(/ad-main/g)?.length, 1);
  assert.match(shown, /<a class="ad-main" href="https:\/\/jobs\.lever\.co\/oakline\/0881a6eb\/apply\?lever-source=x" target="_blank" rel="noopener noreferrer">Open the form/, "the form itself, in a new tab");
  assert.match(shown, /<a class="ad-quiet" href="\/api\/agent\/cv\?job=a%20b&amp;doc=cv" download="Alex_Green_Oakline_CV\.pdf">Download CV/);
  assert.match(await draw(job(), true, { main: false }), /<a class="ad-setup-btn"[^>]*>Open the form/);
  const alone = await draw(job({ tailored_cv: { ...files, letterFileName: null, source: "own" } }), true);
  assert.deepEqual(labels(alone.split("<details")[0]), ["Open the form", "Download CV", "I applied"], "no letter, so nothing to copy");
  assert.match(alone, /Your own CV goes with this one: Alex_Green_Oakline_CV\.pdf/);
  const other = await draw(job({ job_url: "https://maple.wd3.myworkdayjobs.com/careers/job/1" }), true);
  assert.match(other, /href="https:\/\/maple\.wd3\.myworkdayjobs\.com\/careers\/job\/1" target="_blank"/);
  assert.doesNotMatch(other, /We cannot fill/, "nobody fills a form for them on a phone");
});

test("a CV that is held or not complete is never offered as a download: its reason and its button are there instead", async () => {
  for (const [name, item, , hand] of KINDS) {
    const html = await draw(item, true);
    assert.equal(/Download CV|download=/.test(html), hand === "by_hand", name);
    if (hand !== "by_hand") assert.doesNotMatch(html, /Copy letter|I applied/, name);
  }
  assert.match(await draw(job(old), true), /is not complete[\s\S]*Make a new CV/);
  assert.match(await draw(job(lines), true), /Check this line against your main CV[\s\S]*Use this CV \(1 to tick\)/);
  assert.match(await draw(job({ tailored_cv: { ...files, unchecked: true } }), true), /Some lines in this CV still need your check\.[\s\S]*class="ad-main"[^>]*>Make a new CV/);
});

test("in Chrome on a computer the card offers none of this", async () => {
  for (const [name, item] of KINDS) if (!item.extension) assert.doesNotMatch(await draw(item, false), /Download CV|Copy letter|I applied/, name);
});

test("Jobs says Prepare, and does not talk about one click, where nothing can be sent", async () => {
  const { JobResults, selectionLabel } = await import("../src/app/jobs/JobResults.tsx");
  const card = (n: number) => ({ title: "Junior Engineer " + n, company: "Employer " + "abcde"[n], url: "https://job-boards.greenhouse.io/oakline/jobs/" + n, location: "London", board: "greenhouse", stamp: "Apply", reason: "", sponsor: null, age: "Posted 2 days ago" });
  const show = (count: number, more: object) => renderToStaticMarkup(createElement(JobResults, { page: { rows: Array.from({ length: count }, (_, i) => card(i)), total: count } as never, all: false, remaining: 5, ...more }));
  assert.match(show(1, { oneClick: true, byHand: true }), />Select the top 1</);
  const five = show(5, { oneClick: true, byHand: true });
  assert.match(five, />Select the top 5</);
  assert.equal(selectionLabel(5,false),"Prepare 5 applications");
  assert.match(five, /You send each form yourself\./);
  assert.doesNotMatch(five, /one click|Applying needs Chrome|we fill and send/);
  const chrome = show(5, { oneClick: true });
  assert.match(chrome, />Select jobs<[\s\S]*Apply in one click is on\. In Chrome with our extension we fill and send each form\. Without it, you send each one yourself\./);
  // JH-140: a narrow Chrome window is not a phone. The browser decides what is said here, never the width.
  for (const said of [chrome, five]) assert.doesNotMatch(said, /needs Chrome|on a computer|finish later/);
});

/** Who is signed in to the routes below, and what their database holds. Mocked once: the routes keep the first one they load. */
let db: ReturnType<typeof queueDb>["db"];
const mockLib = (path: string, namedExports: Record<string, unknown>) => mock.module(new URL(`../src/lib/${path}.ts`, import.meta.url).href, { namedExports });
mockLib("routeAuth", { signedIn: async () => ({ userId: "viewer", supabase: db }), unauthorized: () => new Response(null, { status: 401 }),
  readJsonBody: (request: Request) => request.json(), invalidBody: () => new Response(null, { status: 400 }) });
mockLib("agent/queueTailor", { confirmHeldJob() {}, releaseExpiredCvWaits() {}, remakeCv() {}, tailorNewJobs() {} });
const link = "https://jobs.lever.co/oakline/0881a6eb";

test("I applied keeps a ready job as sent, with one application, and nothing goes to an employer", async () => {
  const row = { id: "job", company: "Oakline", role: "Backend Engineer", job_url: link, status: "queued", application_id: null as string | null };
  const events = [{ job_id: "job", step: "tailored_cv", ts: "1", data: { cvPath: "viewer/job/cv.pdf", cvFileName: "cv.pdf", whole: true } }];
  const { db: rows, written } = queueDb({ apply_jobs: [row], apply_events: events, applications: [] });
  db = rows;
  const { POST } = await import("../src/app/api/agent/extension/route.ts");
  const { NextRequest } = await import("next/server.js");
  const sent = async () => (await POST(new NextRequest("https://jobhuntz.app/api/agent/extension", { method: "POST", body: JSON.stringify({ jobId: "job", action: "sent" }) }))).status;

  // A job that is being filled, or whose CV waits for a check, is not one the user can have sent from here.
  for (const status of ["needs_review", "processing", "claimed", "cancelled", "failed", "submitted"]) {
    row.status = status;
    assert.equal(await sent(), 409, status);
  }
  assert.equal(written.length, 0);

  row.status = "queued";
  assert.equal(await sent(), 200);
  assert.deepEqual([row.status, row.application_id], ["submitted", "new-applications"]);
  const made = written.filter(item => item.table === "applications" && item.insert).flatMap(item => item.insert!);
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].status, made[0].company_name, made[0].cv_reference, made[0].tailor_session_id], ["applied", "Oakline", "cv.pdf", "extension-job"]);
  assert.match(String(made[0].notes), /https:\/\/jobs\.lever\.co\/oakline\/0881a6eb\nYou sent this yourself\./);
  assert.deepEqual(written.filter(item => item.table === "apply_events").flatMap(item => item.insert!.map(event => event.step)), ["sent_by_user"], "no press, and nothing approved");
  assert.equal(await sent(), 409, "a second tap changes nothing");
});

test("a job on a site we never fill is logged with its link, so it moves to Sent too", () => {
  const url = "https://maple.wd3.myworkdayjobs.com/careers/job/London/Engineer_R1?source=x";
  const { status, notes } = logAppliedBody({ jobUrl: url, company: "Maple", title: "Engineer" });
  const finished = trackedAs({ job_url: url }, [{ id: "row", status, notes: notes ?? null }]);
  assert.equal(finished, "sent");
  assert.equal(groupOf(job({ job_url: url, finished }), true), "sent");
});

test("the list tells the page when a CV has lines that nobody ticked", async () => {
  const cv = (flaggedLines: string[]) => ({ cvPath: "me/a/cv.pdf", cvFileName: "cv.pdf", whole: true, flaggedLines });
  const jobs = ["plain", "waiting", "ticked", "newer"].map(id => ({ id, status: "queued", company: null, role: "Dev", job_url: link + id }));
  const event = (job_id: string, step: string, data: object = {}) => ({ job_id, step, ts: "2026-12-27T18:00:00Z", data });
  // Newest first, as the route reads them.
  const events = [event("plain", "tailored_cv", cv([])), event("waiting", "honesty_hold"), event("waiting", "tailored_cv", cv(["A line"])),
    event("ticked", "cv_accepted"), event("ticked", "honesty_hold"), event("ticked", "tailored_cv", cv(["A line"])),
    event("newer", "tailored_cv", cv(["Another line"])), event("newer", "cv_accepted"), event("newer", "tailored_cv", cv(["A line"]))];
  ({ db } = queueDb({ apply_jobs: jobs, apply_events: events, applications: [] }));
  const { GET } = await import("../src/app/api/agent/jobs/route.ts");
  const { NextRequest } = await import("next/server.js");
  const list = (await (await GET(new NextRequest("https://example.test/api/agent/jobs"))).json()).jobs as { id: string; tailored_cv: { unchecked: boolean; stored: boolean } }[];
  assert.deepEqual(Object.fromEntries(list.map(row => [row.id, row.tailored_cv.unchecked])), { plain: false, waiting: true, ticked: false, newer: true });
});

test("Chrome without a connection has the same ready card as a phone, connected Chrome can fill", async () => {
  const {connectionMode} = await import("../src/lib/agent/canUseExtension.ts");
  const useHandMode = (connected:boolean) => connectionMode("chrome",connected,!connected,false)==="manual";
  assert.equal(nextStep(job(),now,useHandMode(false)), "by_hand");
  assert.equal(nextStep(job(),now,useHandMode(true)), "send");
  const html = await draw(job(),useHandMode(false));
  assert.match(html,/Open the form.*Download CV.*Copy letter.*I applied/);
  assert.doesNotMatch(html,/Developer mode|Connect Chrome|Fill the form/);
});

test("after sleep a job opened by hand cannot be picked up when Chrome connects", async () => {
  const row = {id:"job",status:"queued",job_url:link,company:null,role:"Writer"};
  const events = [{job_id:"job",step:"tailored_cv",data:{cvPath:"viewer/job/cv.pdf",cvFileName:"CV.pdf",whole:true}}];
  ({db}=queueDb({apply_jobs:[row],apply_events:events,applications:[]}));
  const {POST} = await import("../src/app/api/agent/extension/route.ts");
  const {GET} = await import("../src/app/api/agent/jobs/route.ts");
  const {NextRequest} = await import("next/server.js");
  const post = (action:string)=>POST(new NextRequest("https://example.test/api/agent/extension",{method:"POST",body:JSON.stringify({jobId:"job",action})}));
  assert.equal((await post("by_hand")).status,200);
  const [reloaded] = (await (await GET(new NextRequest("https://example.test/api/agent/jobs"))).json()).jobs;
  const {readyJobs} = await import("../src/lib/agent/oneClick.ts");
  assert.equal(nextStep(reloaded,now,false),"by_hand");
  assert.deepEqual(readyJobs([reloaded]),[]);
  for (const action of ["prepare","claim","active","file","one_click"]) {
    const result = await post(action);
    assert.equal(result.status,409,action);
    assert.match((await result.json()).error,/by hand/);
  }
});

test("My answers keeps each form's own words, including visa answers, and never substitutes a draft", async () => {
  const {manualAnswers} = await import("../src/lib/agent/manualAnswers.ts");
  const asks = [{label:"Expected salary"},{label:"Do you require visa sponsorship?"},{label:"Why here?",draft:"Made up"},{label:"Do you have the right to work in the UK?"}];
  const saved = {"do you require visa sponsorship?":"Only after my current permission ends."};
  const result = manualAnswers(asks, [{question:asks[3].label,value:"I can work here until March."}], saved,
    {name:"Jo Lake"}, {salaryExpectation:"GBP 37,000",rightToWork:{status:"time_limited"}}, true);
  assert.deepEqual(result.map(r=>r.value),["GBP 37,000",saved["do you require visa sponsorship?"],null,"I can work here until March."]);
  assert.deepEqual(result.map(r=>r.label),asks.map(a=>a.label));
  assert.deepEqual(manualAnswers([{label:"Expected salary (USD per hour)"}],[],{}, {},{salaryExpectation:"GBP 37,000"})[0].value,null);
  const html = await draw(job({ask_first:{asks,written:[]}}),true);
  assert.match(html,/<details[^>]*><summary>My answers/);
  assert.doesNotMatch(html,/Made up/);
});

test("unknown form questions give only saved general answers",async()=>{
  const {manualAnswers} = await import("../src/lib/agent/manualAnswers.ts");
  const result = manualAnswers([],[],{}, {email:"jo@example.test"},{officeDays:"Two days in Leeds"});
  assert.deepEqual(result.map(r=>r.value),["jo@example.test","Two days in Leeds"]);
  const {AnswerList} = await import("../src/app/agent/MyAnswers.tsx");
  const html = renderToStaticMarkup(createElement(AnswerList,{known:false,rows:result}));
  assert.match(html,/We cannot read this form.*questions/);
  assert.equal(html.match(/>Copy</g)?.length,2);
  const missing = renderToStaticMarkup(createElement(AnswerList,{known:true,rows:[{label:"Expected salary",value:null}]}));
  assert.match(missing,/You have not answered this yet.*href="\/customize#eligibility"/);
});

test("Chrome waits for both pairing and devices, including renewal, with a bounded fallback", async () => {
  const { connectionMode, CHECK_MS } = await import("../src/lib/agent/canUseExtension.ts");
  assert.equal(CHECK_MS, 2000);
  for (const browser of ["phone", "computer"] as const)
    assert.equal(connectionMode(browser,false,false,false),"manual");
  assert.equal(connectionMode(undefined,false,false,false),"checking");
  assert.equal(connectionMode("chrome",false,false,false),"checking");
  assert.equal(connectionMode("chrome",false,false,true),"manual");
  assert.equal(connectionMode("chrome",false,true,false),"manual");
  assert.equal(connectionMode("chrome",true,false,true),"connected");
});

test("My answers never gives a UK visa answer to a question that may be about another country", async () => {
  const {manualAnswers} = await import("../src/lib/agent/manualAnswers.ts");
  const ask = (label:string, uk:boolean, saved = {}) =>
    manualAnswers([{label}],[],saved,{},{rightToWork:{status:"full"}},uk)[0].value;
  const anywhere = "Are you eligible to work in the country where this role is based?";
  const future = "Will you now or in the future require sponsorship?";
  for (const label of [anywhere, future]) {
    assert.equal(ask(label,false),null,label);
    assert.equal(ask(label,false,{[label.toLowerCase()]:"No"}),null,label);
    assert.match(ask(label,true) ?? "",/Full right to work/,label);
  }
  assert.match(ask("Do you have the right to work in the UK?",false) ?? "",/Full right to work/);
  assert.equal(ask("Do you have the right to work in Germany?",true),null);
  assert.equal(ask("Will you need it now or in the future?",false),null);
  assert.equal(manualAnswers([{label:future}],[{question:future,value:"No"}],{},{},{},false)[0].value,"No");
});

test("a connected extension wins over a wrong guess about the browser", async () => {
  const {connectionMode} = await import("../src/lib/agent/canUseExtension.ts");
  assert.equal(connectionMode("computer",true,false,false),"connected");
});

test("My answers asks for the country without a UK answer or a My CV link", async () => {
  const { manualAnswers } = await import("../src/lib/agent/manualAnswers.ts");
  const { AnswerList } = await import("../src/app/agent/MyAnswers.tsx");
  for (const label of ["Do you have the right to work in Germany?", "Will you now or in the future require sponsorship?"]) {
    const rows = manualAnswers([{label}], [], {[label.toLowerCase()]:"Saved UK answer"}, {}, {rightToWork:{status:"full"}}, false);
    const html = renderToStaticMarkup(createElement(AnswerList,{known:true,rows}));
    assert.match(html,/Check which country this is about, then answer it yourself\./);
    assert.doesNotMatch(html,/Saved UK answer|Full right|not answered|My CV|href=|Copy/);
  }
});

test("a question about the UK is never sent to check the country", async () => {
  const { manualAnswers } = await import("../src/lib/agent/manualAnswers.ts");
  const ask = (label: string, ukJob: boolean) => manualAnswers([{label}], [], {}, {}, {rightToWork:{status:"full"}}, ukJob)[0];
  for (const label of ["Please confirm you have the right to work in the UK", "I confirm that I have the right to work in the United Kingdom", "Do you agree that you are eligible to work in the UK?",
    "Do you understand that we cannot sponsor visas for this role in the UK?", "Do you have the right to work in Manchester?", "Do you have the right to work in Northern Ireland?", "Is your UK visa a Graduate visa, Student visa or Skilled Worker visa?"])
  {
    const row = ask(label, true);
    assert.equal(row.checkCountry, undefined, label);
    assert.match(renderToStaticMarkup(createElement((await import("../src/app/agent/MyAnswers.tsx")).AnswerList, {known:true,rows:[row]})), /Answer this one yourself on the form\./);
    assert.doesNotMatch(renderToStaticMarkup(createElement((await import("../src/app/agent/MyAnswers.tsx")).AnswerList, {known:true,rows:[row]})), /not answered this yet/);
  }
  for (const label of ["Do you have the right to work in Germany?", "Are you authorised to work in the US?", "Do you have the right to work in Ireland?"]) for (const uk of [true, false]) {
    assert.equal(ask(label, uk).checkCountry, true, label);
    assert.equal(ask(label, uk).value, null, label);
  }
});

// The real tables update their timestamps on every write. A retry must recognise only our own change.
async function manualFixture(url = link, prior = false, status = "queued") {
  const job = { id:"job", company:"Oakline", role:"Cook", job_url:url, status, user_id:"viewer",
    updated_at:"original", application_id:null, confirmation_url:null as string|null };
  const events: Record<string,unknown>[] = [{ job_id:"job", step:"tailored_cv", data:{cvPath:"viewer/job/a.pdf",cvFileName:"a.pdf",whole:true} }];
  const rows: Record<string,unknown>[] = prior ? [{id:"old",tailor_session_id:"extension-job",status:"applied",updated_at:"old"}] : [];
  const history: Record<string,unknown>[] = [];
  let interrupt = false;
  const device = {id:"chrome", token_hash:createHash("sha256").update("fictional").digest("hex"), created_at:new Date().toISOString(), revoked:false, user_id:"viewer"};
  const store = queueDb({agent_devices:[device],apply_jobs:[job], apply_events:events, applications:rows, application_events:history}, q => {
    if (interrupt && q.table==="apply_jobs" && q.eq.status==="submitted") return [];
  },true);
  db = store.db;
  const { POST } = await import("../src/app/api/agent/extension/route.ts");
  const { NextRequest } = await import("next/server.js");
  const press = (action:string) => POST(new NextRequest("https://example.test/api/agent/extension",
    {method:"POST",body:JSON.stringify({jobId:"job",action})}));
  const confirm = () => POST(new NextRequest("https://example.test/api/agent/extension",{
    method:"POST",headers:{"x-jh-device":"fictional"},body:JSON.stringify({action:"report",jobId:"job",deviceId:"chrome",
      result:{jobId:"job",status:"submitted",proofText:"Thank you for applying",proofUrl:link+"/thanks"}})}));
  const result=await press("sent");
  assert.equal(result.status,200);
  return {confirm,receipt:await result.json(),job,rows,events,history,press,store,interrupt:(on:boolean)=>{interrupt=on;}};
}

test("undo returns each board and an unsupported site to hand, with one saved row and no follow up", async()=>{
  const {readControls} = await import("../src/lib/agent/controls.ts");
  for (const [url,status] of [[link,"queued"],["https://boards.greenhouse.io/fern/jobs/123","dry_run_done"],
    ["https://jobs.ashbyhq.com/fern/abc","needs_human"],["https://fern.example/jobs/8","queued"]]) {
    const {job,rows,events,press}=await manualFixture(url,false,status);
    assert.equal((await readControls(db as never,"viewer")).sent,0,"manual sends do not count");
    assert.equal((await press("undo_sent")).status,200);
    assert.equal((await readControls(db as never,"viewer")).sent,0);
    assert.deepEqual([rows.length,rows[0].status,rows[0].date_applied,rows[0].followup_date], [1,"saved",null,null]);
    assert.equal(job.status,status);
    assert.equal(events[0].step,"one_click_off");
    assert.equal((events[0].data as {byHand:boolean}).byHand,true);
    assert.equal((await press("claim")).status,409);
    assert.equal((await press("one_click")).status,409);
    const snapshot=structuredClone({job,rows,events});
    assert.equal((await press("undo_sent")).status,200);
    assert.deepEqual({job,rows,events},snapshot);
    assert.equal((await press("sent")).status,200);
    assert.deepEqual([rows.length,rows[0].status],[1,"applied"]);
    assert.equal((await press("undo_sent")).status,409,"the row already existed at the second press");
  }
});

test("undo refuses a previous row, edits, events, confirmation, another owner and the 24 hour boundary",async()=>{
  for (const why of ["previous","status","notes","date","event","confirmed","foreign","expired"]) {
    const {job,rows,events,history,press,store}=await manualFixture(link,why==="previous");
    if(why==="status") rows[0].status="offer";
    if(why==="notes" || why==="date") Object.assign(rows[0],{updated_at:"edited",[why==="date"?"date_applied":"notes"]:"changed"});
    if(why==="event") history.push({application_id:rows[0].id,user_id:"viewer"});
    if(why==="confirmed") job.confirmation_url="https://example.test/thanks";
    if(why==="foreign") job.user_id="other";
    if(why==="expired") events[0].ts=new Date(Date.now()-86400000).toISOString();
    const before=structuredClone({job,rows,events,history});
    const res=await press("undo_sent");
    assert.equal(res.status,409,why);
    assert.equal((await res.json()).error,"This application has changed. Edit it in Applications.");
    assert.deepEqual({job,rows,events,history},before,why);
    assert.ok(store.written.every(w=>!w.update || w.eq?.user_id==="viewer"));
  }
});

test("two devices can undo only once, and a failed second update can be finished safely",async()=>{
  const a=await manualFixture();
  const result=await Promise.all([a.press("undo_sent"),a.press("undo_sent")]);
  assert.equal(result.filter(r=>r.ok).length,2,"both devices see success");
  assert.equal(a.events.filter(e=>e.step==="one_click_off").length,1);
  for(const edit of [false,true]) {
    const b=await manualFixture();
    b.interrupt(true);
    assert.equal((await b.press("undo_sent")).ok,false);
    assert.deepEqual([b.rows[0].status,b.job.status],["saved","submitted"]);
    b.interrupt(false);
    if(edit) b.rows[0].updated_at="different";
    assert.equal((await b.press("undo_sent")).ok,!edit);
    assert.equal(b.job.status,edit?"submitted":"queued");
  }
});

test("Sent offers the same undo as the live notice until the deadline, and the returned job stays manual",async()=>{
  const {press}=await manualFixture();
  const {GET}=await import("../src/app/api/agent/jobs/route.ts");
  const {NextRequest}=await import("next/server.js");
  const first=async()=> (await (await GET(new NextRequest("https://example.test/api/agent/jobs"))).json()).jobs[0];
  const sent=await first();
  const {SentJob,SentNotice}=await import("../src/app/agent/SentJob.tsx");
  const undo=()=>{};
  const render=(now:number)=>renderToStaticMarkup(createElement(SentJob,{job:sent,now,undo}));
  assert.match(render(Date.now()),/Not sent\? Put it back/);
  assert.doesNotMatch(render(sent.undo_until),/Put it back/);
  assert.match(renderToStaticMarkup(createElement(SentNotice,{undo})),/role="status".*Saved as sent\..*Undo/);
  assert.equal((await press("undo_sent")).status,200);
  const back=await first();
  assert.equal(back.by_hand,true);
  assert.equal(nextStep(back,Date.now()),"by_hand");
});

test("a confirmation after either undo write restores the tracker dates and keeps the proof",async()=>{
  for (const halfway of [false,true]) {
    const f=await manualFixture();
    f.interrupt(halfway);
    assert.equal((await f.press("undo_sent")).ok,!halfway);
    f.interrupt(false);
    assert.equal(f.rows[0].status,"saved");
    assert.equal((await f.confirm()).status,200);
    assert.deepEqual([f.job.status,f.rows[0].status,f.job.confirmation_url],["submitted","applied",link+"/thanks"]);
    assert.ok(f.rows[0].date_applied && f.rows[0].followup_date);
    assert.match(String(f.rows[0].notes),/Thank you for applying.*\n.*thanks/);
    assert.equal((await f.press("undo_sent")).status,409);
    const {readControls}=await import("../src/lib/agent/controls.ts");
    assert.equal((await readControls(db as never,"viewer")).sent,1);
  }
});

test("marking it sent again uses the latest CV and letter, without a second undo",async()=>{
  const f=await manualFixture();
  assert.equal(f.receipt.undo,true);
  assert.equal((await f.press("undo_sent")).status,200);
  Object.assign(f.rows[0],{sent_cv:{fileName:"old.pdf"},sent_cover_letter:{fileName:"old-letter.pdf"}});
  f.events.unshift({user_id:"viewer",job_id:"job",step:"tailored_cv",data:{whole:true,cvPath:"viewer/job/current.pdf",
    cvFileName:"current.pdf",letterPath:"viewer/job/letter.pdf",letterFileName:"letter.pdf"}});
  const bucket=db.storage.from();
  Object.assign(bucket,{download:async()=>({data:new Blob(["Fictional document"])})});
  db.storage.from=()=>bucket;
  const response=await f.press("sent");
  assert.equal((await response.json()).undo,false);
  const row=f.rows[0];
  assert.deepEqual([row.cv_reference,(row.sent_cv as {fileName:string}).fileName,(row.sent_cover_letter as {fileName:string}).fileName],
    ["current.pdf","current.pdf","letter.pdf"]);
});

test("a failed hand reservation can resume only on the untouched saved session",async()=>{
  for (const changed of ["none","notes","date_applied","tailor_session_id"]) {
    const f=await manualFixture();
    const insert=f.events.unshift;
    f.events.unshift=()=>{throw Error("offline")};
    assert.equal((await f.press("undo_sent")).status,503);
    f.events.unshift=insert;
    assert.equal(f.rows[0].status,"saved");
    if(changed!=="none") f.rows[0][changed]="changed";
    assert.equal((await f.press("undo_sent")).ok,changed==="none",changed);
    assert.equal(f.job.status,changed==="none"?"queued":"submitted");
  }
});

test("extension reports filter on the nested status and missing columns behave as null",async()=>{
  const f=await manualFixture();
  f.events.unshift({job_id:"job",user_id:"viewer",step:"extension",data:{status:"needs_you"}});
  assert.equal((await f.press("undo_sent")).status,200);
  const other=await manualFixture();
  other.events.unshift({job_id:"job",user_id:"viewer",step:"extension",data:{status:"submitted"}});
  assert.equal((await other.press("undo_sent")).status,409);
  const {db:fake}=queueDb({items:[{}]});
  const query=fake.from("items") as unknown as {eq:(k:string,v:string)=>Promise<{data:unknown[]}>};
  assert.deepEqual((await query.eq("missing","absent")).data,[]);
});

test("only a reversible send offers undo",async()=>{
  const {sentMessage}=await import("../src/app/agent/SentJob.tsx");
  assert.equal(sentMessage({undo:false}),"Saved in your tracker as sent.");
  assert.equal(sentMessage({}),"Saved in your tracker as sent.");
  assert.equal(sentMessage({undo:true}),"Saved as sent.");
});

test("both undo buttons are disabled while saving",async()=>{
  const {SentJob,SentNotice}=await import("../src/app/agent/SentJob.tsx");
  const props={saving:true,undo:()=>{}};
  const sent={...job(),status:"submitted",undo_until:Date.now()+5000} as never;
  for(const element of [createElement(SentJob,{...props,job:sent}),createElement(SentNotice,props)])
    assert.match(renderToStaticMarkup(element),/<button[^>]*disabled/);
});

test("the notice is at the top, clear of the bottom Send all bar",()=>{
  const css=readFileSync("src/app/agent/agent.css","utf8");
  assert.match(css,/\.ad-sent-notice\s*\{[^}]*\btop:/);
});

for (const late of [true,false]) test(late ? "late proof keeps the CV actually sent before undo" : "a failed new copy retains the stored CV and its name",async()=>{
  const f=await manualFixture();
  const original={fileName:"a.pdf",path:"viewer/original.pdf"};
  f.rows[0].sent_cv=original;
  assert.equal((await f.press("undo_sent")).status,200);
  f.events.unshift({user_id:"viewer",job_id:"job",step:"tailored_cv",data:{whole:true,cvPath:"viewer/job/new.pdf",cvFileName:"new.pdf"}});
  if(late) {
    const bucket=db.storage.from();
    Object.assign(bucket,{download:async()=>({data:new Blob(["Changed document"])})});
    db.storage.from=()=>bucket;
  }
  assert.ok((await (late?f.confirm():f.press("sent"))).ok);
  assert.deepEqual([f.rows[0].status,f.rows[0].cv_reference,f.rows[0].sent_cv],["applied","a.pdf",original]);
});

test("undo explains where the saved application stays",()=>{
  assert.ok(readFileSync("src/app/agent/page.tsx","utf8").includes('setNotice("Put back. It stays in Applications as Saved.")'));
});
