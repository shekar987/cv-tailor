// JH-118: jobs for someone without an account come from the same checks as the Jobs page,
// and nothing about any user can be reached on the way.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withServerOnly } from "./support/serverOnly.mjs";
import { jobsForVisitor, readable, visitorDb } from "../src/lib/agent/visitorJobs.ts";
import { undated } from "../src/lib/cvLines.ts";
import { skillsFromCv } from "../src/lib/claims.ts";
import { readJobs } from "../src/lib/agent/jobsBoard.ts";
import { feedCache } from "../src/lib/agent/feedStore.ts";
import { rolesToSave } from "../src/lib/targetRole.ts";
import type { Visitor } from "../src/lib/visitor.ts";

const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const CV = `Alex Green
London | alex.green@example.test

SKILLS
Python, SQL, React, AWS, TypeScript

EXPERIENCE
Sales Assistant, Corner Shop, London, Oct 2025 - Present
• Serve customers in a busy store.`;
const visitor: Visitor = { cv: CV, roles: ["software"], years: "1", status: "time_limited" };
const body = "Build and test our product with Python, SQL, React and AWS. This is a permanent role.";
const advert = (id: number, title: string, description = body, posted = 3, company = "Company " + id) => ({
  board: "ashby", slug: "c" + id, external_id: String(id), url: `https://jobs.ashbyhq.com/c${id}/${id}`, title, company, location: "London",
  posted_at: ago(posted), first_seen_at: ago(posted), description,
});
const adverts = [
  advert(1, "Graduate Software Engineer"),
  advert(2, "Software Engineer", body + " You have at least 8 years of experience."),
  advert(3, "Junior Software Engineer", body + " We cannot sponsor visas now or in the future."),
  advert(4, "Marketing Executive"),
  advert(5, "Software Engineer Intern"),
  advert(6, "Software Engineer", body, 90),
  advert(7, "Junior Software Engineer", body, 1),
];

// The public list only. Anything else a caller asks for is written down and refused.
function server(rows = adverts) {
  const asked: string[] = [];
  let reads = 0;
  const db = {
    from(table: string) {
      asked.push(table);
      if (table !== "public_job_feed") throw new Error("not public: " + table);
      return {
        select(columns: string) {
          let urls: string[] | null = null, range = [0, Infinity];
          const query = {
            gte: () => query, order: () => query,
            range: (from: number, to: number) => { range = [from, to]; return query; },
            in: (_: string, list: string[]) => { urls = list; return query; },
            async throwOnError() {
              reads++;
              const picked = urls ? rows.filter((row) => urls!.includes(row.url)) : rows.slice(range[0], range[1] + 1);
              return { data: picked.map((row) => Object.fromEntries(columns.split(",").map((name) => [name, row[name as keyof typeof row]]))) };
            },
          };
          return query;
        },
        insert() { throw new Error("no writing"); }, update() { throw new Error("no writing"); }, upsert() { throw new Error("no writing"); }, delete() { throw new Error("no writing"); },
      };
    },
  };
  return { db: db as never, asked, reads: () => reads };
}
const register = (company: string) => (company === "Company 1" ? "On the UK sponsor register (checked 24 December 2026)" : "Not found on the UK sponsor register.");

test("a visitor sees the jobs that pass, newest first among equals, each with its reason and never its text", async () => {
  const { db, asked } = server();
  const found = await jobsForVisitor(db, visitor, register);
  assert.equal(found.kind, "win");
  assert.equal(found.total, 2);
  assert.deepEqual(found.jobs.map((job) => job.title), ["Junior Software Engineer", "Graduate Software Engineer"]);
  assert.equal(found.jobs[0].company, "Company 7", "the one that will not sponsor is out");
  assert.match(found.jobs[0].reason, /Python.*SQL|SQL.*Python/);
  assert.equal(found.jobs[0].sponsor, null);
  assert.match(found.jobs[1].sponsor!, /On the UK sponsor register/);
  assert.deepEqual(Object.keys(found.jobs[0]).sort(), ["age", "company", "location", "pay", "reason", "skills", "sponsor", "title", "url"]);
  assert.deepEqual([...new Set(asked)], ["public_job_feed"]);
});

test("a visitor who looks for a job outside software sees that kind only (JH-119)", async () => {
  const text = "You keep employee records and run onboarding and payroll in Excel and BambooHR. This is a permanent role.";
  const cv = CV.replace(/SKILLS\n.*/, "SKILLS\nExcel, Payroll, Onboarding, BambooHR, SQL");
  const list = ["Graduate HR Administrator", "People Operations Associate, UK", "Human Resources Assistant", "HR Manager", "HR Business Partner", "Head of People", "HR Systems Developer", "Operations Associate", "Sales Assistant", "Junior Software Engineer"];
  const see = (roles: string[]) => jobsForVisitor(server(list.map((title, i) => advert(i + 1, title, text))).db, { ...visitor, cv, roles }, register);
  const hr = await see(["hr"]);
  assert.equal(hr.total, 3);
  assert.deepEqual(hr.jobs.map((job) => job.title).sort(), list.slice(0, 3).sort());
  // The same list for someone who typed it, and another list for another choice. The shop job on the CV decides nothing.
  assert.deepEqual(await see(["own:HR"]), hr);
  assert.deepEqual((await see(["operations"])).jobs.map((job) => job.title), ["Operations Associate"]);
  assert.equal((await see(["sales"])).total, 0);
});

test("the list is the one they get after signing up", async () => {
  const signedUp = { from: (table: string) => table === "public_job_feed" ? (server().db as { from: (t: string) => unknown }).from(table)
    : (visitorDb(server().db, visitor) as { from: (t: string) => unknown }).from(table) } as never;
  const page = await readJobs(signedUp, "alex", new URLSearchParams("today=1"), register);
  const found = await jobsForVisitor(server().db, visitor, register);
  assert.equal(page.total, found.total);
  assert.deepEqual(page.rows.map((row) => row.url), found.jobs.map((job) => job.url));
});

test("with no new match the internships and older adverts are named as such, then what comes closest", async () => {
  const later = await jobsForVisitor(server(adverts.filter((job) => ["5", "6"].includes(job.external_id))).db, visitor, register);
  assert.equal(later.kind, "later");
  assert.equal(later.total, 0);
  assert.equal(later.jobs.length, 2);
  const closest = await jobsForVisitor(server([advert(8, "Software Engineer", body + " You need 3 years of experience.")]).db, visitor, register);
  assert.equal(closest.total, 0);
  assert.equal(closest.kind, "closest");
  assert.ok(closest.jobs.every((job) => job.reason));
  assert.deepEqual(await jobsForVisitor(server([]).db, visitor, register), { total: 0, kind: "closest", jobs: [] });
});

test("the stand-in for a person's tables answers only with what the visitor gave", async () => {
  const { db, asked } = server();
  const own = visitorDb(db, visitor) as never as { from: (table: string) => { select: (c: string) => { eq: (a: string, b: string) => { maybeSingle: () => { throwOnError: () => Promise<{ data: unknown }> } } } } };
  const one = async (table: string) => (await own.from(table).select("*").eq("user_id", "someone else").maybeSingle().throwOnError()).data;
  assert.deepEqual(await one("master_cvs"), { text: readable(CV) });
  const settings = await one("user_settings") as { eligibility: { yearsExperience: number; rightToWork: { status: string } }; preferences: { targetRoles: string[] } };
  assert.equal(settings.eligibility.yearsExperience, 1);
  assert.equal(settings.eligibility.rightToWork.status, "time_limited");
  assert.deepEqual(settings.preferences.targetRoles, rolesToSave(["software"]));
  for (const table of ["applications", "cv_profiles", "company_rules", "apply_jobs", "anything"]) assert.equal(await one(table), null);
  assert.deepEqual(asked, [], "the database was not asked at all");
  const feed = (visitorDb(db, visitor) as never as { from: (table: string) => object }).from("public_job_feed");
  assert.deepEqual(Object.keys(feed), ["select"], "the public list can be read, not changed");
});

test("a busy server reads the public list once in ten minutes, and gives every person their own answer", async () => {
  feedCache.keepFor = 600_000;
  try {
    const { db, reads } = server();
    const first = await jobsForVisitor(db, visitor, register);
    const cost = reads();
    assert.ok(cost > 1);
    assert.deepEqual(await jobsForVisitor(db, visitor, register), first);
    assert.equal(reads(), cost);
    // Another person, another answer, from the same adverts.
    const senior = await jobsForVisitor(db, { ...visitor, years: "6+", status: "full" }, register);
    assert.notDeepEqual(senior.jobs.map((job) => job.url), first.jobs.map((job) => job.url));
    mock.timers.enable({ apis: ["Date"], now: Date.now() + 601_000 });
    await jobsForVisitor(db, visitor, register);
    assert.ok(reads() > cost, "read again after ten minutes");
  } finally {
    mock.timers.reset();
    feedCache.keepFor = 0;
    feedCache.pages.clear();
    feedCache.texts.clear();
  }
});

test("no text can keep the server busy: what took minutes takes less than a blink", async () => {
  const quick = (what: string, run: () => unknown) => { const at = performance.now(); run(); assert.ok(performance.now() - at < 500, what); };
  // The dates of a job with forty dashes, a skills line with 19,000 spaces, and the plain cases beside them.
  quick("dashes", () => assert.equal(undated("Shop 2020 - 2021 " + "- ".repeat(400) + "x"), "Shop - " + "- ".repeat(400) + "x"));
  assert.equal(undated("Corner Shop, London | Jan 2020 - Mar 2021"), "Corner Shop, London");
  assert.equal(undated("Analyst - Acme (2019 to present)"), "Analyst - Acme");
  quick("spaces", () => skillsFromCv("SKILLS\nSkills: Python" + " ".repeat(19_000) + "x, SQL"));
  assert.deepEqual(skillsFromCv("SKILLS\nSkills: SQL (PostgreSQL, MySQL), Auth (JWT, OAuth 2.0)").map((skill) => skill.name), ["SQL", "PostgreSQL", "MySQL", "JWT", "OAuth"]);
  // A long line is read in parts of whole words, and nothing is lost or joined.
  assert.equal(readable("SKILLS\n  Python,\t\tSQL   React\n\n\n\nAWS"), "SKILLS\n Python, SQL React\n\nAWS");
  const words = Array.from({ length: 3000 }, (_, i) => "word" + i).join(" ");
  const parts = readable(words).split("\n");
  assert.ok(parts.every((part) => part.length <= 1000));
  assert.deepEqual(parts.join(" ").split(/ +/), words.split(" "));
  assert.equal(readable("x".repeat(2500)).split("\n").length, 3);
  const found = await jobsForVisitor(server().db, { ...visitor, cv: CV.replace("React, AWS", "React,   AWS/GCP/Azure/IBM/Oracle") + "\nShop 2020 - 2021 " + "- ".repeat(300) + "x" }, register);
  assert.equal(found.total, 2, "and the jobs are still found");
});

test("the route: only from our own page, only a whole answer, a limit on tries, and no copy of the CV in the log", async () => {
  let made = 0;
  // No session is read here: a visitor has none.
  mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url).href, { namedExports: { createClient: () => { throw new Error("asked who is signed in"); } } });
  mock.module("@supabase/supabase-js", { namedExports: { createClient: () => { made++; return server().db; } } });
  const { NextRequest } = await import("next/server.js");
  const { POST } = await withServerOnly(() => import("../src/app/api/try/route.ts"));
  const ask = (given: unknown, headers: Record<string, string> = {}) => POST(new NextRequest("https://www.jobhuntz.app/api/try", {
    method: "POST", body: typeof given === "string" ? given : JSON.stringify(given), headers: { "sec-fetch-site": "same-origin", "x-real-ip": "192.0.2.1", ...headers },
  }));
  const log: string[] = [];
  for (const name of ["log", "info", "warn", "error"] as const) mock.method(console, name, (...parts: unknown[]) => void log.push(parts.join(" ")));
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
  try {
    delete process.env.SUPABASE_SECRET_KEY;
    assert.equal((await ask(visitor)).status, 503);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SECRET_KEY = "test";
    const good = await ask(visitor, { "x-real-ip": "192.0.2.2" });
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("cache-control"), "no-store");
    assert.equal((await good.json()).total, 2);
    assert.equal(made, 1);

    assert.equal((await ask(visitor, { "sec-fetch-site": "cross-site", "x-real-ip": "192.0.2.3" })).status, 403);
    assert.equal((await ask("{broken", { "x-real-ip": "192.0.2.3" })).status, 400);
    assert.equal((await ask({ ...visitor, cv: "" }, { "x-real-ip": "192.0.2.3" })).status, 400);
    assert.equal((await ask(visitor, { "content-length": "900000", "x-real-ip": "192.0.2.3" })).status, 413);
    assert.equal(made, 1, "a refused request never reaches the database");

    // Empty requests are not counted, so nobody can close this for others with them.
    for (let i = 0; i < 500; i++) assert.equal((await ask({}, { "x-real-ip": "192.0.2.4" })).status, 400);
    let last = await ask(visitor, { "x-real-ip": "192.0.2.4" });
    for (let i = 0; i < 25 && last.status === 200; i++) last = await ask(visitor, { "x-real-ip": "192.0.2.4" });
    assert.equal(last.status, 429);
    assert.match((await last.json()).error, /Wait \d+ minutes?, or make a free account/);
    assert.equal(made, 21, "twenty tries in ten minutes");
    assert.equal((await ask(visitor, { "x-real-ip": "192.0.2.5" })).status, 200, "someone else is not held up");
    assert.doesNotMatch(log.join("\n"), /Alex|Corner Shop|192\.0\.2/);
  } finally {
    mock.restoreAll();
    for (const [name, value] of [["NEXT_PUBLIC_SUPABASE_URL", saved.url], ["SUPABASE_SECRET_KEY", saved.key]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("blank lines containing spaces collapse like empty lines before the checks", () => {
  assert.equal(readable("Ada\n"+" \n".repeat(10000)+"SQL"),"Ada\n\nSQL");
});

test("contact towns only, including ambiguous names and London boroughs", async () => {
  const {contactTown,near} = await import("../src/lib/jobPlace.ts");
  for (const town of ["Bath","Sale","Bury","Reading","Lincoln"]) {
    assert.equal(contactTown("Robin "+town+" | robin@example.test"),null);
    assert.equal(contactTown("Robin Oak\nLocation: "+town+", UK"),town);
    assert.equal(contactTown("Robin Oak\n"+town+" | robin@example.test"),town);
    assert.equal(near(town+" books",town),false);
  }
  assert.equal(contactTown("Ella Brook\nEXPERIENCE\nOrchard, London"),null);
  assert.equal(contactTown("Ella Brook\nEngineer, Manchester | 2023 to 2026"),null);
  assert.equal(near("Camden, UK","London"),true);
  assert.equal(near("Salford","Manchester"),true);
  assert.equal(near("London, Ontario","London"),false);
});

test("800 adverts keep their identities when a CV town changes the order", async () => {
  const {contactTown,orderJobs} = await import("../src/lib/jobPlace.ts");
  const jobs=Array.from({length:800},(_,id)=>({id,location:["Bristol","Salford","Camden","Bradford","Remote"][id%5]}));
  for (const [header,first] of [["Manchester",1],["London",2],["Leeds",3],["",0],["Manchester, UK",1]] as const) {
    const cv="Rowan Elm\n"+header+" | rowan@example.test\nEXPERIENCE\nAssistant, Blue Lane, Bristol";
    const town=contactTown(cv);
    const after=orderJobs(jobs,town,"near");
    assert.equal(after[0].id,first);
    assert.deepEqual(after.map(r=>r.id).sort((a,b)=>a-b),jobs.map(r=>r.id));
    assert.equal(orderJobs(jobs,town,"remote")[0].id,4);
    assert.deepEqual(orderJobs(jobs,town,"anywhere"),jobs);
  }
});

test("pay is verbatim and matches name only shared skills, up to four", async()=>{
  const {advertPay,skillLine}=await import("../src/lib/jobPlace.ts");
  assert.equal(advertPay("Salary: £30,000 to £36,000 per annum."),"£30,000 to £36,000 per annum");
  assert.equal(advertPay("Pay: £12.50 an hour"),"£12.50 an hour");
  assert.equal(advertPay("FTSE 200 with a training budget of £3,000"),"");
  assert.equal(skillLine(["SQL","AWS","React","Python","Docker","Git"]),"SQL, AWS, React, Python and 2 more");
  const found=await jobsForVisitor(server([advert(1,"Software Engineer",body+" Salary: £45,000 per year. Also Rust.")]).db,visitor,register);
  assert.equal(found.jobs[0].pay,"£45,000 per year");
  assert.match(found.jobs[0].skills!,/Python/);
  assert.doesNotMatch(found.jobs[0].skills!,/Rust|TypeScript/);
});

test("visitor ordering is applied before three are shown, without changing the total",async()=>{
  const local={...visitor,cv:CV.replace("London |","Manchester |")};
  const jobs=["Bristol","Reading","London","Salford","Remote"].map((location,i)=>({
    ...advert(201+i,"Software Engineer",body,i+1), location:location+", UK",
  }));
  for(const [order,first] of [["near","Salford"],["remote","Remote"],["anywhere","Bristol"]]){
    const found=await jobsForVisitor(server(jobs).db,local,register,order);
    assert.equal(found.total,5);
    assert.equal(found.jobs[0].location,first+", UK");
  }
});

test("no town from employers, interests or a skill, and no salary from a perk",async()=>{
  const {contactTown,advertPay,near}=await import("../src/lib/jobPlace.ts");
  assert.equal(contactTown("Lou Pine\nPrevious roles\nMaple House | Manchester, UK"),null);
  assert.equal(contactTown("Lou Pine\nReading | Bath | Walking"),null);
  assert.equal(contactTown("Chris Wood\nLocation: City of London"),"City of London");
  assert.equal(contactTown("Lou Pine\nLondon, UK\nWork Experience\nSalford, UK"),"London");
  assert.equal(near("Reading, Berkshire","Reading"),true);
  assert.equal(near("Croydon (hybrid)","London"),true);
  assert.equal(advertPay("Our salary sacrifice scheme saves up to £200 each year."),"");
  assert.equal(advertPay("Pay: up to £15.20 per hour plus tips."),"up to £15.20 per hour");
  assert.equal(advertPay("Salary £30k to £40k depending on experience."),"£30k to £40k");
});

test("pay needs a label in this clause or a standalone range or rate",async()=>{
  const {advertPay}=await import("../src/lib/jobPlace.ts");
  const cases=[
    ["Our customers earn £2m a year",""],
    ["£500 per year learning allowance",""],
    ["manage £50,000 per month in ad spend. Salary: £29,000","£29,000"],
    ["We help shops save £10,000 per year",""],
    ["OTE £60,000 per year. Base £30,000","£30,000"],
    ["competitive pay and £1,500 home office setup",""],
    ["Refer a friend and earn £500",""],
    ["£30,000 monthly","£30,000 monthly"],
    ["£11.44 - £12.60 p/h","£11.44 - £12.60 p/h"],
    ["Benefits package and salary: £32,000","£32,000"],
    ["£25,000 to £32,000","£25,000 to £32,000"],
    ["Base salary £30,000, OTE £60,000","£30,000"],
    ["Salary: £29,000 plus commission",""],
    ["Salary: £31,000 plus £1,000 bonus",""],
    ["Salary: £31,000 with £300 equipment allowance",""],
    ["Salary: competitive. Paid £300 per day",""],
    ["Salary: £26,000 - £2m",""],
    ["Salary: £2 million per year",""],
  ];
  for(const [line,expected] of cases) assert.equal(advertPay(line),expected,line);
  for(const unit of ["m","mn","bn","million","billion"])
    for(const space of [""," "]) assert.equal(advertPay("Package: £2"+space+unit+" a year"),"");
});

test("pay across nursing, driving, kitchens, schools, shops and payroll",async()=>{
  const {advertPay}=await import("../src/lib/jobPlace.ts");
  const cases=[
    ["Ward nurse. Salary: £34,000 per annum","£34,000 per annum"],
    ["Nurse relocation package £2,500",""],
    ["Nurse pay: £500 in registration fees",""],
    ["Care assistant. Wage £13.20 hourly","£13.20 hourly"],
    ["Driver rate: £150 per day","£150 per day"],
    ["Drivers earn £850 per week",""],
    ["Van driver. Fuel allowance: £75 a week",""],
    ["Driver referral pay £450",""],
    ["Commis chef\n£13 to £16 per hour","£13 to £16 per hour"],
    ["Chef managing a budget of £90,000 per year",""],
    ["Chef. Base: £27,500","£27,500"],
    ["Teacher\nSalary: from £31,650 per annum","from £31,650 per annum"],
    ["Teacher learning package £950 a year",""],
    ["School funding package: £240,000",""],
    ["Shop manager. Revenue of £3mn a year",""],
    ["Retail assistant. Pay £12.50 an hour","£12.50 an hour"],
    ["Shop assistant wellness package £300",""],
    ["Payroll clerk. Compensation: £33k","£33k"],
    ["Payroll savings package £75,000",""],
    ["Payroll assistant. Paid £16 per hour",""],
  ];
  for(const [line,expected] of cases) assert.equal(advertPay(line),expected,line);
});

test("card evidence ignores negation on either side, in either document",async()=>{
  const {feedEvidence}=await import("../src/lib/agent/feedEvidence.ts");
  const shared=(cv:string,ad:string)=>feedEvidence("SKILLS\n"+cv,[],true).shared(ad);
  for(const [name,line] of [
    ["Java","No Java needed"],["Java","Java is not required"],["Java","We moved away from Java"],
    ["React","We do not use React"],["Customer service","No prior customer service experience required"],
    ["Java","no Java used"],["Java","We never use Java"],["Java","Python instead of Java"],
    ["Java","Java instead of Python"],["Java","Work without Java"],["Java","Java is never used"],
    ["Java","Java isn't needed"],["Excel","No Excel experience necessary"],
  ]) {
    assert.deepEqual(shared(name,line),[],line);
    assert.deepEqual(shared(line,name),[],line);
  }
  assert.deepEqual(shared("Java","No travel needed. We use Java."),["Java"]);
  assert.deepEqual(shared("Java","Java is required; no previous employment needed."),["Java"]);
});

test("ambiguous words need capitals and a name context on both sides",async()=>{
  const {feedEvidence}=await import("../src/lib/agent/feedEvidence.ts");
  for (const [name,line] of [
    ["React","react quickly"],["Go","go the extra mile"],["Excel","excel in your career"],
    ["Express","Express delivery"],["Spring","in the spring"],["Teams","works in teams"],
    ["Go","Go the extra mile"],["Excel","Excel in your career"],["React","React quickly to complaints"],
    ["Word","Word of mouth matters"],["Access","Access to a car"],["Swift","Swift service"],
    ["Rust","Rust removal"],["Spark","Spark a conversation"],["Spring","Spring term"],
    ["Teams","Teams work together"],["Express","Express yourself"],["Word","Give your word"],
  ]) {
    const list=feedEvidence("SKILLS\n"+name,[],true);
    assert.deepEqual(list.shared(line),[],line);
    assert.deepEqual(feedEvidence("SKILLS\n"+line,[],true).shared(name),[],line);
    assert.deepEqual(list.shared("Experience using "+name+" is required."),[name],name);
  }
});

test("the contact address can include a postcode but cannot be a surname or workplace",async()=>{
  const {contactTown}=await import("../src/lib/jobPlace.ts");
  assert.equal(contactTown("London, SE1 7AB | email"),"London");
  assert.equal(contactTown("12 High Street, Leeds LS1 4AB"),"Leeds");
  assert.equal(contactTown("MICHAEL\nBOLTON"),null);
  assert.equal(contactTown("Michael\nBolton\nmichael@example.test"),null);
  assert.equal(contactTown("Current role\nBarista, Costa\nLeeds, UK"),null);
  assert.equal(contactTown("Alex Oak\nLondon, UK\nCurrent role\nBarista, Costa\nLeeds, UK"),"London");
});

test("area and alternative towns are local, remote exclusions and overseas work are not remote UK",async()=>{
  const {near,orderJobs}=await import("../src/lib/jobPlace.ts");
  for(const label of ["Central London","London Area, United Kingdom","London or Leeds"]) assert.ok(near(label,"London"),label);
  assert.ok(near("London or Leeds","Leeds"));
  assert.ok(near("Manchester City Centre","Manchester"));
  const labels=["Not fully remote","remote not available","Remote (Germany)","Remote (Canada)","London","UK Remote","Remote (UK)","Remote"];
  assert.deepEqual(orderJobs(labels.map(location=>({location})),"Leeds","remote").map(r=>r.location),[...labels.slice(5),...labels.slice(0,5)]);
});

test("an explicit base beside OTE is separate from the sales target",async()=>{
  const {advertPay}=await import("../src/lib/jobPlace.ts");
  assert.equal(advertPay("Base £30,000 + OTE £60,000"),"£30,000");
  assert.equal(advertPay("OTE £60k (base £30k)"),"£30k");
  assert.equal(advertPay("OTE salary £60k"),"");
  assert.equal(advertPay("Base £31,000 with a bonus"),"");
});

test("a list prefix or a final capital alone cannot turn prose into a tool",async()=>{
  const {feedEvidence}=await import("../src/lib/agent/feedEvidence.ts");
  const list=feedEvidence("SKILLS\nGo, React, Excel, Word, Teams, Spring",[],true);
  for(const line of ["Skills: Go the extra mile","Starts in the Spring","We have many Teams","Go and Get things done","We need you to React quickly","Experience in the Spring"]) assert.deepEqual(list.shared(line),[],line);
  assert.deepEqual(list.shared("Microsoft Teams and Excel"),["Excel","Teams"]);
});
