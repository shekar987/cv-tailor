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
  assert.match(found.jobs[0].reason, /The role and \d skills match your CV\./);
  assert.equal(found.jobs[0].sponsor, null);
  assert.match(found.jobs[1].sponsor!, /On the UK sponsor register/);
  assert.deepEqual(Object.keys(found.jobs[0]).sort(), ["age", "company", "location", "reason", "sponsor", "title", "url"]);
  assert.deepEqual([...new Set(asked)], ["public_job_feed"]);
});

test("a visitor who looks for a job outside software sees that kind only (JH-119)", async () => {
  const text = "You keep employee records and run onboarding and payroll in Excel and BambooHR. This is a permanent role.";
  const cv = CV.replace(/SKILLS\n.*/, "SKILLS\nExcel, Payroll, Onboarding, BambooHR, SQL");
  const list = ["Graduate HR Administrator", "People Operations Associate, UK", "Human Resources Assistant", "HR Manager", "HR Business Partner", "Head of People", "HR Systems Developer", "Operations Associate", "Sales Assistant", "Junior Software Engineer"];
  const fixtures = list.map((title, i) => advert(i + 1, title, text));
  const see = (roles: string[]) => jobsForVisitor(server(fixtures).db, { ...visitor, cv, roles }, register);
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

test("no town from employers, interests or a skill",async()=>{
  const {contactTown,near}=await import("../src/lib/jobPlace.ts");
  assert.equal(contactTown("Lou Pine\nPrevious roles\nMaple House | Manchester, UK"),null);
  assert.equal(contactTown("Lou Pine\nReading | Bath | Walking"),null);
  assert.equal(contactTown("Chris Wood\nLocation: City of London, UK"),"City of London");
  assert.equal(contactTown("Lou Pine\nLondon, UK\nWork Experience\nSalford, UK"),"London");
  assert.equal(near("Reading, Berkshire","Reading"),true);
  assert.equal(near("Croydon (hybrid)","London"),true);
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

test("only contact details before a heading or job give a town",async()=>{
  const {contactTown}=await import("../src/lib/jobPlace.ts");
  for (const text of ["Waiter\nLeeds","Branch manager, Tesco\nDerby","Waiter\nLeeds, UK","Branch manager, Tesco\nDerby, UK","Sam Elm\nLondon","Sam Elm\nSkills\nLondon, UK","Sam Elm\nSoftware Engineer\nManchester, UK"]) {
    assert.equal(contactTown(text),null,text);
  }
  assert.equal(contactTown("Sam Elm\nLocation: York"),"York","a line that says it is their place");
  assert.equal(contactTown("4 Mill Lane, York, YO1 7AA"),"York");
  assert.equal(contactTown("4 Mill Lane, York"),"York");
  assert.equal(contactTown("Sam Elm\nLondon | 020 7946 0000"),"London");
  assert.equal(contactTown("Sam Elm\nLeeds, West Yorkshire\nWaiter\nDerby, UK"),"Leeds");
});

test("London districts and explicit UK remote options come first",async()=>{
  const {near,orderJobs}=await import("../src/lib/jobPlace.ts");
  assert.ok(near("South East London","London"));
  const jobs=["York","Remote or Hybrid, London","Home based, remote UK","Remote or Hybrid, Berlin"].map(location=>({location}));
  assert.deepEqual(orderJobs(jobs,null,"remote"),[jobs[1],jobs[2],jobs[0],jobs[3]]);
});

test("the town is the person's own, on common CV layouts, and never an employer's or a school's",async()=>{
  const {contactTown}=await import("../src/lib/jobPlace.ts");
  const cases:[string,string|null][]=[
  ["Amy Cole\namy@x.test | 07700 900123\nTesco | Leeds, UK\nStore colleague",null],
  ["Amy Cole\nPreston | amy@x.test\nTesco | Leeds, UK","Preston"],
  ["Amy Cole\nWhitby | amy@x.test\nTesco | Leeds, UK",null],
  ["Amy Cole\n12 Elm Rd, Whitby, YO21 2AB\nTesco | Manchester, UK",null],
  ["Amy Cole\namy@x.test\nUniversity of Lincoln | Lincoln, UK",null],
  ["Amy Cole\namy@x.test\nBarts Health NHS Trust | London, UK",null],
  ["Amy Cole\namy@x.test\nJohn Lewis | Leeds | 0113 496 0000",null],
  ["Amy Cole\namy@x.test\nReferee: Dr Poe | Leeds | poe@x.test",null],
  ["Barry | 07700 900123 | barry@x.test",null],["Lincoln | lc@x.test",null],
  ["Amy Cole\nSoftware Engineer\nLondon | amy@x.test | 07700 900123","London"],
  ["Amy Cole\nRegistered Nurse (Adult)\n14 Oak Road, Leeds LS6 2AB | 07700 900123","Leeds"],
  ["CURRICULUM VITAE\nAmy Cole\nLondon | amy@x.test","London"],
  ["Will Cook\nLondon, UK | w@x.test","London"],
  ["Amy Cole\nLondon | amy@x.test | linkedin.com/in/amycole-developer","London"],
  ["Amy Cole\nLondon, UK | amy@x.test | Graduate visa until 2028","London"],
  ["Amy Cole\nHackney, London | amy@x.test","London"],
  ["Amy Cole\n14 Oak Road, Hackney, London E8 1AA","London"],
  ["Amy Cole\nFlat 2, 14 Oak Road, Leeds LS6 2AB","Leeds"],
  ["Amy Cole\nLondon E8 | amy@x.test","London"],["Amy Cole\nEast London, UK","London"],
  ["Amy Cole\nLondon - amy@x.test","London"],["Amy Cole\nLondon, amy@x.test, 07700 900123","London"],
  ["Amy Cole\n📍 London, UK","London"],["Amy Cole\nCambridge, Cambridgeshire","Cambridge"],
  ["Amy Cole\nSale, Cheshire | a@x.test","Sale"],
  ["Amy Cole\n\n\n\n\n\n\n\n\n\nLeeds | a@x.test","Leeds"],
  ["Amy Cole | London | amy@x.test","London"],
  ["Amy Cole\nBackend Engineer | London | amy@x.test","London"],
  ["Amy Cole\nLondon | a@x.test\nLeeds, UK",null],
  ["Amy Cole\nToronto, Canada | a@x.test",null],
  ["Amy Cole\namy@x.test\nTesco\nLeeds, UK",null],
  ["Amy Cole\nStore colleague\nLeeds, UK",null],
  ["Amy Cole\nTel: 07700 900123 | Email: amy@x.test | Address: London, UK","London"],
  ["SOMA SHEKAR\nFull Stack Engineer | London, UK | +44 7700 900123 | s@x.test","London"],
  ["Amy Cole\nPhone: 07700 900123\nEmail: amy@x.test\nLondon, UK","London"],
  ["Amy Cole\nLeeds, London | amy@x.test",null],["Amy Cole\nLocation: Manchester, London | a@x.test",null],
  ["Amy Cole\namy@x.test\nManager: Jo Poe | Leeds | 0113 496 0000",null],
  ["Amy Cole\nHR Assistant, BT | Leeds | amy@x.test",null],
  ["Amy Cole\nWalthamstow, London | amy@x.test","London"],["Amy Cole\nHeadingley, Leeds | amy@x.test","Leeds"],
  ["Amy Cole\n14 Oak Road, Headingley, Leeds, LS6 2AB","Leeds"],["Name: Amy Cole\nLocation: Leeds\nEmail: amy@x.test","Leeds"],
  ["Amy Cole\nLondon UK | amy@x.test","London"],["Amy Cole\nLondon, U.K. | amy@x.test","London"],
  ["Amy Cole\nRelocating to Leeds | amy@x.test",null],["Amy Cole\nLeeds University, Leeds | amy@x.test",null],
  ["Amy Cole",null],["",null]];
  for(const [cv,town] of cases) assert.equal(contactTown(cv),town,cv);
});

test("ordinary ways to write a place in an advert are understood",async()=>{
  const {near,orderJobs}=await import("../src/lib/jobPlace.ts");
  for(const [place,town,yes] of [["North London","London",1],["South London","London",1],["East London, UK","London",1],["London and Manchester","Manchester",1],["London & Remote","London",1],["UK-London","London",1],["London EC2","London",1],["London HQ","London",1],["GB-London","London",1],["Moorgate London","London",1],["New London","London",0],["London-based","London",1],["London + Remote","London",1],["Newport, Shropshire, UK","Cardiff",0],["Stratford, Warwickshire","London",0],["Toronto, Canada; London, UK","London",1],["Newcastle-upon-Tyne","Newcastle",1],["Barking and Dagenham","London",1],["London, Ontario","London",0],["Reading books","Reading",0]] as [string,string,number][]) assert.equal(near(place,town),!!yes,place);
  for(const [place,yes] of [["London & Remote",1],["WFH UK",1],["Home-based, UK",1],["Home based - EMEA",0],["UK - Remote (Flexible)",1],["Remote, Spain; Remote, United Kingdom",1],["Remote, Poland; Remote, Spain",0],["London, UK; Germany, Remote",0],["Remote - South England",1],["Remote, Great Britain",1],["Remote - UK based",1],["UK wide - remote",1],["Remote-friendly (UK)",1],["Remote (UK) - Preston",1],["Work from home",1],["Remote - US",0],["Remote (Germany)",0],["Not fully remote",0],["Remote UK & Ireland",0],["Hybrid, Leeds",0],["London",0]] as [string,number][])
    assert.equal(orderJobs([{location:"Elsewhere"},{location:place}],null,"remote")[0].location===place,!!yes,place);
});

test("a very long line does not keep the page busy",async()=>{
  const {contactTown}=await import("../src/lib/jobPlace.ts");
  const start=performance.now();
  for(const one of [" ","-","(","1","a","\t","@"]) for(const first of ["","1 "]) contactTown(first+one.repeat(19000)+"x@");
  assert.ok(performance.now()-start<500);
});

test("the closest jobs near a visitor are chosen before three are shown",async()=>{
  const local={...visitor,cv:CV.replace("London |","Leeds |")};
  const jobs=["London","Bristol","York","Remote","Leeds"].map((location,i)=>({
    ...advert(301+i,"Software Engineer - Rust",body,i+1), location:location+", UK",
  }));
  for(const [order,first] of [["near",["Remote, UK","Leeds, UK"]],["remote",["Remote, UK"]]] as const){
    const found=await jobsForVisitor(server(jobs).db,local,register,order);
    assert.equal(found.kind,"closest");
    assert.deepEqual(found.jobs.slice(0,first.length).map(j=>j.location),first);
  }
});
