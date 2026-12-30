import { bestOfThree } from "./support/timing.ts";
// JH-130: the public list of graduate and junior jobs at licensed sponsors. Every employer, advert
// and link here is made up. The page states facts about employers' adverts, so the traps matter most.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withServerOnly } from "./support/serverOnly.mjs";
import { isEarly, isPlacement, kindOf, placesIn, whatItSays } from "../src/lib/publicJobRules.ts";

mock.module("next/cache", { namedExports: { unstable_cache: (read: unknown) => read } });
const { readPublicJobs } = (await withServerOnly(() => import("../src/lib/publicJobs.ts"))) as typeof import("../src/lib/publicJobs.ts");

// ── Which titles ─────────────────────────────────────────────────────────────

test("graduate, junior, trainee, apprentice, intern and placement titles are kept", () => {
  for (const title of [
    "Graduate Software Engineer", "Software Engineer - Graduates 2027", "Software Engineer, New Grad", "Quantitative Developer/Researcher, Graduate",
    "Graduate Management Consultant", "Graduate Consultant", "Graduate Sales Executive", "Early Careers Programme 2027", "Graduate Talent Programme", "Junior Sourcing Analyst",
    "Junior iOS Engineer", "Software Engineer (Junior)", "Junior/Mid Backend Developer", "Junior Accounts Assistant", "Junior Site Engineer",
    "Entry Level Data Analyst", "Associate Consultant - Entry-Level Technology Consulting",
    "Trainee Accountant", "Management Trainee", "Apprentice Electrician", "Software Developer Apprenticeship", "Apprentice Support Engineer",
    "Software Engineer, Intern", "2027 - Internship, Data Engineering", "Intern, Robotics", "Summer Internship Programme",
    "Industrial Placement - Marketing", "Placement, Client Service, 2027", "Data Science Placement", "Placement Student (12 months)",
    "Associate Software Engineer", "Associate Data Scientist",
  ]) assert.equal(isEarly(title), true, title);
});

test("a word inside another word is not that word", () => {
  for (const title of [
    "Internal Auditor", "International Tax Associate", "Software Developer - Internal Compute Frameworks", "Enterprise Account Executive - International",
    "Internet Banking Engineer", "Kernel Internals Engineer", "Postgraduate Research Fellow", "Undergraduate Admissions Tutor",
  ]) assert.equal(isEarly(title), false, title);
});

test("senior jobs stay out, whatever else the title says", () => {
  for (const title of [
    "Senior Graduate Programme Specialist", "Junior to Senior Software Engineer", "Lead, Intern Programme", "Head of Graduates", "Graduate Team Leader",
    "Principal Associate Software Engineer", "Staff Engineer, Internship Platform", "Director of Early Careers", "Graduate Product Manager", "Sr Associate Data Engineer",
    "Chief of Staff, Placement Year", "VP, Entry Level Sales",
  ]) assert.equal(isEarly(title), false, title);
});

test("people who hire or look after graduates, things called junior, and waiting lists are not graduate jobs", () => {
  for (const title of [
    "Graduate Recruiter", "Graduate Recruitment Partner", "Early Careers Recruiter", "Graduate Talent Acquisition Partner", "Graduate Talent Coordinator", "Graduate Resourcing Officer", "Campus and Intern Recruitment Coordinator",
    "Graduate Programme Coordinator", "Early Careers Partner", "Internship Programme Officer", "Placement Officer", "Student Placements Coordinator",
    "Apprenticeship Coach", "Apprentice Tutor", "Graduate Careers Adviser", "Graduate Admissions Officer",
    "Private Placement Analyst", "Product Placement Executive", "Insurance Placement Broker",
    "Junior School Teacher", "Caretaker - Junior Site", "Product Owner, Junior ISA", "Early Careers Waitlist 2027", "Graduate Talent Pool",
  ]) assert.equal(isEarly(title), false, title);
});

test("internships and placements have their own group", () => {
  for (const title of ["Software Engineer, Intern", "Summer Internships 2027", "Industrial Placement - Marketing", "Placement, Client Service, 2027"]) assert.equal(isPlacement(title), true, title);
  for (const title of ["Graduate Software Engineer", "Junior Internal Tools Developer", "Trainee Accountant", "Apprentice Electrician"]) assert.equal(isPlacement(title), false, title);
});

test("each title has one kind, and an unclear one is Business and other", () => {
  const kinds = {
    software: ["Graduate Software Engineer", "Junior Developer", "Junior Python Developer", "Associate Software Engineer - AI Platform", "Junior iOS Engineer", "Platform Engineering Intern",
      "2027 - Internship, Infrastructure Engineer", "Cyber Security Graduate", "Junior QA Engineer", "Front-End Developer (Junior)", "Graduate Quant Developer"],
    data: ["Associate Data Scientist", "Junior Data Analyst", "2027 - Internship, Business Data Analytics", "Machine Learning Intern", "Graduate AI Engineer", "Quantitative Researcher Intern", "Graduate Data Engineer"],
    business: ["Graduate Management Consultant", "Junior Business Developer", "Trainee Accountant", "Graduate Civil Engineer", "Graduate Sales Engineer", "Junior Studios Assistant", "Data Centre Technician Apprentice",
      "Graduate Data Protection Officer", "Junior Business Analyst", "Graduate Product Designer 2027"],
  };
  for (const [kind, titles] of Object.entries(kinds)) for (const title of titles) assert.equal(kindOf(title), kind, title);
});

test("places are short, name no country twice and start with the UK ones", () => {
  assert.deepEqual(placesIn("London, England, United Kingdom", "Oakline"), ["London"]);
  assert.deepEqual(placesIn("United Kingdom - London", "Oakline"), ["London"]);
  assert.deepEqual(placesIn("London, United Kingdom - Oakline", "Oakline"), ["London"]);
  assert.deepEqual(placesIn("Bristol, UK; Cambridge, UK; London (GB)", "Oakline"), ["Bristol", "Cambridge", "London"]);
  assert.deepEqual(placesIn("Paris, Berlin, London", "Oakline"), ["London", "Paris", "Berlin"]);
  assert.deepEqual(placesIn("Remote (UK)", "Oakline"), ["Remote"]);
  assert.deepEqual(placesIn("United Kingdom", "Oakline"), ["UK"]);
  assert.deepEqual(placesIn("Oakline UK", "Oakline"), ["UK"]);
  assert.deepEqual(placesIn("Cambridge UK", "Oakline"), ["Cambridge"]);
  assert.deepEqual(placesIn("London- United Kingdom", "Oakline"), ["London"]);
  assert.deepEqual(placesIn("Scotland", "Oakline"), ["Scotland"]);
  assert.deepEqual(placesIn("Stratford-upon-Avon", "Oakline"), ["Stratford-upon-Avon"]);
});

// ── What the advert says ─────────────────────────────────────────────────────

test("the advert says it can sponsor", () => {
  for (const line of [
    "Visa sponsorship is available for this role.", "We can sponsor visas", "- ✅ We can sponsor your visa", "We do sponsor visas!", "We offer visa sponsorship.",
    "- Visa sponsorship: Yes", "Relocation support and visa sponsorship where applicable", "We're proud to support visa sponsorship for candidates who need it.",
    "Sponsorship is available.", "We can sponsor visas for the UK (not Spain).", "This role is eligible for visa sponsorship.",
  ]) assert.equal(whatItSays("Graduate Engineer\nOakline · London\n\nYou will build things.\n" + line + "\nWe have a pension."), "yes", line);
  const mixed = "Visa sponsorship: We do sponsor visas! However, we aren't able to sponsor visas for every role and every candidate.";
  assert.equal(whatItSays(mixed), "yes");
});

test("the advert says no sponsorship", () => {
  for (const line of [
    "We cannot offer visa sponsorship for this role.", "Please note we cannot sponsor visas for this role", "- No visa sponsorship available", "Visa sponsorship: No",
    "You must have the right to work in the UK without sponsorship.", "All applicants must have the right to work in the UK without the need for sponsorship.",
    "Unfortunately, we are unable to provide visa sponsorship or support visa applications.", "We don't sponsor.", "Not eligible for visa sponsorship",
    "If you require visa sponsorship, we will not be able to progress your application.", "We are not accepting applications from candidates who currently require visa sponsorship.",
    "You hold a permanent right to work in the UK.", "We do not hold a sponsor licence.",
  ]) assert.equal(whatItSays("You will build things.\n" + line + "\nWe have a pension."), "no", line);
  // A clear no wins over a general yes.
  assert.equal(whatItSays("We can sponsor visas for engineers. We are unable to sponsor a visa for this role."), "no");
});

test("anything else is silent: no guess from words that only look like an answer", () => {
  for (const line of [
    "You must have the right to work in the UK.", "Applicants must be eligible to work in the UK.", "Do you require visa sponsorship?", "If you require visa sponsorship, please tell us.",
    "You will sponsor or lead programmes that inspire the team.", "The exec sponsor who's gone quiet doesn't trust the new flow.", "We will sponsor you through your ACA qualification.",
    "Sponsorship for professional qualifications is available.", "Our AI helps to protect British citizens.", "Eligibility depends on citizenship or permanent residency status.",
    "We support Visa and Mastercard payments.", "We cannot sponsor SC clearance.", "We can sponsor visas for some roles.", "Visa sponsorship is available for senior roles.",
    "We are unable to obtain sponsorship for candidates who have citizenship from certain countries.", "Build executive sponsorship with new customers.", "",
  ]) assert.equal(whatItSays("You will build things.\n" + line + "\nWe have a pension."), "silent", line);
});

test("no advert can keep the server busy", () => {
  for (const text of ["visa not need " + "not need ".repeat(1600), "if you need sponsor, " + "sponsor , ".repeat(1400), "visa sponsorship" + " ".repeat(14_000) + "x"]) {
    const ms = bestOfThree(() => {
      whatItSays(text);
    });
    assert.ok(ms < 500, text.slice(0, 30));
  }
  assert.equal(whatItSays("You will build things, ".repeat(300) + "and we cannot offer visa sponsorship"), "no", "a text without full stops is read to its end");
});

// ── Reading the list ─────────────────────────────────────────────────────────

const NOW = Date.parse("2026-12-28T09:00:00Z");
const ago = (days: number, hours = 0) => new Date(NOW - days * 86_400_000 - hours * 3_600_000).toISOString();
const offers = "Build and test our product.\nVisa sponsorship is available for this role.";
const refuses = "Build and test our product.\nWe cannot offer visa sponsorship for this role.";
const quiet = "Build and test our product.\nYou must have the right to work in the UK.";
let id = 0;
type Row = { url: string; company: string; title: string; location: string; posted_at: string | null; refreshed_at: string; description: string; board: string };
const advert = (title: string, over: Partial<Row> = {}): Row => ({
  url: `https://jobs.ashbyhq.com/oakline/${++id}`, company: "Oakline", title, location: "London, UK", posted_at: ago(3), refreshed_at: ago(0, 4), description: quiet, board: "ashby", ...over,
});
const onRegister = (company: string) => (company.startsWith("Unlisted") ? "Not found on the UK sponsor register. Check the company's legal name." : "On the UK sponsor register (checked 23 December 2026)");

// Answers like PostgREST: the same filters, at most 1,000 rows, and only the columns asked for.
function server(rows: Row[], fail?: (columns: string) => boolean) {
  const asked: { columns: string; urls?: string[] }[] = [];
  const db = {
    from(table: string) {
      assert.equal(table, "public_job_feed", "only the public list is read");
      return {
        select(columns: string) {
          const ask: { columns: string; urls?: string[] } = { columns };
          asked.push(ask);
          let found = [...rows], range = [0, 999];
          const query = {
            gte(column: "refreshed_at", from: string) { found = found.filter((row) => row[column] >= from); return query; },
            or(filters: string) {
              const words = filters.split(",").map((filter) => /^title\.ilike\.%(.+)%$/.exec(filter)![1].toLowerCase());
              found = found.filter((row) => words.some((word) => row.title.toLowerCase().includes(word)));
              return query;
            },
            in(_: string, urls: string[]) { ask.urls = urls; found = found.filter((row) => urls.includes(row.url)); return query; },
            order(column: keyof Row) { found.sort((a, b) => String(a[column]).localeCompare(String(b[column]))); return query; },
            range(from: number, to: number) { range = [from, Math.min(to, from + 999)]; return query; },
            abortSignal: () => query,
            async throwOnError() {
              if (fail?.(columns)) throw new Error("database unavailable");
              return { data: found.slice(range[0], range[1] + 1).map((row) => Object.fromEntries(columns.split(",").map((name) => [name, row[name as keyof Row]]))) };
            },
          };
          return query;
        },
      };
    },
  };
  return { db: db as never, asked };
}
const read = async (rows: Row[]) => (await readPublicJobs(server(rows).db, onRegister, NOW)).jobs;

test("a job is listed only when it is fresh, early, from a register employer and not over six months old", async () => {
  const jobs = await read([
    advert("Graduate Software Engineer"),
    advert("Graduate Tester", { refreshed_at: ago(1, 13) }), // not seen for 37 hours: it may be closed
    advert("Software Engineer"),
    advert("Internal Auditor"),
    advert("Graduate Recruiter"),
    advert("Graduate Analyst", { company: "Unlisted Labs" }),
    advert("Junior Developer", { posted_at: ago(200) }),
    advert("Junior Designer", { posted_at: null }),
  ]);
  assert.deepEqual(jobs.map((job) => job.title), ["Graduate Software Engineer", "Junior Designer"]);
});

test("each job carries what its own advert says, and internships are marked", async () => {
  const jobs = await read([
    advert("Graduate Software Engineer", { description: offers }), advert("Junior Data Analyst", { description: refuses }), advert("Trainee Accountant"), advert("Software Engineer Intern", { description: offers }),
  ]);
  assert.deepEqual(Object.fromEntries(jobs.map((job) => [job.title, [job.says, job.kind, job.placement]])), {
    "Graduate Software Engineer": ["yes", "software", false], "Junior Data Analyst": ["no", "data", false], "Trainee Accountant": ["silent", "business", false], "Software Engineer Intern": ["yes", "software", true],
  });
});

test("an advert that is senior by its own words, or has no text left to read, is not listed", async () => {
  const jobs = await read([
    advert("Associate Software Engineer", { description: "Seniority level: Mid-Senior level\nBuild our product." }),
    advert("Associate Data Scientist", { description: "You have at least 7 years of experience with models." }),
    advert("Junior Solutions Architect"),
    advert("Associate Data Engineer", { description: "  " }),
    advert("Junior Developer", { description: "Up to 4 years experience in a similar role." }),
    advert("Software Engineer, New Grad", { description: "Pay: £80,000 a year.\nYou will graduate in 2027." }),
  ]);
  assert.deepEqual(jobs.map((job) => job.title).sort(), ["Junior Developer", "Software Engineer, New Grad"]);
});

test("the same job in several cities is one row, newest first, and two answers are never joined", async () => {
  const jobs = await read([
    advert("Graduate Engineer", { location: "Manchester, UK", posted_at: ago(9) }),
    advert("Trainee Analyst", { posted_at: ago(5) }),
    advert("Graduate Engineer", { location: "London, England", posted_at: ago(2), url: "https://jobs.ashbyhq.com/oakline/newest" }),
    advert("Graduate  engineer", { location: "London", posted_at: ago(4) }),
    advert("Graduate Engineer", { location: "Leeds", posted_at: ago(1), description: refuses }),
    advert("Graduate Engineer", { location: "Leeds", posted_at: ago(1), company: "Fernhill" }),
  ]);
  assert.deepEqual(jobs.map((job) => [job.company, job.title, job.place, job.says]), [
    ["Oakline", "Graduate Engineer", "Leeds", "no"],
    ["Fernhill", "Graduate Engineer", "Leeds", "silent"],
    ["Oakline", "Graduate Engineer", "London, Manchester", "silent"],
    ["Oakline", "Trainee Analyst", "London", "silent"],
  ]);
  assert.equal(jobs[2].url, "https://jobs.ashbyhq.com/oakline/newest");
  const [many] = await read(["Leeds", "York", "Bath", "Hull", "Paris"].map((location) => advert("Trainee Buyer", { location })));
  assert.equal(many.place, "Leeds, York and 3 more");
});

test("the page gets no advert text, and days instead of times", async () => {
  const { jobs, checked } = await readPublicJobs(server([advert("🚀 Graduate Engineer ", { description: offers + "\nSecret words." })]).db, onRegister, NOW);
  assert.deepEqual(Object.keys(jobs[0]).sort(), ["company", "kind", "place", "placement", "posted", "says", "title", "url"]);
  assert.doesNotMatch(JSON.stringify(jobs), /Secret words|Build and test/);
  assert.equal(jobs[0].title, "Graduate Engineer");
  assert.equal(jobs[0].posted, "2026-12-25");
  assert.equal(checked, "2026-12-28");
  // One part of last night's refresh failed: the page gives the day on which all of its jobs were seen.
  const mixed = await readPublicJobs(server([advert("Graduate Engineer"), advert("Trainee Analyst", { refreshed_at: "2026-12-27T05:10:00Z" })]).db, onRegister, NOW);
  assert.deepEqual([mixed.jobs.length, mixed.checked], [2, "2026-12-27"]);
});

test("texts are read last, only for the jobs that are left, fifty at a time and 250 at most", async () => {
  // More titles than one answer holds, most of them from an employer that is not on the register.
  const rows = [
    ...Array.from({ length: 1500 }, (_, i) => advert(`Graduate Engineer ${i}`, { company: "Unlisted Labs" })),
    ...Array.from({ length: 260 }, (_, i) => advert(`Trainee Engineer ${i}`, { posted_at: ago(1 + i / 10) })),
    ...Array.from({ length: 300 }, (_, i) => advert(`Engineer ${i}`)),
  ];
  const { db, asked } = server(rows);
  const { jobs } = await readPublicJobs(db, onRegister, NOW);
  assert.equal(jobs.length, 250);
  assert.ok(jobs.every((job) => job.title.startsWith("Trainee")));
  assert.ok(!jobs.some((job) => job.title === "Trainee Engineer 259"), "the oldest are the ones left out");
  const titles = asked.filter((ask) => !ask.urls), texts = asked.filter((ask) => ask.urls);
  assert.ok(titles.length > 1 && titles.every((ask) => !ask.columns.includes("description")));
  assert.deepEqual(texts.map((ask) => ask.urls!.length), [50, 50, 50, 50, 50]);
  assert.ok(texts.every((ask) => ask.columns === "url,description"));
});

test("a failed read: a build gets an empty list, the running site gets the error, so the last good page stays", async () => {
  await assert.rejects(readPublicJobs(server([advert("Graduate Engineer")], (columns) => columns.includes("description")).db, onRegister, NOW));
  // The register file could not be read: that is a failure, not a day without jobs.
  await assert.rejects(readPublicJobs(server([advert("Graduate Engineer")]).db, () => null, NOW));

  let broken = true, made = 0;
  mock.module("@supabase/supabase-js", { namedExports: { createClient: () => { made++; return server([], () => broken).db; } } });
  const again = "../src/lib/publicJobs.ts?with-this-client";
  const { publicJobs: list } = await withServerOnly(() => import(again));
  const saved = { ...process.env };
  const warned = mock.method(console, "warn", () => {});
  const set = (over: Record<string, string | undefined>) => {
    for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SECRET_KEY", "NODE_ENV", "NEXT_PHASE"]) delete process.env[name];
    for (const [name, value] of Object.entries(over)) if (value !== undefined) process.env[name] = value;
  };
  const keys = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "test-key" };
  const none = { jobs: [], checked: null };
  try {
    set({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" });
    assert.deepEqual(await list(), none, "a build without keys");
    assert.equal(made, 0);
    set({ ...keys, NODE_ENV: "production", NEXT_PHASE: "phase-production-build" });
    assert.deepEqual(await list(), none, "a build while the database is down");
    set({ NODE_ENV: "development" });
    assert.deepEqual(await list(), none, "a computer without keys");
    set({ ...keys, NODE_ENV: "production" });
    await assert.rejects(list(), /database unavailable/);
    set({ NODE_ENV: "production" });
    await assert.rejects(list());
    set({ ...keys, NODE_ENV: "production" });
    broken = false;
    assert.deepEqual(await list(), none, "no jobs today is an answer, not an error");
    assert.doesNotMatch(warned.mock.calls.flatMap((call) => call.arguments).join(" "), /test-key/);
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    mock.restoreAll();
  }
});
