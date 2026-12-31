import { bestOfThree, bestOfThreeAsync } from "./support/timing.ts";
// JH-150: a visitor checks one job they found somewhere else, without an account.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { withServerOnly } from "./support/serverOnly.mjs";
import { linkIn, titleIn, visitorCheck, NO_MATCH, type VisitorCheck } from "../src/lib/agent/visitorCheck.ts";
import { feedVerdict } from "../src/lib/agent/feedMatch.ts";
import { readable, visitorEligibility } from "../src/lib/agent/visitorJobs.ts";
import { rolesToSave } from "../src/lib/targetRole.ts";
import type { Visitor } from "../src/lib/visitor.ts";

const developer: Visitor = { roles: ["software"], years: "2", status: "full", cv: `Sam Reed
London | sam.reed@example.test

SKILLS
Python, FastAPI, SQL, AWS, Docker, TypeScript, React

EXPERIENCE
Backend Developer, Oakline, London, Jan 2024 - Present
• Built Python and FastAPI services on AWS.

EDUCATION
BSc Computer Science, 2023` };
const marketer: Visitor = { roles: ["marketing"], years: "2", status: "full", cv: `Ella Moss
Manchester

SKILLS
SEO, HubSpot, Copywriting, Email marketing, Google Analytics, Canva

EXPERIENCE
Marketing Executive, Larch, Manchester, 2024 - Present
• Ran email marketing in HubSpot.

EDUCATION
BA Marketing, 2023` };
const nurse: Visitor = { roles: ["own:Staff Nurse"], years: "2", status: "full", cv: `Grace Obi
London

PROFILE
Registered Nurse, NMC registered.

SKILLS
Patient care, Wound care, Medication administration, Infection prevention, Safeguarding

EXPERIENCE
Staff Nurse, City Hospital, London, 2024 - Present
• Gave patient care on a busy ward.

EDUCATION
BSc Nursing, 2023` };

// Real adverts are long, and one under 1,500 characters is read as a part of one.
const about = "\n\nAbout us\n" + "We are a friendly team in the middle of London with a garden on the roof and lunch together on Fridays. ".repeat(15);
const devAd = (extra = "", title = "Software Engineer") => `${title}\nOakline · London, UK\n\nWhat you will do\n- Build services in Python and SQL on AWS\n- Ship React screens with the team\n${extra}${about}`;
const marketingAd = `Marketing Executive\nLarch · Manchester, UK\n\nWhat you will do\n- Write copywriting and run email marketing in HubSpot\n- Improve our SEO with Google Analytics${about}`;
const nurseAd = `Staff Nurse\nCity Hospital · London\n\nWhat you need\n- You must be a Registered Nurse with current NMC registration\n- Patient care, wound care, infection prevention and safeguarding on a busy ward${about}`;
const check = (visitor: Visitor, text: string, more: object = {}) => visitorCheck(visitor, { text, ...more });
const all = (found: VisitorCheck) => [found.title, found.line, ...found.checks].join(" ");

test("only the right pair fits: nine pairs of three CVs and three adverts", () => {
  const people = { developer, marketer, nurse }, adverts = { developer: devAd(), marketer: marketingAd, nurse: nurseAd };
  for (const [who, visitor] of Object.entries(people)) for (const [what, text] of Object.entries(adverts)) {
    const found = check(visitor, text);
    assert.equal(found.answer, who === what ? "fits" : "open", `${who} and the ${what} advert: ${all(found)}`);
    if (who !== what) {
      assert.equal(found.line, NO_MATCH);
      // No match found is not a missing ability.
      assert.doesNotMatch(all(found), /you (?:do not|don't|lack)|does not show|missing/i);
    }
    // The wrong job chosen on the page before does not turn a nurse into a developer.
    if (who !== what) assert.notEqual(check({ ...visitor, roles: people[what as keyof typeof people].roles }, text).answer, "fits");
  }
  const wrong = check(marketer, devAd());
  assert.deepEqual([wrong.title, wrong.checks, wrong.job], ["We found nothing that rules you out", [], "Software Engineer"]);
  assert.match(check(developer, devAd()).line, /^The role and [4-7] skills match your CV, and we found nothing that rules you out\. Read the whole advert before you apply\.$/);
  // The nurse advert needs a registration only they can answer for.
  assert.equal(check(developer, nurseAd).title, "Check this first");
  assert.match(check(developer, nurseAd).checks[0], /The advert asks for .*NMC.*\?$/);
});

test("a visa stop says why, in the advert's words, and only to someone it stops", () => {
  const no = devAd("- Visa sponsorship is not available for this role.\n");
  const stop = check({ ...developer, status: "needs_sponsorship" }, no);
  assert.deepEqual([stop.answer, stop.title], ["stop", "This advert rules you out"]);
  assert.equal(stop.line, "You need a visa sponsor, and the advert says “Visa sponsorship is not available for this role”.");
  assert.equal(check(developer, no).answer, "fits");
  // They can start on the visa they have. It is said, not hidden, and it is no stop.
  const later = check({ ...developer, status: "time_limited" }, no);
  assert.equal(later.answer, "open");
  assert.match(later.checks[0], /^You can start without a sponsor, but the advert says “Visa sponsorship is not available for this role”\./);
  for (const status of ["time_limited", "needs_sponsorship"] as const)
    assert.equal(check({ ...developer, status }, devAd("- You must have the permanent right to work in the UK.\n")).answer, "stop", status);
  // Every employer has to ask for the right to work. That alone is no refusal to sponsor.
  const plain = check({ ...developer, status: "needs_sponsorship" }, devAd("- Applicants must have the legal right to work in the UK.\n"));
  assert.equal(plain.answer, "open");
  assert.match(plain.checks[0], /but not if they sponsor visas\. Ask them before you apply\.$/);
  assert.equal(check({ ...developer, status: "time_limited" }, devAd("- Applicants must have the legal right to work in the UK.\n")).answer, "fits");
  // An advert that says nothing about it: they are told to ask.
  assert.deepEqual(check({ ...developer, status: "needs_sponsorship" }, devAd()).checks, ["The advert does not say if they sponsor visas. Ask them before you apply."]);
  // A long sentence is quoted around the words that matter.
  const long = "- We welcome people from every background and every part of the country and want everyone to feel at home with us from the very first day, whatever they did before they came here, but sadly we cannot sponsor visas for this role.\n";
  assert.match(check({ ...developer, status: "needs_sponsorship" }, devAd(long)).line, /^You need a visa sponsor, and the advert says “….*cannot sponsor visas.*”\.$/);
});

test("years: far too few is a stop with both numbers, nearly enough is said, enough is no reason", () => {
  const five = devAd("- You must have at least 5 years of experience as an engineer.\n");
  const stop = check({ ...developer, years: "1" }, five);
  assert.equal(stop.answer, "stop");
  assert.equal(stop.line, "You told us 1 year, and the advert says “You must have at least 5 years of experience as an engineer”.");
  assert.match(check({ ...developer, years: "0" }, five).line, /^You told us you have no full year in this job yet, and the advert says “/);
  assert.match(check({ ...developer, years: "4" }, five).checks[0], /at least 5 years.*and you told us 4 years\.$/);
  assert.equal(check({ ...developer, years: "5" }, five).answer, "fits", "five years are five years");
  // "6 or more" can be twelve.
  const ten = check({ ...developer, years: "6+" }, devAd("- You must have at least 10 years of experience as an engineer.\n"));
  assert.deepEqual([ten.answer, ten.checks[0].endsWith("Do you have that many years?")], ["open", true]);
});

test("what only the visitor can answer is asked, and the advert is quoted", () => {
  const open = (line: string, asks: RegExp, visitor = developer, title?: string) => {
    const found = check(visitor, devAd(line, title));
    assert.equal(found.answer, "open", line);
    assert.equal(found.title, "Check this first");
    assert.match(found.checks.join(" "), asks);
    // The match is still said. Nothing here is a reason to hide it.
    assert.match(found.line, /skills match your CV\.$/);
  };
  open("- You must be fluent in German.\n", /The advert asks for German\. Do you speak it\?/);
  open("- You must hold SC clearance.\n", /“You must hold SC clearance”\. Can you meet that\?/);
  open("- You must have lived in the UK for at least 5 years.\n", /lived in the UK for at least 5 years”\. Can you meet that\?/);
  open("- This role is outside IR35 with a day rate.\n", /This may be contract work\./);
  open("- Posted 3 months ago\n", /“Posted 3 months ago”\. Check that the job is still open\./);
  open("", /The title says “Senior”\. Check that the level suits you\./, { ...developer, years: "6+" }, "Senior Software Engineer");
  open("- Strong commercial experience with Scala or Kafka.\n", /“Strong commercial experience with Scala or Kafka”\. We did not find that in your CV\. Is it true for you\?/);
  // One of the choices is theirs, or it is only hoped for.
  for (const line of ["- Strong experience with Python, Scala or Go.\n", "- Experience with Kafka would be a bonus.\n", "Nice to have\n- Strong experience with Kafka\n"])
    assert.equal(check(developer, devAd(line)).answer, "fits", line);
  // A senior on the CV is a senior.
  const senior = { ...developer, years: "6+" as const, cv: developer.cv.replace("Backend Developer", "Senior Backend Developer") };
  assert.equal(check(senior, devAd("", "Senior Software Engineer")).answer, "fits");
});

test("words in quotes are in the advert", () => {
  const plain = (text: string) => text.replace(/[’‘]/g, "'").replace(/\s+/g, " ");
  const lines = ["- Visa sponsorship isn’t available for this role.", "- You must have at least 9 years’ experience.", "- You must hold SC clearance.", "- September 2027 start"];
  for (const line of lines) for (const status of ["full", "needs_sponsorship"] as const) {
    const text = devAd(line + "\n"), found = check({ ...developer, status }, text);
    for (const [, words] of all(found).matchAll(/“([^”]*)”/g)) assert.ok(plain(text).includes(plain(words).replace(/^…|…$/g, "")), words);
  }
});

test("a part of an advert, or a job outside the UK, never fits", () => {
  const part = check(developer, devAd().slice(0, 400));
  assert.equal(part.answer, "open");
  assert.match(part.checks[0], /^This looks like only part of an advert\. Paste all of it/);
  // A part can still say no.
  assert.equal(check({ ...developer, status: "needs_sponsorship" }, devAd("- We cannot sponsor visas.\n").slice(0, 400)).answer, "stop");
  const abroad = devAd().replace("London, UK", "Berlin, Germany").replaceAll("London", "the city");
  assert.match(check(developer, abroad).checks.join(" "), /“Oakline · Berlin, Germany”\. Is the job in the UK\?/);
  assert.match(check(developer, devAd().replaceAll(/London(?:, UK)?/g, "the city")).checks.join(" "), /The advert does not say where the job is\. Is it in the UK\?/);
  // From a link the board gives the place.
  assert.match(check(developer, devAd(), { title: "Software Engineer", location: "New York, NY" }).checks.join(" "), /“New York, NY”\. Is the job in the UK\?/);
  assert.equal(check(developer, devAd(), { title: "Software Engineer", location: "London" }).answer, "fits");
  // An import is cut at 15,000 characters, and the terms are at the end.
  assert.match(check(developer, devAd() + "\n" + "More about our garden. ".repeat(600), { title: "Software Engineer", location: "London" }).checks.join(" "), /may not have read the end of it/);
});

test("the job title is found at the top, and never taken from another job further down", () => {
  assert.equal(titleIn("Skip to content\nSign in\nOakline logo\nData Analyst\nLondon"), "Data Analyst");
  assert.equal(titleIn("Job title: Staff Nurse\nWard manager: Ann"), "Staff Nurse");
  assert.equal(titleIn("Marketing Executive at Larch\nManchester"), "Marketing Executive");
  assert.equal(titleIn("About us\nWe make shoes.\nWe are looking for a talented Software Engineer to join the team."), "Software Engineer");
  assert.equal(titleIn("About us\nWe make shoes.\n" + "Shoes are good.\n".repeat(20) + "Similar jobs\nSoftware Engineer"), "");
  const manager = check(developer, devAd("Similar jobs\nSoftware Engineer\n", "Software Engineering Manager"));
  assert.deepEqual([manager.job, manager.answer], ["Software Engineering Manager", "open"]);
  // A job with a name of its own is found because they asked for it.
  assert.equal(check({ ...developer, roles: ["own:Barista"] }, devAd("", "Barista")).job, "Barista");
});

test("a link alone, or the line an app shares, is read as a link; an advert with a link in it is an advert", () => {
  for (const link of ["https://jobs.lever.co/acme/1", "jobs.lever.co/acme/1", "http://localhost:3000/x", "localhost:3000", "169.254.169.254/latest", "file:///etc/passwd", "http://[::1]/"]) assert.equal(linkIn(` ${link}\n`), link);
  assert.equal(linkIn("Check out this job at Oakline: https://www.linkedin.com/jobs/view/4012345678"), "https://www.linkedin.com/jobs/view/4012345678");
  assert.equal(linkIn(devAd() + "\nApply at https://jobs.lever.co/acme/1"), null);
  assert.equal(linkIn("Nurse"), null);
});

test("fits is never more than the Jobs page says, except where their own answers settle it", () => {
  const extra = ["", "- 3+ years of experience required.\n", "- You must be fluent in French.\n", "- Freelance work.\n", "- We cannot sponsor visas now or in the future.\n", "- Strong Java is required.\n"];
  for (const years of ["0", "2", "3", "6+"] as const) for (const line of extra) for (const title of ["Software Engineer", "Junior Software Engineer", "Lead Software Engineer", "Java Developer", "Product Manager"]) {
    const visitor = { ...developer, years }, text = devAd(line, title);
    if (check(visitor, text).answer !== "fits") continue;
    const page = feedVerdict(readable(visitor.cv), rolesToSave(visitor.roles), visitorEligibility(visitor), [], Date.now(), [], true)(
      { title, description: text, company: "Oakline", location: "London", board: "ashby", url: "https://jobs.ashbyhq.com/a/1", posted_at: null } as never);
    // The Jobs page holds back "3+ years" from everyone, also from someone with six.
    assert.ok(page.verdict === "Apply" || (page.reason === "Three or more years required" && Number.parseInt(years) >= 3) || /^(?:No sponsorship, ever)$/.test(page.reason), `${title} ${years} ${line}: ${page.reason}`);
  }
});

// Each line was once read wrongly. The right answer was written first.
const analyst: Visitor = { roles: ["data-analyst"], years: "2", status: "full", cv: `Wei Chen
London

SKILLS
SQL, Python, Power BI, Excel, Tableau

EXPERIENCE
Data Analyst, Rowan Retail, London, Mar 2024 - Present
• Built Power BI dashboards from SQL and Python.

EDUCATION
MSc Data Science, 2023` };
const analystAd = (line = "", title = "Data Analyst") => `${title}\nRowan Health · London, UK\n\nWhat you will do\n- Write SQL and Python every day\n- Build Power BI dashboards and Excel reports\n${line}${about}`;

test("years that are not years of work never rule anyone out", () => {
  const starter = { ...analyst, years: "0" as const };
  const asked: [string, RegExp | null][] = [
    ["- You must be able to provide a 5 year checkable work history\n", /checkable work history”\. Can you meet that\?/],
    ["- Must provide 5 years of address history for the DBS check\n", /address history.*Can you meet that\?/],
    ["- Eligible for SC clearance (5 years living in the UK)\n", /SC clearance.*Can you meet that\?/],
    ["- You must have been resident in the UK for the last 3 years\n", /resident in the UK.*Can you meet that\?/],
    ["- You must have held a full UK driving licence for at least 3 years\n", /driving licence.*Can you meet that\?/],
    ["- Your visa must be valid for at least 3 years\n", /visa must be valid.*Can you meet that\?/],
    ["- You must keep records for at least 6 years, as the law asks\n", /keep records.*Can you meet that\?/],
    ["- You must have finished a 3 year degree\n", null],
    ["- You will study for a diploma over 3 years, and we pay for it\n", null],
    ["- Share options that vest over 4 years\n", null],
    ["\nOur founders have 15 years of experience in retail.\n", null],
  ];
  for (const [line, asks] of asked) {
    const found = check(starter, analystAd(line));
    assert.equal(found.answer, asks ? "open" : "fits", `${line}${all(found)}`);
    if (asks) assert.match(found.checks.join(" "), asks);
    assert.doesNotMatch(all(found), /told us/);
  }
  // Years of work with a way round them, or only hoped for, are said and are no stop.
  for (const line of ["- A degree in maths, or at least 5 years of experience\n", "- You must have 5 years of experience or a relevant degree\n", "- 5 years of experience would be ideal, but we care more about attitude\n", "- At least 5 years of experience or training in SQL\n"]) {
    const found = check(starter, analystAd(line));
    assert.equal(found.answer, "open", line);
    assert.match(found.checks.join(" "), /5 years of experience.*you told us you have no full year/, line);
  }
  assert.match(check(starter, analystAd("- At least 6 years of SQL\n")).checks[0], /6 years of SQL”, and you told us/);
  // A plain need is still a stop, wherever it stands.
  for (const line of ["- You must have at least 5 years of experience as an analyst\n", "- 7 years' commercial experience\n", "- You must have a degree and 5 years of experience\n", "- Five or more years building reports\n", "- 6 yrs+ experience in analytics\n", "- Minimum of five years in analytics\n", "- 8+ years in retail, with a team of your own\n", "\nWe are looking for someone with at least 6 years of experience.\n"])
    assert.equal(check(analyst, analystAd(line)).answer, "stop", line);
  assert.match(check({ ...analyst, years: "6+" }, analystAd("- 10+ years in retail\n")).checks[0], /10\+ years in retail”\. Do you have that many years\?/);
});

test("a job never fits while the advert asks for something the CV does not answer", () => {
  const cases: [string, RegExp][] = [
    ["- Strong SAS programming is essential\n", /SAS.*We did not find that in your CV/],
    ["\nEssential\n- SPSS\n", /“SPSS”\. We did not find that in your CV/],
    ["\nMust haves\nSPSS\nCalm under pressure\n", /“SPSS”/],
    ["- A PhD in statistics is required\n", /PhD in statistics/],
    ["- You must have a 2:1 or above in a numerate degree\n", /2:1/],
    ["- Full UK driving licence\n", /driving licence/],
    ["- You must own a car and drive to clients in Kent\n", /own a car/],
    ["- British Sign Language is essential\n", /Sign Language/],
    ["- You must live within 30 minutes of the office\n", /30 minutes/],
    ["- You must be in your penultimate year at university\n", /penultimate year/],
    ["- At least 30 months in a data team\n", /30 months in a data team”, and you told us 2 years\./],
    ["- You must bring your own client book\n", /client book/],
    ["\nOnly people from Kent can be considered.\n", /people from Kent/],
    ["\nThis is a temporary role.\n", /temporary role”\. The job may end on a set date\./],
    ["\n0.6 FTE, three days a week.\n", /0\.6 FTE.*Check that the hours suit you\./],
    ["\nThis is a 12 week summer internship.\n", /internship”\. Check that this kind of job suits you\./],
    ["- V300 prescriber qualification required\n", /V300/],
    ["\nYou will need to pass UKSV vetting.\n", /UKSV vetting/],
    ["\nPay is 100% commission.\n", /100% commission”\. Check that the pay suits you\./],
    ["- You have worked in a hospital for four years or more\n", /four years or more”, and you told us 2 years\./],
    ["- You must be a practising Catholic\n", /practising Catholic”\. Can you meet that\?/],
    ["- IELTS 7.0 or OET grade B is required\n", /IELTS/],
    ["- A recent forklift certificate is a must\n", /forklift certificate/],
    ["\nStart date: 4 January 2027.\n", /4 January 2027”\. Can you start then\?/],
    ["\n£250 a day, for one of our clients.\n", /£250 a day.*This may be contract work\./],
    ["\nThis job is no longer accepting applications.\n", /no longer accepting applications”\. Check that the job is still open\./],
    ["\nThis is an unpaid, voluntary role.\n", /unpaid.*Check that the pay suits you\./],
    ["\nPart time, 10 hours a week.\n", /Part time.*Check that the hours suit you\./],
  ];
  for (const [line, asks] of cases) {
    const found = check(analyst, analystAd(line));
    assert.equal(found.answer, "open", `${line}${all(found)}`);
    assert.match(found.checks.join(" "), asks, line);
  }
  // None of these is something to ask.
  for (const line of ["- A driving licence would help, but it is not essential\n", "\nNice to have\n- SPSS\n", "- No security clearance is needed\n", "- 30 minutes of unpaid lunch\n", "- Full time or part time\n", "- After 5 years you get a month off\n", "- Good communication skills are essential\n", "- You must know SQL and Python well\n", "\nWith 40 years of experience behind us, we know retail.\n"])
    assert.equal(check(analyst, analystAd(line)).answer, "fits", line);
  assert.equal(check({ ...analyst, cv: analyst.cv + "\nFull UK driving licence" }, analystAd("- Full UK driving licence\n")).answer, "fits");
  // Pay is a weak sign of the level: it is quoted, and only when they are far off.
  const pay = "\n£45,000 to £60,000\n";
  assert.equal(check(analyst, analystAd(pay)).answer, "fits");
  assert.match(check({ ...analyst, years: "0" }, analystAd(pay)).checks[0], /^The advert gives the pay as “£45,000 to £60,000”\. Jobs with that pay often ask for 3 years or more/);
});

test("a nurse's field and register number are read", () => {
  const pin = { ...nurse, cv: nurse.cv.replace("NMC registered", "NMC PIN 21A0000E") };
  assert.equal(check(pin, nurseAd).answer, "fits");
  const field = (title: string, line: string) => check(pin, nurseAd.replace("Staff Nurse", title).replace("- Patient care", line + "\n- Patient care"));
  for (const [title, line, asks] of [["Staff Nurse - Mental Health", "- Registered Mental Health Nurse (RMN)", /RMN/], ["Staff Nurse - Paediatrics", "- Registered Children's Nurse (RSCN)", /RSCN/]] as const) {
    const found = field(title, line);
    assert.equal(found.answer, "open", title);
    assert.match(found.checks.join(" "), asks);
    assert.match(found.checks.join(" "), /Are you registered in that field\?/);
  }
  assert.equal(field("Staff Nurse", "- Registered Nurse (adult, child or mental health)").answer, "fits");
  assert.equal(field("Staff Nurse", "- Interest in mental health").answer, "fits");
});

test("a no to sponsorship is read in other words, and a yes and a no together is a question", () => {
  const needs = { ...analyst, status: "needs_sponsorship" as const };
  const answer = (line: string) => check(needs, analystAd(`\n${line}\n`));
  for (const line of ["Sorry, sponsorship isn't something we can offer.", "Visa sponsorship is not an option for this role.", "Visa sponsorship: No"]) assert.equal(answer(line).answer, "stop", line);
  const only = answer("Please only apply if you do not need a visa, now or later.");
  assert.deepEqual([only.answer, only.checks[0]], ["open", "The advert says “Please only apply if you do not need a visa, now or later”. Ask if that covers you before you apply."]);
  assert.match(answer("Rowan Health is not on the register of licensed sponsors.").checks[0], /licensed sponsors”\. Ask if that covers you/);
  for (const status of ["full", "time_limited"] as const) assert.match(check({ ...analyst, status }, analystAd("\nThis post is reserved for UK nationals.\n")).checks[0], /UK nationals”\. Can you meet that\?/);
  assert.match(answer("Only UK or Irish passport holders can be considered.").checks[0], /passport holders can be considered”\. Ask if that covers you/);
  assert.equal(answer("We offer visa sponsorship for permanent staff but cannot sponsor contractors.").answer, "open");
  assert.equal(answer("We do not accept sponsorship requests from sports clubs.").answer, "fits");
  assert.equal(answer("We sponsor Skilled Worker visas.").answer, "fits");
});

test("a school's way to write the job is the same job, and a link ends where its sentence does", () => {
  const teacher: Visitor = { roles: ["own:Maths Teacher"], years: "2", status: "full", cv: "Priya Shah\n\nSKILLS\nLesson planning, Behaviour management, Assessment, Safeguarding\n\nEXPERIENCE\nMaths Teacher, Hillside Academy, Leeds, Sep 2023 - Present\n• Taught GCSE classes.\n\nEDUCATION\nPGCE with QTS, 2023" };
  const ad = (title: string) => `${title}\nGreenfield School, Leeds\n\nYou will\n- Do good lesson planning and assessment\n- Lead behaviour management and safeguarding${about}`;
  assert.equal(check(teacher, ad("Teacher of Maths")).answer, "fits");
  assert.equal(check(teacher, ad("Teacher of English")).answer, "open");
  const link = "https://jobs.lever.co/acme/3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c";
  for (const given of [link + ".", `Look at this job: ${link}.`, `A job (${link})`]) assert.equal(linkIn(given), link, given);
});

test("no text keeps the server busy", () => {
  const bad = [" ", "-", "(", ")", "[", "“", "\n", " \n", "- ", "a ", "a", ".", "5 years ", "5 ", "UK ", "sponsor ", "no ", "right to work ", "location ", "looking for a ", "You must have ", "$", "1,", "•\n", "must be fluent in ", "month contract ", "Python, ", "- we 5 years\n", "5 years a a a ", "sponsor but ", "visa no ", "registered mental health ", "degree or ", "commit ", "or ", "£5 ", "Essential\nSAS\n"];
  check(developer, devAd()); // The first run also loads what is needed.
  for (const run of bad) {
    const long = run.repeat(Math.ceil(19_000 / run.length)).slice(0, 19_000);
    for (const [cv, text] of [[developer.cv, `Software Engineer\n${long}x`], [`SKILLS\nPython${long}x`, devAd()], [long + "x", long + "x"]]) {
      const ms = bestOfThree(() => {
        visitorCheck({ ...developer, status: "time_limited", cv }, { text });
      });
      assert.ok(ms < 1000, `${JSON.stringify(run)} took ${Math.round(ms)} ms`);
    }
  }
});

test("the route: same guards as /api/try, a link only through its job board, and nothing kept", async () => {
  // The names every board answers from. One of them has been pointed at a private address.
  const resolved: string[] = [], fetched: string[] = [];
  let pages: Record<string, () => Response> = {};
  mock.module("node:dns/promises", { namedExports: { lookup: async (host: string) => { resolved.push(host); return [{ address: host === "inside.bamboohr.com" ? "10.0.0.5" : "93.184.216.34" }]; } } });
  mock.method(globalThis, "fetch", async (url: URL | string) => {
    fetched.push(String(url));
    return pages[String(url)]?.() ?? new Response("Not Found", { status: 404 });
  });
  mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url).href, { namedExports: { createClient: () => { throw new Error("asked who is signed in"); } } });
  mock.module("@supabase/supabase-js", { namedExports: { createClient: () => { throw new Error("asked the database"); } } });
  const log: string[] = [];
  for (const name of ["log", "info", "warn", "error"] as const) mock.method(console, name, (...parts: unknown[]) => void log.push(parts.join(" ")));
  const { NextRequest } = await import("next/server.js");
  const { POST } = await withServerOnly(() => import("../src/app/api/try/check/route.ts"));
  let person = 0;
  const ask = (given: unknown, headers: Record<string, string> = {}) => POST(new NextRequest("https://www.jobhuntz.app/api/try/check", {
    method: "POST", body: typeof given === "string" ? given : JSON.stringify(given), headers: { "sec-fetch-site": "same-origin", "x-real-ip": "192.0.2." + (++person % 250), ...headers },
  }));
  const job = (given: string, visitor = developer) => ask({ visitor, job: given });
  const redirect = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
  try {
    const good = await job(devAd());
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("cache-control"), "no-store");
    assert.deepEqual(Object.keys(await good.json()).sort(), ["answer", "checks", "job", "line", "title"]);
    assert.deepEqual([(await (await job(devAd("- Visa sponsorship is not available.\n"), { ...developer, status: "needs_sponsorship" })).json()).answer], ["stop"]);

    // Refused before anything is asked of the network.
    for (const link of ["http://localhost:3000/admin", "http://localhost/admin", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.1/jobs/1", "http://192.168.0.1", "http://[::1]/", "http://2130706433/",
      "file:///etc/passwd", "ftp://jobs.lever.co/a", "https://www.example.com/jobs/1", "https://jobs.lever.co.example.com/acme/3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c", "https://me:pw@jobs.lever.co/acme/3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c",
      "https://jobs.lever.co:8443/acme/3f2c1a9e-8b7d-4c6e-9a1b-2d3e4f5a6b7c", "https://jobs.lever.co/", "javascript:alert(1)", "See https://www.example.com/jobs/1"]) {
      const res = await job(link);
      assert.equal(res.status, 422, link);
      assert.equal((await res.json()).error, "We cannot read that site. Paste the job text instead.", link);
    }
    assert.equal((await job("localhost/admin")).status, 422);
    assert.deepEqual([resolved, fetched], [[], []]);

    // A real board: only its own fixed address is asked.
    const link = "https://job-boards.greenhouse.io/oakline/jobs/4012345", api = "https://boards-api.greenhouse.io/v1/boards/oakline/jobs/4012345";
    pages = { [api]: () => Response.json({ title: "Software Engineer", company_name: "Oakline", location: { name: "London" }, content: `<p>${devAd("", "Role").replaceAll("\n", "</p><p>")}</p>`, absolute_url: link }) };
    const read = await job(link);
    assert.deepEqual([read.status, (await read.json()).answer, fetched], [200, "fits", [api]]);
    const gone = await job(link.replace("4012345", "4012346"));
    assert.deepEqual([gone.status, (await gone.json()).error], [422, "There is no job at that link. It may have closed."]);

    // A board that sends us on: never to a private address, nor to any other site.
    for (const to of ["http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest/", "https://inside.bamboohr.com/careers/1", "https://www.example.com/", "file:///etc/passwd"]) {
      fetched.length = 0;
      pages = { "https://grnh.se/abc12345": redirect(to), [api]: redirect(to) };
      for (const start of ["https://grnh.se/abc12345", link]) {
        const res = await job(start);
        assert.deepEqual([res.status, (await res.json()).error], [422, "We could not read that job just now. Paste the job text instead."], `${start} to ${to}`);
      }
      assert.deepEqual(fetched, ["https://grnh.se/abc12345", api], "the place it points at is never asked");
    }
    // A board's own name that points inside.
    fetched.length = 0;
    assert.equal((await job("https://inside.bamboohr.com/careers/1")).status, 422);
    assert.deepEqual(fetched, []);

    assert.equal((await ask({ visitor: developer, job: devAd() }, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await ask("{broken")).status, 400);
    for (const broken of [[], {}, { visitor: developer }, { visitor: developer, job: 7 }, { job: devAd() }, { visitor: { ...developer, cv: "" }, job: devAd() }]) assert.equal((await ask(broken)).status, 400);
    const empty = await job(" \n ");
    assert.deepEqual([empty.status, (await empty.json()).error], [400, "Paste a job link or the job text first."]);
    const short = await job("Software Engineer in London");
    assert.deepEqual([short.status, (await short.json()).error], [422, "That is too short to check. Paste the whole advert, or its link."]);
    const long = await job("Software Engineer ".repeat(1200));
    assert.deepEqual([long.status, (await long.json()).error], [413, "That text is too long. Paste only the job."]);
    assert.equal((await ask({ visitor: developer, job: devAd() }, { "content-length": "900000" })).status, 413);

    // The whole answer, with the worst text on both sides.
    for (const run of [" ", "-", "(", ")", "["]) {
      const ms = await bestOfThreeAsync(async () => {
        const res = await ask({ visitor: { ...developer, cv: developer.cv + run.repeat(19_000) + "x" }, job: "Software Engineer\n" + run.repeat(19_000) + "x" });
        assert.equal(res.status, 200);
      });
      assert.ok(ms < 2000, run);
    }

    // Twenty tries in ten minutes, counted apart from /api/try. What we refuse to read is not counted.
    const same = { "x-real-ip": "198.51.100.9" };
    for (let i = 0; i < 60; i++) assert.equal((await ask({ visitor: developer, job: i % 2 ? "" : "https://www.example.com/1" }, same)).status, i % 2 ? 400 : 422);
    const answers: number[] = [];
    for (let i = 0; i < 21; i++) answers.push((await ask({ visitor: developer, job: devAd() }, same)).status);
    assert.deepEqual(answers, [...Array(20).fill(200), 429]);
    const busy = await ask({ visitor: developer, job: devAd() }, same);
    assert.match((await busy.json()).error, /Wait \d+ minutes?, or make a free account\.$/);
    assert.ok(Number(busy.headers.get("retry-after")) > 0);
    assert.equal(busy.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(log.join("\n"), /Sam|Oakline|oakline|Engineer|greenhouse|example|192\.0\.2|198\.51/i);
  } finally {
    mock.restoreAll();
  }
});

test("a pasted advert keeps the place and uses the skill count",()=>{
  const found=check(developer,devAd("Salary: £32,000 per year.\n"),{location:"Manchester, UK"});
  assert.equal(found.location,"Manchester, UK");
  assert.ok(!("pay" in found));
  assert.match(found.line,/^The role and \d+ skills match your CV,/);
});

test("a visitor sees the same project-only review as a signed-in applicant",()=>{
  const visitor={...developer,cv:developer.cv+"\nPROJECTS\nCalendar\n• Built a booking service with Node.js"};
  const result=check(visitor,"Backend Developer\nRequirements\n- Experience with Node.js, AWS, Python and React",{title:"Backend Developer"});
  assert.ok(result.checks.includes("It asks for Node.js. Your CV shows it in a project, not in paid work."));
});

test("missing main tool is visible before applying and cannot remove a feed match",()=>{
  const text=devAd("Core Technical Skills\nTableau or Looker\n");
  const note="It asks for Tableau or Looker. Your CV shows neither.";
  const result=visitorCheck(developer,{text});
  assert.equal(result.answer,"fits","the same as on Jobs");
  assert.ok(result.checks.includes(note));
  const decide=feedVerdict(developer.cv,rolesToSave(developer.roles),visitorEligibility(developer),[],Date.now());
  const job={title:"Software Engineer",description:text,company:"Oakline",location:"London",board:"ashby",url:"https://jobs.ashbyhq.com/a/1",posted_at:null};
  const rated=decide(job as never);
  assert.equal(rated.verdict,"Apply");
  assert.equal(rated.reason,note);
  const single={...job,description:text.replace("Tableau or Looker","Figma")};
  assert.match(decide(single as never).reason,/asks for Figma/);
  assert.doesNotMatch(decide({...single,company:"Figma"} as never).reason,/asks for Figma/);
});

test("a visitor gets one tool note and no second question for examples, aliases or employer names",()=>{
  const read=(line:string,company="Elm",cv=developer.cv)=>visitorCheck({...developer,cv},{company,text:devAd("Requirements\n- "+line+"\n")}).checks;
  assert.deepEqual(read("Experience with Tableau or Looker"),["It asks for Tableau or Looker. Your CV shows neither."]);
  assert.deepEqual(read("Experience with Figma","Figma"),[]);
  assert.deepEqual(read("Experience with Kubernetes","Elm",developer.cv+"\nk8s"),[]);
  assert.deepEqual(read("Experience with reporting tools such as Tableau"),[]);
});

test("a missing tool is named under FITS, and the rest of its line is still read",()=>{
  const fits=visitorCheck(developer,{text:devAd("Requirements\n")});
  assert.equal(fits.answer,"fits");
  const tool=visitorCheck(developer,{text:devAd("Requirements\n- Experience with Tableau\n")});
  assert.equal(tool.answer,"fits");
  assert.equal(tool.checks[0],"It asks for Tableau. Your CV does not show it.");
  const line="Experience with Airflow, Spark, Kafka and warehouses such as Snowflake is essential";
  const more=visitorCheck(developer,{text:devAd("Requirements\n- "+line+"\n")});
  assert.equal(more.answer,"open");
  assert.ok(more.checks.some(c=>c.includes(line)));
  const ship="Experience with Tableau is essential and you must have worked in shipbuilding";
  for(const cv of [developer.cv,developer.cv+"\nTableau"]) {
    const other=visitorCheck({...developer,cv},{text:devAd("Requirements\n- "+ship+"\n")});
    assert.equal(other.answer,"open");
    assert.ok(other.checks.some(c=>c.includes(ship)));
  }
  for(const rest of ["Salesforce or HubSpot, plus Kafka and Terraform, is essential","Tableau and CI/CD with Kafka is essential"])
    assert.ok(visitorCheck({...developer,cv:developer.cv+"\nSalesforce, Tableau"},{text:devAd("Requirements\n- Experience with "+rest+"\n")}).checks.some(c=>c.includes(rest)),rest);
});
