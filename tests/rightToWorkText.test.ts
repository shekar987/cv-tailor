import { bestOfThree } from "./support/timing.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  mentionsRightToWork,
  stripRightToWorkLines,
  stripRightToWorkSentences,
  stripRightToWorkBullets,
  rightToWorkStatement,
  classifyRightToWorkText,
  rightToWorkDisagrees,
  mentionsAvailability,
  reconcileAvailabilitySentences,
  reconcileRightToWorkSentences,
  monthName,
  type RtwFacts,
} from "../src/lib/rightToWorkText.ts";

test("mentionsRightToWork: the status vocabulary, not a company called Visa", () => {
  for (const s of [
    "Currently in the UK on a Student visa with full-time work authorised.",
    "From January 2027 I move to the Graduate Route with no sponsorship required.",
    "I have the right to work in the UK.",
    "No visa sponsorship needed.",
    "Eligible to work in the UK without restriction.",
    "Holds indefinite leave to remain (ILR).",
    "British citizenship required.",
  ]) assert.equal(mentionsRightToWork(s), true, s);
  for (const s of [
    "Built a payments integration for Visa and Mastercard card networks.",
    "Shipped 20+ API modules at Northgate Systems.",
    "Led the migration to Next.js 16.",
  ]) assert.equal(mentionsRightToWork(s), false, s);
});

test("stripRightToWorkSentences: the offending sentence goes, the line keeps the rest, paragraphs survive", () => {
  const summary = [
    "Full Stack Engineer with 2 years building AI-enabled services at Northgate Systems.",
    "Shipped 20+ API modules and cut frontend load time by 20%. Currently on a Student visa with full work authorisation, moving to the Graduate Route in January 2027.",
    "Built Jobhuntz, a Next.js and Supabase CV tool with 90+ automated tests.",
  ].join("\n");
  const r = stripRightToWorkSentences(summary);
  assert.equal(r.removed.length, 1);
  assert.match(r.removed[0], /Student visa/);
  assert.equal(r.text.split("\n").length, 3);
  assert.match(r.text.split("\n")[1], /^Shipped 20\+ API modules and cut frontend load time by 20%\.$/);
  assert.equal(mentionsRightToWork(r.text), false);

  // A cover-letter paragraph that is only the status disappears whole; the
  // blank line between the neighbours does not double up.
  const letter = "Dear Hiring Manager,\n\nI am applying for the Software Engineer role.\n\nI hold a Student visa with full-time work rights and will not need sponsorship until 2027.\n\nAt Northgate Systems I shipped 20+ API modules.\n\nKind regards,\nAlex";
  const l = stripRightToWorkSentences(letter);
  assert.equal(l.removed.length, 1);
  assert.equal(l.text, "Dear Hiring Manager,\n\nI am applying for the Software Engineer role.\n\nAt Northgate Systems I shipped 20+ API modules.\n\nKind regards,\nAlex");
});

test("stripRightToWorkSentences: nothing to strip returns the text unchanged", () => {
  const t = "Line one.\n\nLine two, e.g. this one. Line three.";
  const r = stripRightToWorkSentences(t);
  assert.deepEqual(r, { text: t, removed: [] });
});

test("stripRightToWorkLines and stripRightToWorkBullets: whole bullets go", () => {
  const exp = "Full Stack Engineer | Northgate Systems | Jul 2023 – Sep 2024\n• Shipped 20+ API modules.\n• Right to work in the UK, no sponsorship required.\n\nResearch Assistant | Hartwell | 2026 – Present\n• Analysed 11 platforms.";
  const r = stripRightToWorkLines(exp);
  assert.deepEqual(r.removed, ["• Right to work in the UK, no sponsorship required."]);
  assert.equal(r.text, "Full Stack Engineer | Northgate Systems | Jul 2023 – Sep 2024\n• Shipped 20+ API modules.\n\nResearch Assistant | Hartwell | 2026 – Present\n• Analysed 11 platforms.");
  const p = stripRightToWorkBullets({ "0": ["Built a RAG pipeline.", "Available immediately with full working rights."], "1": ["Deployed on Vercel."] });
  assert.deepEqual(p.removed, ["Available immediately with full working rights."]);
  assert.deepEqual(p.projects, { "0": ["Built a RAG pipeline."], "1": ["Deployed on Vercel."] });
  assert.deepEqual(stripRightToWorkBullets(null), { projects: null, removed: [] });
});

// ── The statement (30 Sep audit: Eligibility is the one source) ──────────────

const facts = (over: Partial<RtwFacts> & { rtw?: Partial<RtwFacts["rightToWork"]>; av?: Partial<RtwFacts["availability"]> } = {}): RtwFacts => ({
  rightToWork: { status: "unknown", countries: [], permissionEnds: null, ...(over.rtw ?? {}) },
  availability: { status: "unknown", from: null, ...(over.av ?? {}) },
  canWorkFullTime: over.canWorkFullTime ?? "unknown",
});

test("rightToWorkStatement: one fixed sentence per right-to-work answer, none when unset", () => {
  const cases: [RtwFacts, string | null][] = [
    [facts({ rtw: { status: "full", countries: ["UK"] } }), "I have the permanent right to work in the UK and will not require visa sponsorship."],
    [facts({ rtw: { status: "full", countries: ["Ireland"] } }), "I have the permanent right to work in Ireland and will not require visa sponsorship."],
    [facts({ rtw: { status: "full" } }), "I have the permanent right to work in the UK and will not require visa sponsorship."],
    [
      facts({ rtw: { status: "time_limited", countries: ["UK"], permissionEnds: "2027-01" } }),
      "I currently hold a visa that allows me to work in the UK without sponsorship until January 2027, and would require sponsorship to continue beyond that.",
    ],
    [facts({ rtw: { status: "time_limited" } }), "I currently hold a visa that allows me to work in the UK without sponsorship, and would require sponsorship to continue beyond that."],
    [facts({ rtw: { status: "needs_sponsorship", countries: ["UK"] } }), "I will require visa sponsorship to work in the UK."],
    [facts(), null],
  ];
  for (const [e, want] of cases) {
    const s = rightToWorkStatement(e);
    assert.equal(s.rtwSentence, want, JSON.stringify(e.rightToWork));
    assert.equal(s.availabilitySentence, null);
    assert.equal(s.formBlock, want ?? "");
  }
  assert.equal(monthName("2027-01"), "January 2027");
  assert.equal(monthName("2027-13"), null);
  assert.equal(monthName(null), null);
});

test("rightToWorkStatement: availability and full-time answers, every combination", () => {
  const cases: [RtwFacts, string | null][] = [
    [facts({ av: { status: "now" }, canWorkFullTime: "yes" }), "I am available to start immediately and can work full time."],
    [facts({ av: { status: "now" }, canWorkFullTime: "no" }), "I am available to start immediately, though not full time."],
    [facts({ av: { status: "now" } }), "I am available to start immediately."],
    [facts({ av: { status: "from", from: "2027-02" }, canWorkFullTime: "yes" }), "I am available to start from February 2027 and can work full time."],
    [facts({ av: { status: "from", from: "2027-02" } }), "I am available to start from February 2027."],
    [facts({ av: { status: "from", from: null } }), null],
    [facts({ canWorkFullTime: "yes" }), "I can work full time."],
    [facts({ canWorkFullTime: "no" }), "I am not able to work full time."],
    [facts(), null],
  ];
  for (const [e, want] of cases) assert.equal(rightToWorkStatement(e).availabilitySentence, want, JSON.stringify(e));
  const both = rightToWorkStatement(facts({ rtw: { status: "time_limited", countries: ["UK"], permissionEnds: "2027-01" }, av: { status: "now" }, canWorkFullTime: "yes" }));
  assert.equal(
    both.formBlock,
    "I currently hold a visa that allows me to work in the UK without sponsorship until January 2027, and would require sponsorship to continue beyond that.\nI am available to start immediately and can work full time."
  );
});

test("classifyRightToWorkText: one reading or nothing — never a guess", () => {
  const cases: [string[], ReturnType<typeof classifyRightToWorkText>][] = [
    [["Graduate Route visa valid until January 2027."], "time_limited"],
    [["Currently in the UK on a Student visa with full-time work authorised.", "From January 2027 I move to the Graduate Route with no sponsorship required."], "time_limited"],
    [["Student visa; will require sponsorship after graduation."], "time_limited"],
    [["Available immediately for full-time work with no sponsorship required."], null],
    [["No sponsorship required."], null],
    [["Full right to work in the UK, no sponsorship required."], "full"],
    [["Holds Indefinite Leave to Remain (ILR)."], "full"],
    [["British citizen."], "full"],
    [["Will require visa sponsorship."], "needs_sponsorship"],
    [["I need sponsorship to work in the UK."], "needs_sponsorship"],
    [["Does not require sponsorship."], null],
    [["British citizen. Requires sponsorship for roles outside the UK."], null],
    [["Right to work in the UK."], null],
    [["Visa"], null],
    [[], null],
  ];
  for (const [lines, want] of cases) assert.equal(classifyRightToWorkText(lines), want, lines.join(" | "));
  assert.deepEqual(rightToWorkDisagrees(["Graduate Route visa valid until January 2027."], "full"), { cv: "time_limited", eligibility: "full" });
  assert.equal(rightToWorkDisagrees(["Graduate Route visa valid until January 2027."], "time_limited"), null);
  assert.equal(rightToWorkDisagrees(["No sponsorship required."], "needs_sponsorship"), null, "an unreadable CV line never disagrees");
  assert.equal(rightToWorkDisagrees(["British citizen."], "unknown"), null, "no answer, no warning");
});

test("mentionsAvailability: start dates and full-time claims, not hybrid work or a role's hours", () => {
  for (const s of [
    "I am available to start immediately.",
    "I can start from January 2027.",
    "I'm able to work full-time now.",
    "My notice period is one month.",
    "I am available from March and can work full time.",
  ]) assert.equal(mentionsAvailability(s), true, s);
  for (const s of [
    "I am based in London and available for hybrid work.",
    "The role is a full-time position in your Leeds office.",
    "I built the pricing service in Python.",
  ]) assert.equal(mentionsAvailability(s), false, s);
});

test("reconcileAvailabilitySentences: the template replaces the model's sentence, or it goes with a question", () => {
  const letter = "Dear Acme team,\nI am applying for the Engineer role.\nI am available to start immediately and can work full time now. I built the pricing service in Python.\nKind regards,\nAlex";
  const set = reconcileAvailabilitySentences(letter, facts({ av: { status: "from", from: "2027-02" }, canWorkFullTime: "no" }));
  assert.equal(set.text, "Dear Acme team,\nI am applying for the Engineer role.\nI am available to start from February 2027, though not full time. I built the pricing service in Python.\nKind regards,\nAlex");
  assert.deepEqual(set.replaced, [{ from: "I am available to start immediately and can work full time now.", to: "I am available to start from February 2027, though not full time." }]);
  assert.equal(set.asked, false);
  const unset = reconcileAvailabilitySentences(letter, facts());
  assert.equal(unset.text, "Dear Acme team,\nI am applying for the Engineer role.\nI built the pricing service in Python.\nKind regards,\nAlex");
  assert.deepEqual(unset.removed, ["I am available to start immediately and can work full time now."]);
  assert.equal(unset.asked, true);
  const twice = reconcileAvailabilitySentences("I can start immediately. I am ready to start in March.", facts({ av: { status: "now" } }));
  assert.equal(twice.text, "I am available to start immediately.", "a second availability sentence goes rather than repeating the template");
  assert.equal(reconcileAvailabilitySentences("I am based in London and available for hybrid work.", facts()).text, "I am based in London and available for hybrid work.");
});

test("reconcileRightToWorkSentences: the model's visa sentence always goes; template mode hands back the statement", () => {
  const letter = "I am applying for the Engineer role.\nI hold a Student visa and will not need sponsorship. I built the pricing service in Python.";
  const strip = reconcileRightToWorkSentences(letter, facts(), "strip");
  assert.equal(strip.text, "I am applying for the Engineer role.\nI built the pricing service in Python.");
  assert.equal(strip.statement, null);
  assert.equal(strip.asked, false);
  const tmpl = reconcileRightToWorkSentences(letter, facts({ rtw: { status: "time_limited", countries: ["UK"] } }), "template");
  assert.equal(tmpl.text, strip.text);
  assert.equal(tmpl.statement, "I currently hold a visa that allows me to work in the UK without sponsorship, and would require sponsorship to continue beyond that.");
  assert.equal(tmpl.asked, false);
  const unset = reconcileRightToWorkSentences(letter, facts(), "template");
  assert.equal(unset.statement, null);
  assert.equal(unset.asked, true);
});

test("career facts about full-time work are not availability; Visa the company, a sponsored hackathon and an immigration product are not status lines (review, 1 Oct)", async () => {
  const { mentionsAvailability, mentionsRightToWork } = await import("../src/lib/rightToWorkText.ts");
  assert.ok(!mentionsAvailability("I spent two years working full-time at Northgate Systems building the LLM platform."));
  assert.ok(!mentionsAvailability("I was able to balance a full-time role with my MSc."));
  assert.ok(mentionsAvailability("I am available for full-time work from January."));
  assert.ok(mentionsAvailability("I can work full time and start immediately."));
  assert.ok(!mentionsRightToWork("Integrated the Visa and Mastercard payment APIs with retries."));
  assert.ok(!mentionsRightToWork("Won a hackathon sponsored by AWS."));
  assert.ok(!mentionsRightToWork("Built an immigration case-management portal for a law firm."));
  assert.ok(!mentionsRightToWork("Designed the sponsorship-tier billing model."), "no: 'sponsorship' alone is the status word");
  assert.ok(mentionsRightToWork("Currently on a Student Visa; will require sponsorship after graduation."));
  assert.ok(mentionsRightToWork("I hold a visa that allows me to work."));
  assert.ok(mentionsRightToWork("British citizenship held since 2019."));
});

// ── The pay in the advert and the visa (JH-142, lib/visaSalary) ─────────────

// [text, low, high]. high null: no certain top, so nothing is said about it.
const STATED: [string, number | null, number | null][] = [
  ["£28,000", 28000, 28000],
  ["Salary: £28k", 28000, 28000],
  ["Salary: £28-32k", 28000, 32000],
  ["£28k-£32k", 28000, 32000],
  ["£28,000 to £32,000 per annum", 28000, 32000],
  ["£28,000 - 32,000 a year", 28000, 32000],
  ["£28,000–£32,000 p.a.", 28000, 32000],
  ["GBP 30,000", 30000, 30000],
  ["Salary GBP30,000 - GBP35,000", 30000, 35000],
  ["Starting Annual Salary: 40,000 GBP", 40000, 40000],
  ["Pay: 30k-35k GBP", 30000, 35000],
  ["Salary up to £35,000", null, 35000],
  ["Salary: up to £35k DOE", null, 35000],
  ["circa £30k", 30000, 30000],
  ["Salary c. £30,000 plus benefits", 30000, 30000],
  ["We pay between £30,000 and £34,000.", 30000, 34000],
  ["Salary: £30,000 rising to £33,000 after probation", 30000, 33000],
  ["Salary £28,500.50 gross per year", 28500.5, 28500.5],
  ["Salary: £30 000", 30000, 30000],
  ["£28,000 per annum plus £5,000 bonus", 28000, 28000],
  ["£28,000 with a bonus of £12,000", 28000, 28000],
  ["Salary £28,000, bonus up to £10,000", 28000, 28000],
  ["Salary £28,000 Bonus £12,000 Pension 5%", 28000, 28000],
  ["£28,000 - 25 days holiday - hybrid", 28000, 28000],
  ["£28k - 40 hours a week", 28000, 28000],
  ["£28k-32", 28000, null],
  ["Salary: £28,000 increasing to £45,000 after training", 45000, 45000],
  ["Up to £45k OTE, £28k basic", 28000, 28000],
  ["The successful candidate will receive £30,000 per annum.", 30000, 30000],
  ["We offer visa sponsorship, £35,000 salary", 35000, 35000],
  ["Salary: £28,000 (€32,000)", 28000, 28000],
  ["London £40k, Manchester £30k", 40000, 40000],
  ["Salary\nLondon: £36,000\nLeeds: £31,000", 36000, 36000],
  ["£14 an hour (£29,120 per annum)", 29120, 29120],
  ["💰 £31,000 | 📍 Leeds | Hybrid", 31000, 31000],
  ["You'll be paid £27,000 and we give every new starter £10,000 in shares.", 27000, 27000],
  ["We raised £20,000,000. The salary is £32,000.", 32000, 32000],
  ["Salary: £31,000 inclusive of London weighting", 31000, 31000],
  ["Compensation\n£29,000 - £31,000", 29000, 31000],
  ["Training salary: £24,000", 24000, 24000],
  // No certain top.
  ["From £30,000", 30000, null],
  ["Salary from £30,000 a year", 30000, null],
  ["Salary starting at £28,000", 28000, null],
  ["Minimum salary of £30,000", 30000, null],
  ["Salary: £30,000+", 30000, null],
  ["Salary: £28,000 - £32,000+", 28000, null],
  ["£30,000 or more", 30000, null],
  ["Salary £31,000 + £4,000 London weighting", 31000, null],
  ["The base salary range is £25,000-£32,00k", 25000, null],
  ["Salary £30,000. OTE £45,000.", 30000, null],
  // Answered by the range elsewhere in the advert.
  ["Salary from £30,000\nSalary: £30,000 to £33,000", 30000, 33000],
  // The advert says which part is the basic pay.
  ["£45,000 OTE (basic salary £29,000)", 29000, 29000],
  ["Basic £28,000, OTE £45,000", 28000, 28000],
];
const NOT_STATED = [
  "Competitive salary", "£14.50 per hour", "£12-£14/hour", "£250 a day", "Day rate £450 - £500", "£15,000 per month", "£12,000 pcm", "Salary: £2,400 a month",
  "£12,000 annual bonus", "A sign-on bonus of £10,000", "We pay a £10,000 sign-on bonus.", "£30,000 budget", "You will manage a budget of £30,000 a year.", "A training fund worth £25,000",
  "Turnover of £30k", "Deals priced from £20,000", "We raised £30,000 in our first funding round.", "Our £12m seed round", "£32 million", "£30bn", "Typical sales will be £20k to £200k.",
  "Salary: $30,000", "Salary: €30,000 to €35,000", "Salary $28k-$32k", "Salary: 28,000 per annum", "£100K + potential | Commission-only", "OTE £45,000", "Our consultants earn £30,000 a year.",
  "A Skilled Worker visa needs a minimum salary of £38,700.", "This role does not meet the £41,700 salary threshold for sponsorship.", "Salary sacrifice up to £10,000", "Customers earning a salary of £30,000 or less",
  "People on low incomes under £30,000 a year", "Our platform costs £30,000 a year", "The tool runs at £30,000 a year for most teams", "Salary: £30,000 OTE",
  "Equity: £30,000 in equal share options", "Life assurance of £30,000", "Customers save £30,000 a year.", "Relocation allowance of £10,000", "£1,000 learning budget", "Prizes: win £25,000", "£500", "",
];

test("statedSalary reads the yearly pay an advert states, and nothing else", async () => {
  const { statedSalary } = await import("../src/lib/visaSalary.ts");
  for (const [text, low, high] of STATED) {
    const pay = statedSalary(text);
    assert.deepEqual([pay?.low, pay?.high], [low, high], text);
  }
  for (const text of NOT_STATED) assert.equal(statedSalary(text), null, text);
  const partTime = (text: string) => statedSalary(text)?.partTime;
  for (const text of ["£38,000 pro rata", "£38,000 FTE", "Salary: £20-25k based on a 24h week", "Part-time\nSalary: £36,000"]) assert.equal(partTime(text), true, text);
  for (const text of ["Salary: £38,000, 37.5 hours a week", "Full-time or part-time\nSalary: £38,000"]) assert.equal(partTime(text), false, text);
});

test("visaSalary: the two sentences, for the two people they are for", async () => {
  const { visaSalary, visaStretch, PAY_UNDER, PAY_FOR_SOME, BASIC_UNDER, BASIC_FOR_SOME } = await import("../src/lib/visaSalary.ts");
  assert.equal(PAY_UNDER, "This job pays under £33,400. A Skilled Worker visa usually needs more. Ask the employer first.");
  assert.equal(PAY_FOR_SOME, "This salary is enough for a Skilled Worker visa only for some people, such as those on a Student or Graduate visa.");
  const say = (text: string, status = "needs_sponsorship", title = "Data Analyst", company = "Oakline") => visaSalary(text, title, company, status)?.text ?? null;
  const cases: [string, string | null][] = [
    ["Salary: £28,000", PAY_UNDER], ["Salary: £33,399", PAY_UNDER], ["Salary: £33,400", PAY_FOR_SOME], ["Salary: £30,000 - £41,699", PAY_FOR_SOME],
    ["Salary: £41,700", null], ["Salary: £30,000 - £45,000", null], ["Competitive salary", null], ["Salary from £30,000", null],
    ["London £40k, Manchester £30k", PAY_FOR_SOME],
    // With commission the job may pay more, so only the basic pay is named.
    ["Salary: £28,000 plus commission", BASIC_UNDER], ["£45,000 OTE (basic salary £29,000)", BASIC_UNDER], ["Basic salary £38,000. OTE £45,000.", BASIC_FOR_SOME], ["OTE £35,000", null],
    // Pro rata pay under the limit is under it either way. Above it, what this job pays is not certain.
    ["Salary: £28,000 pro rata", PAY_UNDER], ["Salary: £38,000 pro rata", null],
  ];
  for (const status of ["needs_sponsorship", "time_limited"])
    for (const [text, sentence] of cases) assert.equal(say(text, status), sentence, `${status}: ${text}`);
  for (const status of ["full", "unknown", "", null, undefined]) assert.equal(visaSalary("Salary: £28,000", "Data Analyst", "Oakline", status), null, String(status));
  const low = "Salary: £28,000";
  for (const title of ["Staff Nurse", "Maths Teacher", "Care Assistant", "Senior Carer", "Junior Doctor", "Prison Officer"]) assert.equal(say(low, undefined, title), null, title);
  for (const company of ["Leeds Teaching Hospitals NHS Trust", "Oak Primary School", "River College", "University of Leeds", "Elm Care Home"]) assert.equal(say(low, undefined, undefined, company), null, company);
  assert.equal(say(low + "\nPaid on Agenda for Change Band 5", undefined, "Administrator", ""), null);
  assert.equal(say(low + "\nWe build software for 300k NHS staff. A university degree helps.", undefined, "Customer Care Advisor"), PAY_UNDER);
  // Only a person who needs a sponsor now, and only the first sentence.
  assert.equal(visaStretch(low, "Data Analyst", "Oakline", "needs_sponsorship"), PAY_UNDER);
  assert.equal(visaStretch(low, "Data Analyst", "Oakline", "time_limited"), null);
  assert.equal(visaStretch("Salary: £38,000", "Data Analyst", "Oakline", "needs_sponsorship"), null);
  for (const text of [PAY_UNDER, PAY_FOR_SOME, BASIC_UNDER, BASIC_FOR_SOME]) assert.doesNotMatch(text, /you (?:will|can|cannot|can't|won't)|—|%/i);
});

test("low pay is a stretch on Jobs and for a pasted link, never a skip, and never holds a job the user chose", async () => {
  const { PAY_UNDER } = await import("../src/lib/visaSalary.ts");
  const { feedVerdict } = await import("../src/lib/agent/feedMatch.ts");
  const { postingVerdict, waitsForUser } = await import("../src/lib/agent/postingVerdict.ts");
  const cv = "Alex Green\nBackend Engineer\nSkills: Python, SQL, React, AWS";
  const body = "Work alongside developers building and testing software with Python, SQL, React and AWS.";
  const eligibility = (status: string) => ({ rightToWork: { status, countries: ["UK"] } });
  const job = (description: string, company = "Oakline") => ({ board: "lever", slug: "oak", external_id: "1", url: "https://jobs.lever.co/oak/1", title: "Graduate Software Engineer", company, location: "London", description, posted_at: null });
  const feed = (pay: string, status: string, company?: string) => feedVerdict(cv, [], eligibility(status), [], Date.now())(job(`${body}\n${pay}`, company) as never);
  const paste = (pay: string, status: string, company = "Oakline") => postingVerdict({ title: "Graduate Software Engineer", company, text: `${body}\n${pay}`, ats: "lever", existingApps: [], eligibility: eligibility(status), masterCv: cv });
  // "review" is what the Jobs page stamps Stretch.
  const low = feed("Salary: £28,000", "needs_sponsorship");
  assert.deepEqual([low.reason, "progress" in low && low.progress], [PAY_UNDER, 3]);
  const held = paste("Salary: £28,000", "needs_sponsorship");
  assert.deepEqual([held.verdict, held.reasons, held.ask], ["stretch", [PAY_UNDER], undefined]);
  assert.equal(waitsForUser(held, false), true);
  assert.equal(waitsForUser(held, true), false);
  assert.equal(waitsForUser(held, "ticked"), false);
  for (const [pay, status, company] of [["Salary: £28,000", "time_limited"], ["Salary: £28,000", "full"], ["Salary: £38,000", "needs_sponsorship"], ["Competitive salary", "needs_sponsorship"], ["Salary: £28,000", "needs_sponsorship", "River College"]] as const) {
    assert.equal(feed(pay, status, company).verdict, "Apply", `${pay} ${status}`);
    assert.equal(paste(pay, status, company).verdict, "strong", `${pay} ${status}`);
  }
  // What rules a job out still comes first.
  assert.equal(paste("Salary: £28,000. We cannot sponsor visas for this role.", "needs_sponsorship").verdict, "skip");
});

test("Tailor says it once: the reason for one person, a quiet note for the other", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: Checking, autoContinue, jobVerdict } = await import("../src/app/app/Checking.tsx");
  const { PAY_UNDER, PAY_FOR_SOME, VISA_PAY_URL } = await import("../src/lib/visaSalary.ts");
  const check = (pay: string, status: string, more = {}) => {
    const jobDescription = `Python role. ${pay}`;
    const receipt = jobVerdict({ jobDescription, gateRead: "apply", gateVerdicts: [], shownTriage: null, gateInfo: { role: "Data Analyst", company: "Oakline" }, eligibility: { rightToWork: { status } },
      gateExtras: { companyHits: { jd: jobDescription, hits: [] }, evidence: { items: [] } }, ...more } as never);
    return { receipt, html: renderToStaticMarkup(createElement(Checking, { receipt, choose() {}, proceed() {} })) };
  };
  const times = (html: string, text: string) => html.split(text).length - 1;
  const now = check("Salary: £28,000", "needs_sponsorship");
  assert.deepEqual([now.receipt?.stamp, now.receipt?.reason], ["Stretch", PAY_UNDER]);
  const later = check("Salary: £28,000", "time_limited");
  assert.equal(later.receipt?.stamp, "Apply");
  assert.notEqual(later.receipt?.reason, PAY_UNDER);
  const some = check("Salary: £38,000", "needs_sponsorship");
  assert.equal(some.receipt?.stamp, "Apply");
  for (const [{ receipt, html }, sentence] of [[now, PAY_UNDER], [later, PAY_UNDER], [some, PAY_FOR_SOME]] as const) {
    assert.equal(times(html, sentence), 1);
    assert.match(html, /Amounts from <a href="https:\/\/www\.gov\.uk\/skilled-worker-visa\/[^"]+"[^>]*>GOV\.UK<\/a>, read on 28 December 2026\./);
    assert.equal(autoContinue(receipt), true, "it never stops the user");
  }
  assert.ok(now.html.includes(VISA_PAY_URL));
  for (const status of ["full", "unknown"]) assert.doesNotMatch(check("Salary: £28,000", status).html, /GOV\.UK|33,400/);
  assert.doesNotMatch(check("Competitive salary", "needs_sponsorship").html, /GOV\.UK/);
  // A skip keeps its own reason.
  const skipped = check("Salary: £28,000", "needs_sponsorship", { companyBlocks: true });
  assert.equal(skipped.receipt?.stamp, "Skip");
  assert.equal(times(skipped.html, PAY_UNDER), 1);
  assert.notEqual(skipped.receipt?.reason, PAY_UNDER);
});

test("the pay reader stays quick on hostile text", async () => {
  const { visaSalary } = await import("../src/lib/visaSalary.ts");
  visaSalary("Salary: £28,000 to £32,000", "Analyst", "Oakline", "needs_sponsorship");
  for (const part of [" ", ",", "£", "£ ", "1,", "1", "£1", "£28,000", "£28,000 ", "£28k-", "GBP ", "salary ", "salary £", "and ", "+", "(", "- ", "minimum a ", "£20,000 a year, bonus ", "£28,000\n", ". "])
    for (const start of ["", "Salary: £28,000", "from £"]) {
      const text = start + part.repeat(Math.ceil(19_000 / part.length));
      const ms = bestOfThree(() => {
        visaSalary(text, "Analyst", "Oakline", "needs_sponsorship");
      });
      assert.ok(ms < 50, `${Math.round(ms)} ms: ${start} + ${part}`);
    }
});
