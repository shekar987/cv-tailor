import { bestOfThree, bestOfThreeAsync } from "./support/timing.ts";
// JH-135: a qualification that decides who can apply is asked about, never guessed and never missed,
// and a short line that states a need is not read as a heading. The adverts here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareGates, detectGates, EMPTY_ELIGIBILITY, gateLine, normalizeEligibility, openLanguage, readVerdict, summarizeGates } from "../src/lib/knockouts.ts";
import { heldQualifications, requiredQualifications } from "../src/lib/professionalQualification.ts";

/** Every wrong row at once, so one mistake does not hide the next. */
const same = (rows: [label: string, got: unknown, want: unknown][]) =>
  assert.deepEqual(rows.filter(([, got, want]) => got !== want).map(([label, got]) => `${label} => ${got}`), []);
const needs = (text: string) =>
  detectGates(text).flatMap((g) => (g.value.kind === "licence" && g.value.needs ? g.value.needs.map((n) => n.join("/")) : [])).join("+");

const SOLICITOR = "a solicitor qualification";
const ASKS: [string, string][] = [
  ["- Qualified solicitor in England and Wales", SOLICITOR],
  ["You are a qualified solicitor in England & Wales with at least 6 years PQE.", SOLICITOR],
  ["- Be a qualified solicitor or barrister of good standing in England & Wales", `${SOLICITOR}/a barrister qualification`],
  ["- Qualification as a solicitor or barrister in England and Wales, and in good standing", `${SOLICITOR}/a barrister qualification`],
  ["- A qualified lawyer with a current practising certificate; qualification in England and Wales is preferred.", "a legal qualification"],
  ["Our client is looking for a qualified solicitor to join the team.", SOLICITOR],
  ["- ACA/ACCA/CIMA qualified", "ACA/ACCA/CIMA"],
  ["- Qualified accountant (ACA, ACCA, CIMA or equivalent) with 5+ years post-qualification experience in audit", "ACA/ACCA/CIMA/an equivalent"],
  ["- A qualified accountant (ACA, ACCA, CIMA or equivalent), ideally with audit experience", "ACA/ACCA/CIMA/an equivalent"],
  ["You must be a fully qualified accountant.", "an accountancy qualification"],
  ["- ACA, ACCA or equivalent qualification.", "ACA/ACCA/an equivalent"],
  ["ACCA is essential.", "ACCA"],
  ["The advert needs you to be ACCA qualified and to lead a part-qualified team.", "ACCA"],
  ["- CPA, ACCA or equivalent with excellent technical accounting skills", "CPA/ACCA/an equivalent"],
  ["- CTA qualified", "CTA"],
  ["- CIPD Level 5", "CIPD Level 5"],
  ["- CIPD (minimum Level 5) is required", "CIPD Level 5"],
  ["- Level 7 CIPD qualified", "CIPD Level 7"],
  ["- CIPD Level 3 or equivalent qualification", "CIPD Level 3/an equivalent"],
  ["- CFA charterholder", "CFA"],
  ["- NMC registered nurse", "NMC registration"],
  ["Registered Nurse", "NMC registration"],
  ["You must have a valid NMC PIN.", "NMC registration"],
  ["You must hold current HCPC registration.", "HCPC registration"],
  ["- Chartered engineer (CEng)", "Chartered Engineer (CEng)"],
  ["- MRICS or FRICS", "RICS"],
  ["You must be FCA approved.", "FCA approval"],
  ["- HGV licence", "HGV licence"],
  ["- HGV Class 1 licence and a digital tachograph card", "HGV licence (Class 1)"],
  ["HGV Class 2 Driver", "HGV licence (Class 2)"],
  ["You must hold a valid SIA licence.", "an SIA licence"],
  ["- Full HGV Class 2 (Cat C) licence with CPC and digi card", "HGV licence (Class 2)"], ["- LGV C+E licence", "HGV licence (Class 1)"], ["Finance Manager - ACA/ACCA/CIMA Qualified", "ACA/ACCA/CIMA"],
  ["- Professional accounting qualification e.g. ACCA", "ACCA"], ["- Qualified Teacher Status (QTS)", "Qualified Teacher Status (QTS)"],
  ["Applicants without ACCA will not be considered.", "ACCA"],
  ["Requirements:\n- You need NMC registration and an SIA licence.", "NMC registration+an SIA licence"],
  ["- Qualified solicitor in England & Wales, with 4 years post qualification experience as an employment lawyer", SOLICITOR],
  ["- At least 3 years' PQE", "experience after you qualified (PQE)"],
];
const ASKS_NOTHING = [
  "- Studying towards ACCA", "- ACCA part-qualified", "- Part qualified in CIMA, ACA, ACCA or equivalent.", "- ACA finalist or qualified",
  "- Finals standard or recently qualified UK patent attorney", "- CTA, ACA, or equivalent qualification (or close to qualification).",
  "- ACCA qualified or equivalent experience", "- CIPD Level 5 or equivalent hands-on experience", "- ACCA qualified or qualified by experience",
  "- CIPD Level 5 or willing to study for it", "- CISI certificate, or willingness to obtain one", "- CIPD Level 3 qualified, or working towards it (preferred, but not required)",
  "- A degree or ACCA", "- ACCA or a finance degree", "- CIMA is a plus", "- CFA desirable", "- Ideally ACCA qualified", "- CPA or ACCA/ACA (preferred but not required).",
  "Nice to have:\n- ACCA qualified\n- CIPD Level 5", "- You will study for CIPD Level 3 with us", "- We will help you become a Chartered Engineer",
  "- We pay for your CIPD", "- Funded ACCA qualification", "Benefits:\n- CIPD Level 5\n- Gym", "- Full ACA study support", "- ACCA exam fees paid",
  "We are FCA regulated.", "We are FCA approved.", "We are an FCA authorised firm.", "You must have worked in an FCA approved firm.", "We are a Chartered firm.", "We are an ACCA approved employer.",
  "Investors include Standard Chartered Ventures.", "- Member of the Chartered Institute of Marketing is one of our partners",
  "You will report to a qualified solicitor.", "You will support our qualified solicitors with files.", "- Work with chartered accountants and tax advisers", "- Manage a team of ACCA qualified accountants",
  "- Our clients include chartered surveyors and solicitors", "- Knowledge of NMC standards", "- Good understanding of FCA rules", "- Experience instructing solicitors", "All accounts must be signed off by a qualified accountant.",
  "- ACA/ACCA qualified ideally", "- Professional development (CIPD, CIPS etc.)", "- Newly qualified solicitor or experienced paralegal", "HGV Technician", "- RICS accredited degree",
  "You do not need to be ACCA qualified.", "- AWS Certified Solutions Architect", "- Scrum Master certificate", "You will be driving growth in new markets.",
  "- Map findings to the MITRE ATT&CK framework", "- Move bidding from CPA to ROAS", "- Write clear CTA copy", "- Read the CIM and the data pack", "- Track ATT and privacy changes",
  "All qualified applicants will receive consideration.", "- Build a qualified pipeline", "- Patent attorneys are our users", "- HGV fleet reporting experience",
];

test("a qualification the advert needs is read", () => {
  same(ASKS.map(([text, want]) => [text, needs(text), want]));
});
test("a hope, a benefit, a study route or someone else's qualification is not a need", () => {
  same(ASKS_NOTHING.map((text) => [text, needs(text) + detectGates(text).filter((g) => g.category === "licence").length, "0"]));
});

const verdict = (text: string, cv = "", licences: string[] = []) =>
  compareGates(detectGates(text), normalizeEligibility({ licences }), undefined, cv).find((x) => x.gate.category === "licence")!;

test("it is a question, never a stop and never silence", () => {
  assert.deepEqual([verdict("You must hold ACCA.").verdict, verdict("You must hold ACCA.").reason], ["unknown", "The advert asks for ACCA. Do you have it?"]);
  assert.equal(verdict("- ACA/ACCA/CIMA qualified").reason, "The advert asks for ACA, ACCA or CIMA. Do you have one of them?");
  // A list of other licences is not a "no".
  assert.equal(verdict("You must hold ACCA.", "", ["Full UK driving licence"]).verdict, "unknown");
  assert.equal(verdict("You must hold ACCA.", "", ["ACCA"]).verdict, "pass");
});

test("only a plain line on the CV counts as held", () => {
  const held: [string, string][] = [
    ["- ACCA qualified", "ACCA, 2021"], ["- ACCA qualified", "Qualified accountant (ACCA) with 5 years in audit"], ["- ACCA qualified", "Jane Doe FCCA\nLondon"],
    ["- ACA/ACCA/CIMA qualified", "Professional qualifications: CIMA"], ["You must be a qualified accountant.", "ICAEW Chartered Accountant (ACA)"],
    ["- CIPD Level 5", "CIPD Level 7"], ["- CIPD Level 5", "HR adviser with CIPD Level 5 and six years in retail"], ["- CFA charterholder", "CFA charterholder"],
    ["- Qualified solicitor in England and Wales", "Admitted as a solicitor, 2018"], ["- Qualified solicitor", "Solicitor (England and Wales), Harbour Law LLP, 2019 - Present"], ["- ACCA qualified", "Finance Analyst, ACCA qualified, 2019 to 2023"], ["- ACCA qualified", "Jane Doe, ACCA"],
    ["- A qualified lawyer", "Qualified solicitor (England and Wales)"], ["- NMC registered nurse", "Registered Nurse, NMC PIN held"], ["- HGV Class 2 licence", "HGV Class 1 licence"],
    ["- Chartered engineer (CEng)", "CEng MIMechE"],
  ];
  same(held.map(([text, cv]) => [`${text} <- ${cv}`, verdict(text, cv)?.verdict, "pass"]));
  const open: [string, string][] = [
    ["- ACCA qualified", "Studying for ACCA"], ["- ACCA qualified", "ACCA part-qualified"], ["- ACCA qualified", "ACCA (9 of 13 papers passed)"], ["- ACCA qualified", "ACCA, expected 2027"],
    ["- ACCA qualified", "ACCA, 2031"], ["- ACCA qualified", "ACCA\nIn progress"], ["- ACCA qualified", "Currently studying\n- ACCA"], ["- ACCA qualified", "ACCA, 2024 - Present"],
    ["- ACCA qualified", "BSc Accounting (ACCA accredited)"], ["- ACCA qualified", "Managed three ACCA qualified accountants"], ["- ACCA qualified", "Recruited for ACCA and CIMA roles"],
    ["- ACCA qualified", "Worked with ACCA on an event"], ["- ACCA qualified", "ACA"], ["- CIPD Level 5", "CIPD Level 3"], ["- CIPD Level 5", "CIPD"], ["- CFA charterholder", "CFA Level II"],
    ["- Qualified solicitor", "Trainee Solicitor, Harbour Law"], ["- Qualified solicitor", "Legal secretary to a qualified solicitor"], ["- Qualified solicitor", "Solicitor (Scotland)"], ["- Qualified solicitor", "Instructed solicitors"],
    ...["ACCA Fundamentals level", "ACCA F1-F9", "ACCA, started 2023", "Certifications: ACCA (in view)", "Name\nLecturer, ACCA", "ACCA tutor at Kaplan", "Name\nMarketing Executive, ACCA, London, 2019-2021", "ACCA Affiliate"].map((cv): [string, string] => ["- ACCA qualified", cv]),
    ["- NMC registered nurse", "Registered Nurse, City Hospital, Lagos"], ["- NMC registered nurse", "NMC registration pending"], ["- Qualified solicitor", "Solicitor, Lagos Law, Nigeria"], ["- Qualified solicitor", "Solicitor, Harbour Law LLP"],
    ["- CIPD Level 5", "CIPD Level 5 (halfway)"], ["- CFA charterholder", "CFA Institute Research Challenge"], ["- CIMA qualified", "CIMA Certificate in Business Accounting"], ["- AAT qualified", "AAT Level 2"],
    ["- HGV Class 1 licence", "HGV Class 2 licence"], ["- NMC registered nurse", "Student nurse"], ["You must be FCA approved.", "Worked at an FCA approved firm"],
  ];
  same(open.map(([text, cv]) => [`${text} <- ${cv}`, verdict(text, cv)?.verdict, "unknown"]));
});

test("the read, the tracker line and a second question", () => {
  const verdicts = compareGates(detectGates("You must be fluent in German.\nYou must hold ACCA."), EMPTY_ELIGIBILITY);
  assert.equal(openLanguage(verdicts), "The advert asks for German. Do you speak it? The advert asks for ACCA. Do you have it?");
  const one = compareGates(detectGates("You must hold ACCA."), EMPTY_ELIGIBILITY);
  const full = { matched: 10, total: 10 };
  const advice = readVerdict(one, full, full);
  assert.deepEqual([advice.read, advice.reason], ["long_shot", "The advert asks for ACCA. Do you have it? Apply only if you do."]);
  assert.deepEqual(gateLine(summarizeGates(one, advice.read)), { label: "Not checked", detail: "Check this yourself: You must hold ACCA." });
});

test("a pasted link, the Jobs list and Tailor wait for the user", async () => {
  const { postingVerdict, waitsForUser } = await import("../src/lib/agent/postingVerdict.ts");
  const { feedVerdict } = await import("../src/lib/agent/feedMatch.ts");
  const { autoContinue, jobVerdict } = await import("../src/app/app/Checking.tsx");
  const question = "The advert asks for ACCA. Do you have it?";
  const cv = "EXPERIENCE\nSoftware Engineer, Oakline\n- Built APIs in Python, SQL and React on AWS with Docker\nSKILLS\nPython, SQL, React, AWS, Docker";
  const body = "Build APIs in Python, SQL, React, AWS and Docker in our London team. Permanent, full time.";
  const text = `${body}\nYou must be ACCA qualified.`;
  const say = (masterCv: string) => postingVerdict({ title: "Software Engineer", text, ats: "greenhouse", existingApps: [], eligibility: {}, masterCv });
  const held = say(cv);
  assert.deepEqual([held.verdict, held.reasons[0], held.ask], ["stretch", question, "qualification"]);
  assert.equal(waitsForUser(held, "ticked"), true);
  assert.equal(say(`${cv}\nACCA, 2020`).verdict, "strong");
  const job = { board: "greenhouse", slug: "oak", external_id: "1", title: "Software Engineer", company: "Oak", url: "https://jobs.example/1", location: "London", posted_at: new Date().toISOString(), description: text };
  const rate = (master: string) => feedVerdict(master, [], {}, [], Date.now())(job as never);
  assert.deepEqual([rate(cv).verdict, rate(cv).reason], ["Skip", question]);
  assert.equal(rate(`${cv}\nACCA, 2020`).verdict, "Apply");
  const receipt = jobVerdict({ jobDescription: text, gateRead: "long_shot", gateVerdicts: compareGates(detectGates(text), EMPTY_ELIGIBILITY),
    gateExtras: { companyHits: { jd: text, hits: [] } } } as never);
  assert.deepEqual([receipt?.stamp, receipt?.reason, autoContinue(receipt)], ["Stretch", question, false]);
});

const kinds = (text: string) => detectGates(text).map((g) => `${g.category}:${g.strictness}`).join(" ");
test("a short line that states a need is a need, with no bullet and no full stop", () => {
  const lines: [string, string][] = [
    ["Minimum 3 years experience", "years:must"], ["3+ years experience in sales required", "years:must"], ["At least 2 years of experience with Python", "years:must"],
    ["Must have the right to work in the UK", "sponsorship:must"], ["Right to work in the UK required", "sponsorship:must"], ["No visa sponsorship", "sponsorship:must"], ["Visa sponsorship is not available", "sponsorship:must"],
    ["Active SC clearance required", "clearance:must"], ["Degree in Computer Science required", "degree:must"], ["Requirements\nBachelor's degree in Finance", "degree:must"],
    ["Hybrid with 3 days in the office", "location:must"], ["Must have a full UK driving licence", "licence:must"], ["12 month fixed term contract", "employment_type:preferred"],
    ["ACCA qualified", "licence:must"],
  ];
  same(lines.map(([text, want]) => [text, kinds(text), want]));
});
test("a real heading is still a heading, and still switches the section", () => {
  same(["Minimum requirements", "What you will need", "What You Need To Be Successful", "What we must have", "3+ reasons to join us", "Degree apprenticeships", "Right to work", "Security clearance", "Visa sponsorship", "Hybrid working",
    "Our 10 years of experience", "Must haves", "Skills required", "Experience required", "Required qualifications", "Degree requirements", "Your first 12 months", "Location", "Over 20 years experience in the industry", "Degree in Data Science apprenticeship", "No degree required", "No degree needed"].map((h) => [h, kinds(h), ""]));
  const under = (heading: string) => detectGates(`${heading}\n- A degree in Physics`).map((g) => g.strictness).join();
  assert.equal(under("Minimum requirements"), "must");
  assert.equal(under("What you will need"), "must");
  assert.equal(under("Nice to have"), "preferred");
  assert.equal(under("Requirements\nMinimum 3 years experience").includes("must,must"), true);
});

test("long runs of one character stay quick", () => {
  for (const fill of [" ", "-", "(", ",", "ACCA, ", "qualified ", "or ", "level ", "you are ", "1 ", "degree ", "must be ", "minimum "])
    for (const start of ["You must hold ACCA", "Qualified solicitor", "Minimum 3 years", "CIPD Level"]) {
      const text = start + fill.repeat(Math.ceil(19_000 / fill.length)) + " ACCA or experience";
      for (const [name, run] of [["need", () => requiredQualifications({ text })], ["cv", () => heldQualifications(text)], ["gates", () => detectGates(text)]] as const) {
        const ms = bestOfThree(() => {
          run();
        });
        assert.ok(ms < 100, `${name}: ${start} + ${JSON.stringify(fill)} ${ms}`);
      }
    }
});

test("no sponsorship is never read as sponsorship, and no degree is never read as one", () => {
  for (const text of ["Sponsorship not available", "Visa sponsorship is not available.", "Sponsorship is not currently available for this role.", "Visa sponsorship is unavailable.", "Sponsorship cannot be offered.", "Visa sponsorship is not currently offered."]) {
    const [x] = compareGates(detectGates(text), normalizeEligibility({ rightToWork: { status: "needs_sponsorship" } }));
    assert.equal(x.verdict, "hard", text);
  }
  for (const text of ["Visa sponsorship is available.", "Sponsorship available"]) assert.equal(compareGates(detectGates(text), EMPTY_ELIGIBILITY)[0].verdict, "pass", text);
  for (const text of ["No degree required.", "Requirements:\n- You do not need a degree"]) assert.equal(kinds(text), "", text);
  assert.equal(kinds("Requirements:\n- From graduate level up to 3 years of commercial experience"), "years:must");
  const sc = compareGates(detectGates("You must hold active clearance (e.g. SC or DV)."), normalizeEligibility({ clearance: { held: "sc" } }));
  assert.equal(sc[0].verdict, "pass");
  // Able to get it is not the same as having it.
  const able = compareGates(detectGates("Able to obtain and keep security clearance (eg: UK: SC or DV)."), normalizeEligibility({ clearance: { held: "none" } }));
  assert.equal(able[0].verdict, "unknown");
  assert.equal(kinds("Applicants without a degree will not be considered."), "degree:must");
});

test("timings use the quickest of three runs and never hide a functional failure", async () => {
  for (const measure of [bestOfThree, bestOfThreeAsync]) {
    const times = [0, 200, 201, 210, 211, 400];
    let calls = 0;
    assert.equal(await measure(() => { calls++; }, () => times.shift()!), 9);
    assert.equal(calls, 3);
    await assert.rejects(async () => measure(() => {throw new Error("failed");}), /failed/);
  }
});
