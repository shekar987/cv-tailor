// tests/todayView.test.ts — JH-25: group the agent queue into today's board.
// Strong jobs are the ones you can win. Stretch is shown, never counted as a
// win. Skip is a reason in the sidebar, never a row. No percentages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupToday, logAppliedBody, todayDateLine } from "../src/lib/todayView.ts";

function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) stringsIn(item, out);
  else if (value && typeof value === "object") for (const item of Object.values(value)) stringsIn(item, out);
  return out;
}

const NOW = new Date("2026-12-13T12:00:00Z");

test("strong goes to apply, stretch to stretch, skip is grouped by the label before the colon", () => {
  const grouped = groupToday(
    [
      {
        id: "strong-1",
        role: "Software Engineer",
        company: "Northwind Labs",
        location: "London",
        job_url: "https://jobs.example.com/northwind/software-engineer",
        ats: "greenhouse",
        created_at: "2026-12-13T09:00:00Z",
        fitGate: {
          verdict: "strong",
          reasons: [],
          matched: 1,
          total: 4,
          evidence: [{ requirement: "Python", source: "Campus ledger project" }],
        },
      },
      {
        id: "stretch-1",
        role: "Product Engineer",
        company: "Driftglass",
        location: "Bristol",
        job_url: "https://jobs.example.com/driftglass/product-engineer",
        fit_gate: {
          verdict: "stretch",
          reasons: ["Seniority: the title says mid-level"],
          matched: 0,
          total: 3,
        },
      },
      {
        id: "skip-1",
        job_url: "https://jobs.example.com/contract-a",
        fit_gate: { verdict: "skip", reasons: ['Contract: "day rate"'], matched: 0, total: 1 },
      },
      {
        id: "skip-2",
        job_url: "https://jobs.example.com/contract-b",
        fitGate: { verdict: "skip", reasons: ["Contract: inside IR35"], matched: 0, total: 1 },
      },
      {
        id: "skip-3",
        job_url: "https://jobs.example.com/clearance",
        fit_gate: { verdict: "skip", reasons: ["Security clearance required"], matched: 0, total: 0 },
      },
    ],
    NOW,
  );

  assert.deepEqual(
    grouped.apply.map((row) => row.id),
    ["strong-1"],
  );
  assert.equal(grouped.apply[0].title, "Software Engineer");
  assert.equal(grouped.apply[0].company, "Northwind Labs");
  assert.equal(grouped.apply[0].location, "London");
  assert.equal(grouped.apply[0].jobUrl, "https://jobs.example.com/northwind/software-engineer");
  assert.equal(grouped.apply[0].evidence, "Python · Campus ledger project");
  assert.equal(grouped.apply[0].board, "Greenhouse");
  assert.equal(grouped.apply[0].age, "Posted today");

  assert.deepEqual(
    grouped.stretch.map((row) => row.id),
    ["stretch-1"],
  );
  assert.deepEqual(grouped.stretch[0].reasons, ["Seniority: the title says mid-level"]);
  assert.equal(grouped.stretch[0].evidence, "Open to see the match");

  assert.deepEqual(grouped.skipped, [
    { reason: "Contract", count: 2 },
    { reason: "Security clearance required", count: 1 },
  ]);
  assert.equal(
    [...grouped.apply, ...grouped.stretch].some((row) => row.id.startsWith("skip")),
    false,
  );
});

test("a job with no fit gate goes to stretch as not checked yet, never to apply", () => {
  const grouped = groupToday(
    [
      {
        id: "unchecked",
        role: "Junior Developer",
        company: "Cobalt Studio",
        job_url: "https://jobs.example.com/cobalt/junior",
        fit_gate: null,
      },
    ],
    NOW,
  );
  assert.deepEqual(grouped.apply, []);
  assert.equal(grouped.stretch.length, 1);
  assert.equal(grouped.stretch[0].id, "unchecked");
  assert.deepEqual(grouped.stretch[0].reasons, ["Not checked yet"]);
  assert.equal(grouped.stretch[0].evidence, "Open to see the match");
  assert.deepEqual(grouped.skipped, []);
});

test("the evidence chip uses the first matched requirement and its CV source", () => {
  const fromMatched = groupToday(
    [
      {
        id: "m",
        role: "Analyst",
        company: "Bluebird Analytics",
        job_url: "https://jobs.example.com/bluebird",
        fitGate: {
          verdict: "strong",
          reasons: [],
          matched: [{ requirement: "SQL", cv: "Shop ledger" }],
          total: 2,
        },
      },
    ],
    NOW,
  );
  assert.equal(fromMatched.apply[0].evidence, "SQL · Shop ledger");

  const requirementOnly = groupToday(
    [
      {
        id: "r",
        role: "Analyst",
        company: "Bluebird Analytics",
        job_url: "https://jobs.example.com/bluebird-2",
        fitGate: {
          verdict: "strong",
          reasons: [],
          matched: 1,
          total: 2,
          evidence: [{ name: "React" }],
        },
      },
    ],
    NOW,
  );
  assert.equal(requirementOnly.apply[0].evidence, "React");
});

test("a generic match claim is never the evidence chip", () => {
  const grouped = groupToday(
    [
      {
        id: "g",
        role: "Engineer",
        company: "Example Co",
        job_url: "https://jobs.example.com/generic",
        fitGate: {
          verdict: "strong",
          reasons: [],
          matched: 1,
          total: 1,
          evidence: [{ requirement: "Matches your CV", source: "somewhere" }],
        },
      },
    ],
    NOW,
  );
  assert.equal(grouped.apply[0].evidence, "Open to see the match");
});

test("no output string contains a percentage", () => {
  const grouped = groupToday(
    [
      {
        id: "p",
        role: "Engineer 100%",
        company: "Percent Ltd",
        location: "50% office",
        job_url: "https://jobs.example.com/percent",
        fitGate: {
          verdict: "stretch",
          reasons: ["Fit: 80% of the must-haves"],
          matched: 0,
          total: 4,
          evidence: [{ requirement: "Top 10% Python", source: "CV line 12%" }],
        },
      },
      {
        id: "s",
        job_url: "https://jobs.example.com/skip-percent",
        fit_gate: { verdict: "skip", reasons: ["Years: 3+ years (90%)"], matched: 0, total: 1 },
      },
    ],
    NOW,
  );
  for (const line of stringsIn(grouped)) {
    assert.equal(line.includes("%"), false, line);
  }
  assert.equal(grouped.stretch[0].evidence.includes("%"), false);
  assert.equal(grouped.skipped[0].reason.includes("%"), false);
});

test("an empty queue groups to empty lists", () => {
  assert.deepEqual(groupToday([], NOW), { apply: [], stretch: [], skipped: [] });
  assert.deepEqual(groupToday(null, NOW), { apply: [], stretch: [], skipped: [] });
});

test("log applied sends company, role, job URL, status applied and source today", () => {
  const body = logAppliedBody(
    {
      company: "Northwind Labs",
      title: "Software Engineer",
      jobUrl: "https://jobs.example.com/northwind/software-engineer",
    },
    "2026-12-13",
  );
  assert.equal(body.company_name, "Northwind Labs");
  assert.equal(body.role, "Software Engineer");
  assert.equal(body.job_url, "https://jobs.example.com/northwind/software-engineer");
  assert.equal(body.status, "applied");
  assert.equal(body.source, "today");
  assert.equal(body.date_applied, "2026-12-13");
  assert.equal(body.notes, "https://jobs.example.com/northwind/software-engineer");
  for (const line of stringsIn(body)) assert.equal(line.includes("%"), false, line);
});

test("the date line is uppercase and has no percentage", () => {
  const line = todayDateLine(NOW);
  assert.equal(line, line.toUpperCase());
  assert.match(line, /13/);
  assert.match(line, /DECEMBER/);
  assert.match(line, /2026/);
  assert.equal(line.includes("%"), false);
});

test("posting age uses plain words, including one day and unknown dates", () => {
  const age = (created_at: string) => groupToday([{created_at,fit_gate:{verdict:"strong"}}],NOW).apply[0].age;
  assert.equal(age("2026-12-12T12:00Z"),"Posted 1 day ago");
  assert.equal(age("2026-11-19T12:00Z"),"Posted 24 days ago");
  assert.equal(age(""),"");
});

test("the summary counts every job checked with correct grammar", async () => {
  const { todaySummary } = await import("../src/lib/todayView.ts");
  assert.equal(todaySummary(1,0),"1 job checked, 0 skipped.");
  assert.equal(todaySummary(2,1),"2 jobs checked, 1 skipped.");
  assert.equal(todaySummary(0,0),"0 jobs checked, 0 skipped.");
  // Every job left is at an employer with an application already: there is nothing to choose.
  assert.equal(todaySummary(2,0,2),"No new job today.");
  assert.equal(todaySummary(3,1,2),"No new job today.");
  assert.equal(todaySummary(3,0,2),"3 jobs checked, 0 skipped.");
});

test("Today shows both flags and disables the apply action while a referral is pending", async () => {
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {registerHooks} = await import("node:module") as unknown as {
    registerHooks(hooks: {resolve(id: string, ctx: unknown, next: (id: string, ctx: unknown) => unknown): unknown}): {deregister(): void};
  };
  const header = registerHooks({ resolve(specifier, context, next) {
    if (specifier === "@/components/ui/AppHeader") return {url:"data:text/javascript,export default ()=>null",shortCircuit:true};
    return next(specifier,context);
  }});
  const {default: Today} = await import("../src/app/today/TodayBoard.tsx");
  header.deregister();
  const {readyJobs} = await import("../src/lib/agent/oneClick.ts");
  const job = {id:"one",company:"Oak",role:"Writer",status:"queued",job_url:"https://boards.greenhouse.io/oak/jobs/1",
    tailored_cv:{stored:true},fit_gate:{verdict:"strong"},applicationFlags:{ownAnswer:true,referralPending:true}};
  const html = renderToStaticMarkup(createElement(Today,{jobs:[job]}));
  assert.ok(html.includes("Write this yourself (no AI)"));
  assert.ok(html.includes("Referral pending: don&#x27;t submit yet"));
  assert.match(html,/<button[^>]*disabled=""[^>]*>Referral pending<\/button>/);
  assert.doesNotMatch(html,/Log applied/);
  assert.deepEqual(readyJobs([job]),[]);
});

const oakJob = {company:"Oak Studio", title:"Designer", jobUrl:"https://jobs.example/oak/1"};
async function returnFixture() {
  const {watchApplyReturn} = await import("../src/lib/applyReturn.ts");
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const prompts: { job: typeof oakJob; answer: (yes: boolean) => void }[] = [];
  const logged: string[] = [];
  const tracker = watchApplyReturn<typeof oakJob>(doc, new Set<string>(), prompt => prompts.push(prompt));
  const visit = (job = oakJob) => tracker.opened(job, item => logged.push(item.jobUrl));
  function change(state: string) {
    doc.visibilityState = state;
    doc.dispatchEvent(new Event("visibilitychange"));
  }
  function back() { change("hidden"); change("visible"); }
  return {visit, change, back, prompts, logged, tracker};
}

test("no prompt at load, on unrelated tab changes or on a click without leaving", async () => {
  const f = await returnFixture();
  f.back();
  f.visit();
  f.change("visible");
  f.change("hidden");
  assert.equal(f.prompts.length, 0);
  f.tracker.dispose();
  f.change("visible");
  assert.equal(f.prompts.length, 0);
});

test("return asks once per job in this tab and Not yet logs nothing", async () => {
  const f = await returnFixture();
  const otherTab = await returnFixture();
  f.visit(); otherTab.back(); f.back();
  assert.equal(otherTab.prompts.length,0);
  assert.equal(f.prompts[0].job.company,"Oak Studio");
  f.prompts[0].answer(false);
  f.back(); f.visit(); f.back();
  assert.equal(f.prompts.length,1);
  assert.deepEqual(f.logged,[]);
  f.visit({...oakJob,jobUrl:"https://jobs.example/oak/2"}); f.back();
  assert.equal(f.prompts.length,2);
});

test("Yes logs the opened job exactly once, even on a double click", async () => {
  const f = await returnFixture();
  f.visit(); f.back();
  f.prompts[0].answer(true);
  f.prompts[0].answer(true);
  assert.deepEqual(f.logged,[oakJob.jobUrl]);
});

test("return prompt names the company and offers both choices without motion", async () => {
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {ApplyQuestion} = await import("../src/components/ApplyReturn.tsx");
  const html = renderToStaticMarkup(createElement(ApplyQuestion,{company:oakJob.company, answer:()=>{}}));
  for (const copy of ["Did you apply to Oak Studio?", "Yes, log it", "Not yet"]) assert.ok(html.includes(copy));
  assert.doesNotMatch(html,/animation|transition/);
});

test("the return action posts the same company, role and link as Log applied", async t => {
  const {postApplied} = await import("../src/lib/applyReturn.ts");
  const request = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  await postApplied(oakJob);
  assert.equal(request.mock.callCount(),1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url,"/api/applications");
  assert.ok(options && typeof options.body === "string");
  assert.equal(options.method,"POST");
  const body = JSON.parse(options.body);
  assert.deepEqual(body,logAppliedBody(oakJob,body.date_applied));
});

for (const hasCv of [false, true, null]) {
  test("empty Today gives one next step when CV state is " + hasCv, async () => {
    const {createElement} = await import("react");
    const {renderToStaticMarkup} = await import("react-dom/server");
    const {default: Today} = await import("../src/app/today/TodayBoard.tsx");
    const html = renderToStaticMarkup(createElement(Today,{jobs:[],hasCv}));
    const empty = html.split('class="td-empty"')[1].split("</div>")[0];
    assert.equal(empty.match(/<a /g)?.length,1);
    assert.doesNotMatch(html,/That is all for today/);
    assert.match(empty, hasCv === false ? /Start with your CV.*href="\/start\?setup=1">Add my CV/ : /Check your first job.*href="\/app">Check a job/);
    assert.match(html, /<summary>More<\/summary>.*href="\/agent">Apply</);
  });
}

test("returning users with an empty queue can check another job",async()=>{
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {default:Today} = await import("../src/app/today/TodayBoard.tsx");
  const html=renderToStaticMarkup(createElement(Today,{jobs:[],hasCv:true,returning:true}));
  assert.match(html,/<h1[^>]*>Check a job<\/h1>/);
  assert.doesNotMatch(html,/first job/);
});

test("Today shows one interview, one reply and three of forty reminders before the two jobs", async () => {
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {default:Today} = await import("../src/app/today/TodayBoard.tsx");
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const now = Date.parse("2026-12-29T12:00Z");
  const rows = Array.from({length:42},(_,i)=>({id:String(i),company_name:"Elm "+i,role:"Writer",
    status:"applied",followup_date:"2026-12-20",last_contact_from:i===1?"them":null,last_contact_at:"2026-12-28T12:00Z"}));
  const tasks = applicationTasks(rows,[{id:"booked",kind:"interview",status:"scheduled",application_id:"0",
    title:"Interview",starts_at:"2026-12-30T10:00Z"}],now);
  const jobs = ["Pine","Fir"].map(company=>({id:company,company,role:"Editor",fit_gate:{verdict:"strong"}}));
  const html = renderToStaticMarkup(createElement(Today,{jobs,tasks}));
  assert.equal(tasks.length,5);
  assert.match(html.replace(/\n/g," "),/Elm 0.*Prepare.*Elm 1.*Open.*Write it.*Pine.*Fir/);
  assert.equal(html.match(/>Write it</g)?.length,3);
  assert.equal(html.match(/>Not now</g)?.length,3);
  assert.doesNotMatch(html,/Applications and follow-ups|Elm 5/);
});

test("only a successful empty read says all done", async () => {
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {default:Today} = await import("../src/app/today/TodayBoard.tsx");
  const show = (tasks: [] | null) => renderToStaticMarkup(createElement(Today,{jobs:[],tasks,hasApplications:true}));
  assert.match(show([]),/That is all for today\./);
  assert.match(show(null),/could not load your applications/i);
  assert.doesNotMatch(show(null),/That is all for today/);
});

test("an unread test without a booked date survives once as Open", async () => {
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const tasks = applicationTasks([{id:"1",company_name:"Spruce",role:"Writer",status:"applied",followup_date:null}],
    [{id:"e",application_id:"1",title:"[unread] Test",kind:"assessment",status:"to_book",created_at:"2026-12-20T12:00Z"}],
    Date.parse("2026-12-29T12:00Z"));
  assert.equal(tasks.length,1);
  assert.equal(tasks[0].test,true);
});

test("Not now moves even an old reminder a week from today and rejects an unsaved change", async t => {
  const {saveReminder} = await import("../src/app/today/reminders.ts");
  const item = {id:"3",company:"Alder",role:"Writer",stamp:"FOLLOW UP" as const,urgent:false,older:true,date:"2026-10-12"};
  const put = t.mock.method(globalThis,"fetch", async (url:string, options:RequestInit) => {
    assert.equal(url,"/api/applications");
    assert.equal(options.method,"PUT");
    assert.deepEqual(JSON.parse(String(options.body)),{id:"3",followup_date:"2027-01-05"});
    return Response.json({ok:true});
  });
  await saveReminder(item,false,"2026-12-29");
  put.mock.mockImplementation(async()=>Response.json({applied:false},{status:202}));
  await assert.rejects(saveReminder(item,false,"2026-12-29"));
});

test("I sent it records my contact and the existing next cadence date", async t => {
  const {saveReminder} = await import("../src/app/today/reminders.ts");
  const put = t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true}));
  await saveReminder({id:"4",company:"Alder",role:"Writer",dateApplied:"2026-12-20",stamp:"FOLLOW UP",
    urgent:false,older:false,date:"2026-12-27"},true,"2026-12-29");
  assert.deepEqual(JSON.parse(String(put.mock.calls[0].arguments[1]?.body)),{id:"4",last_contact_from:"me",followup_date:"2027-01-03"});
});

test("a stored call stays a call and its application flag stays beside it", async () => {
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const {createElement} = await import("react");
  const {renderToStaticMarkup} = await import("react-dom/server");
  const {default:Today} = await import("../src/app/today/TodayBoard.tsx");
  const flags = {referralPending:false,ownAnswer:true};
  const tasks = applicationTasks([{id:"a",company_name:"Moor Park",role:"Assistant",status:"applied",
    applicationFlags:flags,followup_date:null}], [{id:"c",application_id:"a",kind:"call",title:"Call",
    status:"scheduled",starts_at:"2026-12-29T14:00Z"}], Date.parse("2026-12-29T10:00Z"));
  const html = renderToStaticMarkup(createElement(Today,{jobs:[],tasks,hasApplications:true}));
  assert.match(html,/Call <time/);
  assert.match(html,/Write this yourself/);
  assert.doesNotMatch(html,/That is all for today/);
});

test("a follow up in the plan uses the stored contact and moves its existing time", async t => {
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const {saveReminder} = await import("../src/app/today/reminders.ts");
  const [item] = applicationTasks([{id:"a",company_name:"Elm Well",role:"Cook",status:"applied",followup_date:null}],
    [{id:"f",application_id:"a",kind:"follow_up",title:"Write",contact_name:"Jo",status:"scheduled",
      starts_at:"2026-12-29T10:00Z",ends_at:"2026-12-29T10:30Z"}],Date.parse("2026-12-29T11:00Z"));
  assert.equal(item.contactName,"Jo");
  const put = t.mock.method(globalThis,"fetch",async()=>Response.json({ok:true,event:{id:"f"}}));
  await saveReminder(item,false,"2026-12-29");
  const [url, request] = put.mock.calls[1].arguments;
  assert.equal(url,"/api/events");
  assert.deepEqual(JSON.parse(String(request?.body)),{id:"f",starts_at:"2027-01-05T10:00:00.000Z",ends_at:"2027-01-05T10:30:00.000Z"});
});

test("one press settles the row and every due reminder, and keeps a later date of the row", async t => {
  const {applicationTasks} = await import("../src/lib/todayList.ts");
  const {saveReminder} = await import("../src/app/today/reminders.ts");
  const now = Date.parse("2026-12-29T11:00Z");
  const event = (id:string, day:string, status="scheduled") => ({id,application_id:"a",kind:"follow_up" as const,title:"Write",status:status as "scheduled",starts_at:day+"T10:00Z"});
  const events = [event("old","2026-12-28"),event("now","2026-12-29"),event("far","2027-02-20"),event("done","2026-12-27","done")];
  const read = (followup_date:string) => applicationTasks([{id:"a",company_name:"Elm Well",role:"Cook",status:"applied",followup_date}],events,now)[0];
  const put = t.mock.method(globalThis,"fetch",async(url:string,options:RequestInit)=>
    Response.json({ok:true,event:{id:JSON.parse(String(options.body)).id}}));
  await saveReminder(read("2026-12-29"),true,"2026-12-29");
  let sent = put.mock.calls.map(call=>JSON.parse(String(call.arguments[1]?.body)));
  assert.deepEqual(sent.slice(1),[{id:"old",status:"done"},{id:"now",status:"done"}]);
  put.mock.resetCalls();
  await saveReminder(read("2027-02-20"),true,"2026-12-29");
  assert.equal(JSON.parse(String(put.mock.calls[0].arguments[1]?.body)).followup_date,"2027-02-20");
  put.mock.resetCalls();
  await saveReminder(read("2027-02-20"),false,"2026-12-29");
  sent = put.mock.calls.map(call=>JSON.parse(String(call.arguments[1]?.body)));
  assert.equal(sent[0].followup_date,"2027-02-20");
  assert.deepEqual(sent.slice(1).map(b=>b.starts_at),["2027-01-05T10:00:00.000Z","2027-01-05T10:00:00.000Z"]);
});
