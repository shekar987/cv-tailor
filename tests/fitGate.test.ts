import { bestOfThree } from "./support/timing.ts";
// tests/fitGate.test.ts — AA-3: Fit gate before anything is queued.
// 12 fictional job texts, one per rule, all verified deterministically.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitPerson, runFitGate } from "../src/lib/fitGate.ts";
import { buildTriageProfile, triageJd } from "../src/lib/triage/jdTriage.ts";

// ── Helpers ───────────────────────────────────────────────────────────────────

// The person these rules were first written for: on a visa, two years in, no Java, wants a permanent job.
const PYTHON_CV = `Sam Ade
Software Engineer

SKILLS
Python, FastAPI, TypeScript, React, SQL, AWS

EXPERIENCE
Software Engineer | Brightwell Ltd | Jan 2023 - Dec 2024
- Built Python and FastAPI services on AWS

Currently learning: Java, Kafka`;
const FIRST = fitPerson({
  rightToWork: { status: "time_limited", countries: ["UK"] }, yearsExperience: 2,
  clearance: { held: "none", eligible: false }, employmentTypes: ["permanent"],
}, PYTHON_CV);

function gate(jobText: string, ats = "greenhouse", existingApps: Array<{ company: string; date_applied: string }> = []) {
  return runFitGate({ jobText, ats, existingApps, person: FIRST });
}

// ── 1. CAPTCHA ATS — Workday → skip ──────────────────────────────────────────

test("Workday ATS is a skip before the job text is even read", () => {
  const result = gate(
    "Software Engineer at Luminos Corp. Requirements: Python, teamwork.",
    "workday"
  );
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.length > 0, "should give a reason");
  assert.ok(result.reasons[0].toLowerCase().includes("workday"), result.reasons[0]);
});

// ── 2. Contract / day rate / IR35 → skip ──────────────────────────────────────

test("Contract or day-rate wording is a hard skip", () => {
  const jd = `
    Backend Engineer — Contract Role
    Meridian Consulting · London · £450/day rate
    Inside IR35. We are looking for a contractor to join for 6 months.
    Required: Node.js, TypeScript, PostgreSQL.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /contract|day.?rate|IR35/i.test(r)), JSON.stringify(result.reasons));
});

// ── 3. Security clearance → skip ──────────────────────────────────────────────

test("Security clearance requirement is a hard skip", () => {
  const jd = `
    Software Engineer — Secure Intelligence Group
    Location: Cheltenham, UK
    You must hold or be eligible for SC clearance before joining.
    Tech stack: Python, AWS, Terraform.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /security.?clearance|SC/i.test(r)), JSON.stringify(result.reasons));
});

// ── 4. Five years' UK residence → skip ────────────────────────────────────────

test("Five years' UK residence requirement is a hard skip", () => {
  const jd = `
    Junior Software Developer · Orion Defence Systems · Bristol
    Applicants must have been continuously resident in the United Kingdom
    for at least 5 years.
    Skills: Python, SQL, Git.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /5.*years|UK.*residen/i.test(r)), JSON.stringify(result.reasons));
});

// ── 5. No sponsorship ever → skip ─────────────────────────────────────────────

test("No sponsorship now or in the future is a hard skip", () => {
  const jd = `
    Full Stack Engineer — Apex Financial Technologies
    London / Hybrid
    We are unable to offer visa sponsorship now or in the future.
    Requirements: React, TypeScript, Node.js, AWS.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /sponsor/i.test(r)), JSON.stringify(result.reasons));
});

// ── 6. 3+ years required → skip ───────────────────────────────────────────────

test("Minimum 3+ years experience is a hard skip", () => {
  const jd = `
    Software Engineer — NovaTech Solutions
    Edinburgh (Hybrid)
    Requirements:
    - At least 3 years of professional software engineering experience.
    - Proficiency in Python and Django.
    - Experience with CI/CD pipelines.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /3.*year|years.*required/i.test(r)), JSON.stringify(result.reasons));
});

// ── 7. Undefendable core language (Java) → skip ───────────────────────────────

test("Java as the required core language is a hard skip", () => {
  const jd = `
    Software Engineer (Java) — Stellar Payments Ltd
    Manchester / Remote
    We are looking for someone to join our payments team.
    Requirements:
    - 2+ years of experience with Java (Spring Boot).
    - Experience with Kafka and PostgreSQL.
    Nice to have: Kotlin, AWS.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /Java|core language/i.test(r)), JSON.stringify(result.reasons));
});

// ── 8. Stale posting (>30 days) → skip ────────────────────────────────────────

test("Posting older than 30 days is a skip (not just stretch)", () => {
  const jd = `
    Graduate Software Engineer — Bright Futures Analytics
    London · Full-time
    Posted 45 days ago
    Requirements: Python, SQL, communication skills.
    Salary: £35,000 – £40,000 per year.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /stale|old|posting/i.test(r)), JSON.stringify(result.reasons));
});

// ── 9. 90-day duplicate → skip ────────────────────────────────────────────────

test("Same company applied to within 90 days is a skip", () => {
  const jd = `
    Junior Developer at Ellipse Analytics Ltd, we are growing
    London / Hybrid
    Join our growing engineering team.
    Requirements: JavaScript, React, PostgreSQL.
  `;
  const ninetyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const result = gate(jd, "greenhouse", [
    { company: "Ellipse Analytics", date_applied: ninetyDaysAgo },
  ]);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /applied|90 days|Ellipse/i.test(r)), JSON.stringify(result.reasons));
});

// ── 10. Fixed-term contract → stretch ─────────────────────────────────────────

test("Fixed-term contract is a stretch (not a hard skip)", () => {
  const jd = `
    Software Engineer — 12-month FTC — Cloudrise Ltd
    Remote
    This is a fixed-term contract covering a period of strategic growth.
    You will work on our Python microservices and AWS infrastructure.
    Salary: £45,000 pro-rata.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "stretch");
  assert.ok(result.reasons.some((r) => /fixed.?term|FTC/i.test(r)), JSON.stringify(result.reasons));
});

// ── 11. Mid/senior seniority signal → stretch ─────────────────────────────────

test("Explicit mid/senior seniority signal is a stretch", () => {
  const jd = `
    Mid-Level Software Engineer — Cascade Systems
    Bristol / Hybrid
    We are looking for a mid-level engineer with some prior professional experience.
    You should be comfortable working independently on complex features.
    Tech: Python, Django, PostgreSQL, AWS.
    Salary: £50,000 – £60,000.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "stretch");
  assert.ok(result.reasons.some((r) => /mid|senior|seniority/i.test(r)), JSON.stringify(result.reasons));
});

// ── 12. Clean posting → strong ────────────────────────────────────────────────

test("A clean graduate-friendly posting is a strong match", () => {
  const jd = `
    Graduate Software Engineer — Prism Digital Ltd
    London (Hybrid)
    Posted 10 days ago
    We welcome recent graduates and those in the first year of their career.
    No sponsorship restrictions — we support visa applications.
    Salary: £38,000 – £42,000 per year.
    Requirements:
    - Knowledge of Python or JavaScript.
    - Eagerness to learn and grow.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "strong");
  assert.equal(result.reasons.length, 0);
});

// ── Extra: empty job text with non-CAPTCHA ATS passes through ─────────────────

test("Empty job text with a non-CAPTCHA ATS gives strong (text not fetched yet)", () => {
  const result = gate("", "greenhouse");
  assert.equal(result.verdict, "strong");
  assert.equal(result.reasons.length, 0);
});

// ── Extra: 90-day duplicate outside the window is not a skip ─────────────────

test("Application older than 90 days does not trigger duplicate skip", () => {
  const jd = `
    Junior Developer at Ellipse Analytics Ltd, we are growing
    London / Hybrid
    Requirements: JavaScript, React, PostgreSQL.
  `;
  const ninetyOneDaysAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
  const result = gate(jd, "greenhouse", [
    { company: "Ellipse Analytics", date_applied: ninetyOneDaysAgo },
  ]);
  // Should not skip on the duplicate rule; may still be strong/stretch based on JD content
  assert.ok(
    result.reasons.every((r) => !/applied|90 days/i.test(r)),
    "should not mention the 90-day rule: " + JSON.stringify(result.reasons)
  );
});

// ── JH-151: a rule stops a job only when it is true for this person ──────────

const JAVA_CV = "Tom Reid\nJava Developer\n\nSKILLS\nJava, Spring Boot, SQL, AWS, Machine learning\n\nEXPERIENCE\nJava Developer | Brightwell Ltd | Jan 2021 - Present\n- Built Java and Spring Boot services on AWS with SQL";
const SETTLED = { rightToWork: { status: "full", countries: ["UK"] }, yearsExperience: 6, clearance: { held: "none", eligible: true }, employmentTypes: ["permanent"], availability: { status: "now" } };
const read = (settings: object, text: string, cv = PYTHON_CV, title = "Software Engineer") =>
  runFitGate({ jobText: `${title}\n${text}`, ats: "greenhouse", existingApps: [], person: fitPerson(settings, cv) });

// For each rule: the advert, someone it stops or holds, someone it says nothing about, and a person who has not answered.
const RULES: { rule: string; text: string; title?: string; against: [object, "skip" | "stretch", RegExp, string?]; fine: [object, string?]; open?: RegExp; openCv?: string }[] = [
  { rule: "years", text: "Requirements\n- 3+ years of software experience",
    against: [{ yearsExperience: 2 }, "skip", /^It asks for 3\+ years, and you have 2\.$/], fine: [{ yearsExperience: 6 }], open: /^It asks for 3\+ years\. Do you have/ },
  { rule: "sponsorship", text: "We are unable to offer visa sponsorship now or in the future.",
    against: [{ rightToWork: { status: "needs_sponsorship" } }, "skip", /does not sponsor visas, and you need/], fine: [{ rightToWork: { status: "full" } }], open: /does not sponsor visas\. Do you need/ },
  { rule: "sponsorship later", text: "We are unable to offer visa sponsorship now or in the future.",
    against: [{ rightToWork: { status: "time_limited" } }, "skip", /later, and your right to work has an end date/], fine: [{ rightToWork: { status: "full" } }] },
  { rule: "clearance", text: "You must hold SC clearance.",
    against: [{ clearance: { held: "none" } }, "skip", /security clearance, which you do not have/], fine: [{ clearance: { held: "dv" } }], open: /mentions security clearance\. Do you have it/ },
  { rule: "clearance to get", text: "You must be eligible for SC clearance.",
    against: [{ clearance: { held: "none", eligible: false } }, "skip", /you said you cannot get it/], fine: [{ clearance: { held: "none", eligible: true } }], open: /could you get it/ },
  { rule: "residence", text: "You must have lived in the UK for at least 5 years.",
    against: [{ clearance: { eligible: false } }, "skip", /5 years of living in the UK/], fine: [{ clearance: { eligible: true } }], open: /Have you lived here that long/ },
  { rule: "contract", text: "Contract role, inside IR35.",
    against: [{ employmentTypes: ["permanent"] }, "skip", /contract or day-rate work, which you did not ask for/], fine: [{ employmentTypes: ["permanent", "contract"] }], open: /contract or day-rate work\. Is that right/ },
  { rule: "self-employed", text: "Contract type: Freelance / Self-Employed (commission only)",
    against: [{ employmentTypes: ["contract"] }, "stretch", /self-employed work\. Is that right/], fine: [{ employmentTypes: ["contract"] }, "skip"], open: /self-employed work\. Is that right/ },
  { rule: "fixed term", text: "This is a 12-month fixed-term contract.",
    against: [{ employmentTypes: ["permanent"] }, "stretch", /fixed-term contract, which you did not ask for/], fine: [{ employmentTypes: ["fixed_term"] }], open: /fixed-term contract\. Is that right/ },
  { rule: "senior", title: "Senior Software Engineer", text: "Build APIs.",
    against: [{ yearsExperience: 2 }, "stretch", /looks like a senior job.*you have 2/], fine: [{ yearsExperience: 6 }], open: /Set your years of experience/ },
  { rule: "mid-level", title: "Mid-level Software Engineer", text: "Build APIs.",
    against: [{ yearsExperience: 1 }, "stretch", /mid-level job.*3 or more years, and you have 1/], fine: [{ yearsExperience: 3 }], open: /Set your years of experience/ },
  { rule: "staff", title: "Staff Software Engineer", text: "Build APIs.",
    against: [{ yearsExperience: 6 }, "stretch", /staff job, a step above senior/], fine: [{ yearsExperience: 9 }], open: /Set your years of experience/ },
  { rule: "language", text: "Requirements\n- Strong experience with Java",
    against: [{}, "skip", /^It asks for Java, which your CV does not show\.$/], fine: [{}, "java"], open: /asks for Java\. Have you worked with it/, openCv: "" },
  { rule: "pay", text: "Salary: £28,000 per annum",
    against: [{ salaryExpectation: "£35,000" }, "stretch", /pay is below what you asked for/], fine: [{}] },
  { rule: "start date", text: "Start date: September 2031",
    against: [{ rightToWork: { status: "full" }, availability: { status: "from", from: "2032-01" } }, "stretch", /starts in Sep 2031, and you can start from Jan 2032/],
    fine: [{ rightToWork: { status: "full" }, availability: { status: "now" } }], open: /Can you start then/ },
  { rule: "first job", title: "Graduate Software Engineer", text: "Build APIs.",
    against: [{ yearsExperience: 6 }, "stretch", /people starting out, and you have 6/], fine: [{ yearsExperience: 1 }] },
  { rule: "too many years", text: "Requirements\n- No more than 2 years of experience",
    against: [{ yearsExperience: 6 }, "stretch", /no more than 2 years, and you have 6/], fine: [{ yearsExperience: 2 }] },
];
for (const { rule, text, title, against, fine, open, openCv } of RULES) {
  test(`the ${rule} rule counts only for the people it is true for`, () => {
    const no = read(against[0], text, PYTHON_CV, title);
    assert.equal(no.verdict, against[1], JSON.stringify(no));
    assert.match(no.reasons[0], against[2]);
    if (fine[1] !== "skip") assert.deepEqual(read(fine[0], text, fine[1] === "java" ? JAVA_CV : PYTHON_CV, title), { verdict: "strong", reasons: [], matched: 0, total: no.total });
    if (!open) return;
    // Not answered: never Apply, and never a silent no.
    const asked = read({}, text, openCv ?? PYTHON_CV, title);
    assert.equal(asked.verdict, "stretch", JSON.stringify(asked));
    assert.match(asked.reasons[0], open);
    // A rule that used to stop everybody waits for an answer. A tick on the Jobs page is not one.
    if (against[1] === "skip") assert.equal(asked.ask, "answer");
  });
}

test("the first person these rules were written for gets no new Apply from any rule", () => {
  for (const { rule, text, title, fine } of RULES) {
    if (rule === "pay" || rule === "first job" || rule === "too many years") continue; // never held them back
    const verdict = gate(`${title ?? "Software Engineer"}\n${text}`).verdict;
    assert.notEqual(verdict, "strong", `${rule} ${JSON.stringify(fine)}`);
  }
});

test("a language is read from the CV, a framework counts, and what is still being learnt does not", () => {
  const asks = (line: string, cv: string) => read({}, `Requirements\n- ${line}`, cv);
  const withLine = (line: string) => `${PYTHON_CV.split("\n\nCurrently")[0]}\n- ${line}`;
  assert.equal(asks("Strong experience with C#", withLine("Built .NET services\n- Moved the .NET services to Azure")).verdict, "strong");
  assert.equal(asks("Proficient in Golang", withLine("Wrote Go workers\n- Kept the Golang queue running")).verdict, "strong");
  assert.equal(asks("Strong experience with Java", withLine("Built JavaScript pages")).verdict, "skip", "JavaScript is not Java");
  assert.equal(asks("Strong experience with Java", PYTHON_CV).verdict, "skip", "currently learning Java");
  assert.equal(asks("Strong experience with Java", `${PYTHON_CV.split("\n\nCurrently")[0]}\n\nCurrently learning:\n- Java\n- Rust`).verdict, "skip", "a list under that heading");
  // "Machine learning" is a skill: a line that names it still counts as work.
  const scientist = "Data Scientist\n\nEXPERIENCE\nData Scientist | Brightwell Ltd | Jan 2021 - Present\n- Built machine learning services in Python and Java\n- Moved the Java services to AWS";
  assert.equal(asks("Strong experience with Java", scientist).verdict, "strong");
  assert.deepEqual(triageJd("Requirements\n- Experience with Python", buildTriageProfile({}, scientist)).hits, []);
  // The second language counts as much as the first.
  assert.match(asks("Strong experience with Java\n- Strong experience with Rust", JAVA_CV).reasons[0], /asks for Rust/);
  // A choice: one of them is enough, none of them is a question, and "and" is not a choice.
  assert.equal(asks("Proficient in Java, Go or Python", PYTHON_CV).verdict, "strong");
  assert.deepEqual([asks("Proficient in Java or similar", PYTHON_CV)].map((x) => [x.verdict, x.ask]), [["stretch", "answer"]]);
  assert.equal(asks("Proficient in Java and Python", PYTHON_CV).verdict, "skip");
});

test("words that only look like a rule stop nobody", () => {
  for (const text of [
    "Requirements\n- Expertise in go-to-market planning", "Requirements\n- 2 years experience in Go To Market work",
    "You will start marketing campaigns.", "The start may move.", "We will start decorating soon.",
    "No security clearance is required for this role.", "Requirements\n- Knowledge of DV, safeguarding and domestic abuse",
    "We use this to assess your application for employment or an independent contractor role, as applicable.",
  ]) assert.deepEqual(gate(`Marketing Manager\n${text}`).reasons, [], text);
  // Without clearance you are out: that "without" is a stop, not a relief.
  assert.equal(gate("Engineer\nApplicants without SC clearance cannot be considered.").verdict, "skip");
});

test("clearance: what is asked, and how much of it", async () => {
  const { judgeClearance } = await import("../src/lib/ownRules.ts");
  const level = (sentence: string, held: string, eligible: boolean | null = null) => judgeClearance(sentence, { held, eligible } as never)?.level ?? "fine";
  for (const [sentence, held, eligible, want] of [
    ["Active UK security clearance is required.", "sc", null, "fine"],
    ["Active UK security clearance is required.", "none", true, "skip"], // Eligible is not the same as having it now.
    ["Active UK security clearance is required.", "bpss", null, "skip"],
    ["Active DV clearance is required.", "sc", true, "skip"],
    ["You may need to be eligible for UK Developed Vetting (DV).", "sc", true, "stretch"],
    ["Able to obtain and keep security clearance (eg: SC or DV).", "none", true, "fine"],
    ["Security clearance or the ability to obtain a clearance.", "none", true, "fine"],
    ["You must hold SC clearance and be able to travel.", "none", true, "skip"],
    ["Active clearance, or willingness to obtain it, is beneficial but not necessary.", "none", false, "stretch"],
    ["Willing to undergo a German security clearance.", "sc", true, "stretch"],
    ["Active high-level security clearance.", "sc", true, "stretch"],
    ["We deliver with security-cleared partners.", "none", false, "stretch"],
    ["We deliver with security-cleared partners.", "none", true, "fine"],
  ] as const) assert.equal(level(sentence, held, eligible), want, `${held} ${eligible}: ${sentence}`);
});

test("the start date says why, and a passed one is never Apply", () => {
  assert.match(read(SETTLED, "Start date: January 2020").reasons[0], /has passed/);
  assert.match(read({ ...SETTLED, rightToWork: { status: "time_limited" } }, "Start date: September 2031").reasons[0], /right to work covers it/);
});

test("a right to work in another country is not one here", () => {
  const no = "We are unable to offer visa sponsorship now or in the future.";
  assert.equal(read({ rightToWork: { status: "full", countries: ["Ireland"] } }, no).verdict, "stretch");
  assert.equal(read({ rightToWork: { status: "full", countries: ["United Kingdom", "Ireland"] } }, no).verdict, "strong");
});

test("a language named once, in one bullet, is a question and not a match", () => {
  const cv = (skills: string, extra = "") => `Sam Ade\n\nSKILLS\n${skills}\n\nEXPERIENCE\nDeveloper | Oak Ltd | Jan 2021 - Present\n- Built payment services in Python and FastAPI\n- Wrote a small stock tool in Java during a short course${extra}`;
  const ad = "Requirements\n- Strong experience with Java\n- Experience with SQL";
  const once = read({}, ad, cv("Python, FastAPI, SQL"));
  assert.deepEqual([once.verdict, once.reasons[0]], ["stretch", "It asks for Java. Your CV names it only once. Could you work in it every day?"]);
  // In the skills list, or in two lines of the CV: theirs.
  assert.equal(read({}, ad, cv("Python, Java, SQL")).verdict, "strong");
  assert.equal(read({}, ad, cv("Python, SQL", "\n- Moved the Java billing service to AWS")).verdict, "strong");
  // The job takes either language, and one of them is theirs.
  assert.equal(read({}, "Requirements\n- Strong experience with Java or Python", cv("Python, SQL")).verdict, "strong");
  assert.equal(read({}, "Requirements\n- Strong experience with Java or similar", cv("Python, SQL")).verdict, "stretch");
});

test("no pay is too low until the user says what they want", () => {
  assert.equal(read({}, "Salary: £24,000 per annum", PYTHON_CV, "Staff Nurse").verdict, "strong");
});

test("Jobs, a pasted link, Tailor and the tick on Jobs read the same person", async () => {
  const { feedVerdict } = await import("../src/lib/agent/feedMatch.ts");
  const { postingVerdict, waitsForUser } = await import("../src/lib/agent/postingVerdict.ts");
  const { triageLine } = await import("../src/lib/triage/jdTriage.ts");
  const text = "Build Java services on AWS with SQL.\nRequirements\n- 4+ years of experience with Java\n- You must hold SC clearance\nContract role, outside IR35. We cannot sponsor visas now or in the future.";
  const job = { board: "greenhouse", slug: "a", external_id: "1", title: "Java Developer", company: "Oak", url: "https://jobs.example/1", location: "London", description: text } as never;
  const feed = (settings: object, cv = JAVA_CV) => feedVerdict(cv, ["Java Developer"], settings, [], Date.now(), [], true);
  const paste = (settings: object, cv = JAVA_CV) => postingVerdict({ title: "Java Developer", text, ats: "greenhouse", existingApps: [], eligibility: settings, masterCv: cv });
  const cleared = { ...SETTLED, clearance: { held: "sc" }, employmentTypes: ["contract"] };
  assert.equal(feed(cleared)(job).verdict, "Apply", feed(cleared)(job).reason);
  assert.equal(paste(cleared).verdict, "strong", paste(cleared).reasons[0]);
  assert.equal(triageJd(text, buildTriageProfile(cleared, JAVA_CV)).verdict, "apply");
  // One answer the other way each time.
  for (const [change, reason] of [[{ yearsExperience: 3 }, /4\+ years, and you have 3/], [{ clearance: { held: "none" } }, /clearance, which you do not have/],
    [{ employmentTypes: ["permanent"] }, /did not ask for/], [{ rightToWork: { status: "needs_sponsorship" } }, /sponsor/]] as const) {
    assert.equal(feed({ ...cleared, ...change })(job).verdict, "Skip");
    assert.match(paste({ ...cleared, ...change }).reasons.join(" "), reason);
    assert.equal(paste({ ...cleared, ...change }).verdict, "skip");
    const triage = triageJd(text, buildTriageProfile({ ...cleared, ...change }, JAVA_CV));
    assert.equal(triage.verdict, "skip");
    assert.match(triageLine(triage.hits[0]), reason);
  }
  // Nobody asked them yet: a question they see, that a tick does not answer.
  const open = feed({})(job);
  assert.deepEqual([open.verdict, feed({}).canSuggest(job)], ["Skip", true]);
  assert.match(open.reason, /\?$/);
  assert.equal(waitsForUser(paste({}), "ticked"), true);
  assert.equal(waitsForUser(paste({}), true), false);
  const triage = triageJd(text, buildTriageProfile({}, JAVA_CV));
  assert.equal(triage.verdict, "review");
  assert.ok(triage.hits.some((hit) => hit.ask));
  const { autoContinue, jobVerdict } = await import("../src/app/app/Checking.tsx");
  const receipt = jobVerdict({ jobDescription: text, gateRead: "apply", gateVerdicts: [], shownTriage: triage, eligibility: {}, gateExtras: { companyHits: { jd: text }, evidence: { items: [] } } } as never)!;
  assert.equal(receipt.stamp, "Stretch");
  assert.equal(autoContinue(receipt), false, "Tailor waits for them too");
  assert.match(receipt.reason, /\?$/, "and shows the whole question");
});

test("a job the user picked on the Jobs page is checked against their answers, not the first person's", async () => {
  const { validateBoard } = await import("../src/lib/agent/jobsBoard.ts");
  const row = { url: "https://jobs.lever.co/demo/1", board: "lever", title: "Java Developer", company: "Oak", location: "London", description: "Requirements\n- 4+ years of experience with Java", refreshed_at: "" };
  const check = (settings: object, text: string) => validateBoard({ from: (table: string) => ({
    select() { return this; }, gte() { return this; }, in() { return this; }, eq() { return this; }, maybeSingle() { return this; },
    throwOnError: () => ({ data: table === "public_job_feed" ? [row] : table === "user_settings" ? { eligibility: settings } : table === "master_cvs" ? { text } : [] }),
  }) } as never, "me", [row.url], 5);
  assert.equal((await check(SETTLED, JAVA_CV)).jobs?.length, 1);
  assert.match((await check(SETTLED, PYTHON_CV)).rejected![0].reason, /Java, which your CV does not show/);
  assert.match((await check({ yearsExperience: 1 }, JAVA_CV)).rejected![0].reason, /you have 1/);
});

test("\"such as\" gives a choice only for what comes after it", () => {
  const hits = (line: string, cv: string) => triageJd(`Requirements\n- ${line}`, buildTriageProfile({ yearsExperience: 4 }, cv)).hits.map((hit) => `${hit.level} ${hit.phrase.split(" (")[0]}`);
  assert.deepEqual(hits("Experience of developing in Python, and tools such as git", JAVA_CV), ["skip Python"]);
  assert.deepEqual(hits("Experience with languages such as Python, Go or Java", JAVA_CV), []);
  assert.deepEqual(hits("Experience with languages such as Python or Go", JAVA_CV), ["review Python", "review Go"]);
  assert.deepEqual(hits("Python, Go or a language like Rust", JAVA_CV), ["review Python", "review Go", "review Rust"]);
});

test("the new patterns stay quick on odd text", () => {
  const person = fitPerson({ clearance: { eligible: true } }, PYTHON_CV);
  for (const start of ["Staff ", "You must hold SC clearance ", "eligible for ", "Requirements\n- Strong experience with Java ", "start date ", "employment or ", "no security clearance "])
    for (const fill of [" ", "-", "(", "staff ", "or ", "able ", "clearance ", "like ", "Java/"]) {
      const jobText = start + fill.repeat(Math.ceil(19_000 / fill.length)) + " SC DV Python";
      const ms = bestOfThree(() => {
        runFitGate({ jobText, ats: "greenhouse", existingApps: [], person });
        fitPerson({}, jobText);
      });
      assert.ok(ms < 200, `${JSON.stringify(start + fill)} took ${Math.round(ms)} ms`);
    }
});

const BASE = "Software Engineer in London. You will build services in Python, SQL, React and AWS.";
const PERMANENT = { ...SETTLED, employmentTypes: ["permanent"], yearsExperience: 6 };
const pasted = async (extra: string, settings: object, title = "Software Engineer") => {
  const { postingVerdict } = await import("../src/lib/agent/postingVerdict.ts");
  return postingVerdict({ title, text: `${BASE}\n${extra}`, ats: "greenhouse", existingApps: [], eligibility: settings, masterCv: PYTHON_CV });
};

test("years of living in the UK are read in any wording, with their number, and never as years of work", async () => {
  const cannot = { ...PERMANENT, clearance: { held: "none", eligible: false } };
  for (const line of ["Applicants must have resided in the UK for the past five years.", "You must have been living in the UK for the last five years.",
    "You must have lived in the UK for at least 5 years.", "You need 5 years of UK address history."]) {
    const no = await pasted(line, cannot);
    assert.deepEqual([no.verdict, no.reasons[0]], ["skip", "It asks for 5 years of living in the UK, and you said you cannot be cleared for that."], line);
    const open = await pasted(line, { ...PERMANENT, clearance: undefined });
    assert.deepEqual([open.verdict, open.ask, open.reasons[0]], ["stretch", "answer", "It asks for 5 years of living in the UK. Have you lived here that long?"], line);
    assert.equal((await pasted(line, { ...PERMANENT, clearance: { held: "none", eligible: true } })).verdict, "strong", line);
  }
  // A no to five years says nothing about three, and a yes to five says nothing about ten.
  assert.match((await pasted("You must have lived in the UK for the past 3 years.", cannot)).reasons[0], /asks for 3 years of living in the UK. Have you/);
  assert.match((await pasted("You must have lived in the UK for the past 10 years.", { ...PERMANENT, clearance: { held: "none", eligible: true } })).reasons[0], /asks for 10 years/);
});

test("every question a tap answers is on the screen, in the first reason", async () => {
  const contract = await pasted("This is maternity cover.", { ...PERMANENT, employmentTypes: [] }, "Software Engineer (Contract)");
  assert.deepEqual([contract.verdict, contract.ask], ["stretch", "answer"]);
  assert.match(contract.reasons[0], /^This is contract or day-rate work\. Is that right for you\?/);
  const years = await pasted("This is a 12 month fixed term contract.\nRequirements\n- 10+ years’ experience in software engineering", { ...PERMANENT, employmentTypes: [], yearsExperience: null });
  assert.equal(years.ask, "answer");
  assert.match(years.reasons[0], /10\+ years.*Do you have that much experience\?/);
  const cleared = await pasted("This is a 12 month fixed term contract. You must hold SC clearance.", { ...PERMANENT, clearance: undefined });
  assert.equal(cleared.ask, "answer");
  assert.match(cleared.reasons[0], /^The advert mentions security clearance/);
  assert.match(cleared.reasons[1], /fixed-term contract/);
  // Two questions, one tap: both are said.
  const both = await pasted("You must hold SC clearance.\nThis is a contract role.", { ...PERMANENT, clearance: undefined, employmentTypes: [] });
  assert.match(both.reasons[0], /contract or day-rate work.*security clearance|security clearance.*contract or day-rate work/);
});

test("years that nobody asks of the reader stop nobody", () => {
  for (const line of ["LinkedIn Top Startup five years in a row. We value experience.", "Our founders have 20+ years of experience in finance."])
    assert.equal(read(PERMANENT, `${BASE}\n${line}`).verdict, "strong", line);
  const either = read({ ...PERMANENT, yearsExperience: 4 }, `${BASE}\nRequirements\n- Degree qualified or at least 8 years of experience`);
  assert.deepEqual([either.verdict, either.ask], ["stretch", "answer"]);
  // The company's years in one sentence do not hide what it asks in the next.
  assert.equal(read({ ...PERMANENT, yearsExperience: 2 }, `${BASE}\nOur team has 20+ years of experience. You need at least 8 years of experience.`).verdict, "skip");
});

test("a privacy notice is not contract work, and security vetting is clearance", async () => {
  assert.equal((await pasted("We will use this information to evaluate your application for employment or an independent contractor role, as applicable.", PERMANENT)).verdict, "strong");
  assert.equal((await pasted("This role requires national security vetting.", { ...PERMANENT, clearance: { held: "none", eligible: false } })).verdict, "skip");
});
