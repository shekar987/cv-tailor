// jh-105 (27 Dec 2026): a finished CV printed one project's bullets under another, and the
// CV that Auto-apply attached had no email, projects or education.
import test from "node:test";
import assert from "node:assert/strict";
import { misplacedBullets, placeBullets, placeOriginals } from "../src/lib/placedBullets.ts";
import { compareDocumentFacts } from "../src/lib/documentFacts.ts";
import { extractPdfText } from "../src/lib/pdfTextCheck.ts";

const master = `Ava Stone
SUMMARY
Backend engineer with 2 years' experience in Python.

SKILLS
Python, SQL, React, AWS

EXPERIENCE
Backend Engineer | Oak | Jul 2022 – Present
- Built 20 booking APIs with Python and FastAPI for 1,000 clinics.
- Cut query time by 30% with better indexes.

PROJECTS
Harbour | 2026
React, AWS Lambda, SQS, PostgreSQL
- Built an event-driven delivery pipeline on AWS with Lambda, SQS and a dead-letter queue.
- Wrote 192 unit tests and 16 browser tests that run in GitHub Actions.
Ferry | 2025
React, Firebase, Stripe
- Stopped double bookings with Firestore transactions when two drivers accept a trip.
- Added card payments with Stripe and a weekly payout report for drivers.

EDUCATION
BSc Computer Science | UEL | 2019 – 2022
First Class

CERTIFICATIONS
AWS Certified AI Practitioner`;
const names = ["Harbour | 2026", "Ferry | 2025"];
const harbour = ["Built an event-driven delivery pipeline on AWS with Lambda, SQS and a dead-letter queue.", "Wrote 192 unit tests and 16 browser tests that run in GitHub Actions."];
const ferry = ["Stopped double bookings with Firestore transactions when two drivers accept a trip.", "Added card payments with Stripe and a weekly payout report for drivers."];

test("a bullet under another project or job is found, a reworded one in its place is not", () => {
  const found = misplacedBullets(master, names, { "0": [], "1": harbour });
  assert.deepEqual(found.map((m) => [m.printedUnder, m.belongsTo]), [["Ferry", "Harbour"], ["Ferry", "Harbour"]]);
  assert.deepEqual(misplacedBullets(master, names, { "0": harbour, "1": ferry }), []);
  assert.deepEqual(misplacedBullets(master, names, { "0": ["Designed an AWS delivery pipeline using Lambda and SQS.", "Wrote 192 unit tests, run in GitHub Actions."], "1": ["Prevented double bookings through Firestore transactions."] }), []);
  assert.equal(misplacedBullets(master, names, { "0": ["Built 20 booking APIs with Python and FastAPI for 1,000 clinics."] })[0].belongsTo, "Backend Engineer, Oak");
  const job = "EXPERIENCE\nBackend Engineer | Oak | Jul 2022 – Present\n- " + ferry[0] + "\n- Cut query time by 30% with better indexes.";
  assert.deepEqual(misplacedBullets(master, names, {}, job).map((m) => m.belongsTo), ["Ferry"]);
});

test("no false alarm for two jobs with one title, or for a CV with its dates first; the real mistake is still found", () => {
  const care = ["Gave medicines to 22 patients on a stroke ward each morning", "Trained 6 new starters on the ward computer system"], shop = ["Counted the stock of 4 shops every Friday with a hand scanner", "Prepared weekly sales figures for the finance manager"];
  const cv = (one: string, two: string, first = care, second = shop) => `EXPERIENCE\n${one}\n- ${first.join("\n- ")}\n${two}\n- ${second.join("\n- ")}`;
  for (const [one, two] of [["Staff Nurse | Oak Trust | 2022 – 2024", "Staff Nurse | Elm House | 2019 – 2022"], ["2022 – 2024 Staff Nurse, Oak Trust", "2019 – 2022 Shop Assistant, Elm Stores"], ["2022 – 2024", "2019 – 2022"]]) {
    assert.deepEqual(misplacedBullets(cv(one, two), [], {}, cv(one, two)), [], one);
    const wrong = misplacedBullets(cv(one, two), [], {}, cv(one, two, shop, care));
    assert.equal(wrong.length, 4, one);
    assert.ok(wrong.every((m) => m.printedUnder && m.belongsTo && m.printedUnder !== m.belongsTo), one);
  }
});

test("a project gets its own lines back, and the saved details are put right too", () => {
  assert.deepEqual(placeBullets(master, names, { "0": harbour, "1": harbour }), { "0": harbour, "1": ferry });
  const right = { "0": harbour, "1": ferry };
  assert.equal(placeBullets(master, names, right), right, "nothing to move, nothing copied");
  const read = placeOriginals(master, names.map((name) => ({ name, originalBullets: harbour })));
  assert.deepEqual(read.map((p) => p.originalBullets), [harbour, ferry]);
});

test("the download is held for a bullet under the wrong project, and names the right one", () => {
  const report = compareDocumentFacts(master, null, { printed: { names, bullets: { "0": harbour, "1": harbour }, source: master } });
  assert.equal(report.held, true);
  assert.match(report.issues[0].line, /under Ferry/);
  assert.match(report.issues[0].source, /^Harbour: Built an event-driven/);
});

test("the CV for a queued job is a whole CV: contact line, projects under their names, education, certificates", async () => {
  const { preparePerJobCv } = await import("../src/lib/agent/perJobCv.ts");
  const { jobDocument } = await import("../src/lib/agent/jobDocument.ts");
  const { normalizePreferences } = await import("../src/lib/preferences.ts");
  const { normalizeEligibility } = await import("../src/lib/knockouts.ts");
  const { normalizeProfile } = await import("../src/lib/profile.ts");
  const jdText = "Backend Engineer\nWhat you will do\n- Build APIs with Python and SQL.\n- Run event-driven services on AWS with Lambda and SQS.\nRequirements\n- Python, SQL, AWS";
  const profile = normalizeProfile({ name: "Ava Stone", tagline: "Backend Engineer", location: "London, UK", phone: "+44 7700 900123", email: "ava@example.com",
    linkedin: "linkedin.com/in/ava-stone", github: "github.com/avastone", website: "", rightToWork: [], certifications: ["AWS Certified AI Practitioner"],
    education: [{ degree: "BSc Computer Science", dates: "2019 – 2022", institution: "UEL", note: "First Class" }],
    // The second project was read with the first one's lines.
    projects: names.map((name, i) => ({ name, tech: i ? "React, Firebase" : "React, AWS Lambda", links: [], originalBullets: harbour })) });
  const make = (saved: typeof profile | null) => preparePerJobCv({ masterCv: master, jdText, company: "Elm", role: "Backend Engineer", candidateName: "Ava Stone",
    projects: profile.projects.map((p) => ({ name: p.name, tech: p.tech.split(", "), originalBullets: p.originalBullets })),
    document: jobDocument({ profile: saved, preferences: normalizePreferences({}), eligibility: normalizeEligibility({}), masterCv: master, role: "Backend Engineer", jdText }),
    budget: { dailyUsed: 0, dailyLimit: 9, aiCredit: false, hasOwnKey: false, unlimited: false } });
  const result = await make(profile);
  assert.deepEqual([result.outcome, result.flaggedLines], ["ready", []]);
  const text = (await extractPdfText(result.files!.cvPdf)).replace(/\s+/g, " ");
  for (const part of ["ava@example.com", "+44 7700 900123", "Harbour", "Ferry", "Stopped double bookings", "BSc Computer Science", "AWS Certified AI Practitioner"]) assert.ok(text.includes(part), part);
  assert.equal(text.split("dead-letter queue").length, 2, "said once, under Harbour");
  const none = await make(null);
  assert.equal(none.outcome, "needs_check");
  assert.match(none.flaggedLines[0], /details are not saved yet/);
  const noEmail = await make({ ...profile, email: "" });
  assert.equal(noEmail.outcome, "needs_check");
  assert.match(noEmail.flaggedLines[0], /no email address/);
});

test("the queue passes the whole document, never the name alone", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync("src/lib/agent/queueTailor.ts", "utf8"), /document: jobDocument\(\{/);
});

test("true lines are not held: the job's own name, a line that is word for word in the main CV, 1000 for 1,000", async () => {
  const { reviewJobCv } = await import("../src/lib/agent/perJobCv.ts");
  const claims = { skills: [{ name: "FastAPI", level: "project", confirmed: true }] };
  const all = (experience: string, coverLetter = "I am applying for the Backend Engineer role at Elm.") => reviewJobCv({
    sections: { summary: "", skills: "", experience, projects: {}, coverLetter }, masterCv: master, jdText: "Backend Engineer at Elm. Python.", role: "Backend Engineer", company: "Elm", claims: claims as never });
  const review = (experience: string) => all(experience).flaggedLines;
  const head = "EXPERIENCE\nBackend Engineer | Oak | Jul 2022 – Present\n- ";
  assert.deepEqual(review(head + "Built 20 booking APIs with Python and FastAPI for 1,000 clinics."), []);
  assert.deepEqual(review(head + "Cut query time by 30% for 1000 clinics."), []);
  const wrong = all(head + "Cut query time by 45% with better indexes.");
  assert.doesNotMatch(wrong.sections.experience, /45/, "an invented figure is replaced by the user's own line");
  assert.match(wrong.sections.experience, /Cut query time by 30%/);
  assert.ok(review(head + "Led the FastAPI platform team.").some((line) => /FastAPI/.test(line)), "a new claim is still held");
});

test("a bullet under the wrong project is never crowded out by lines to tick", async () => {
  const { reviewJobCv, mustFix } = await import("../src/lib/agent/perJobCv.ts");
  const strays = Array.from({ length: 60 }, (_, i) => `Shipped ${i + 101} features for Zentrova${i} Systems.`);
  const wrong = "Stopped double bookings with Firestore transactions when two drivers accept a trip.";
  const lines = (extra: string[]) => reviewJobCv({ masterCv: master, jdText: "Python", role: "Backend Engineer", company: "Elm", claims: null,
    sections: { summary: "", skills: "", experience: "", projects: { "0": [...extra, wrong] }, coverLetter: "" },
    document: { profile: { name: "Ava Stone", email: "ava@example.test", education: [], certifications: [], projects: names.map((name) => ({ name, tech: "", originalBullets: [] })) } } as never }).flaggedLines;
  for (const extra of [[], strays]) {
    const found = lines(extra);
    assert.ok(found.some((line) => mustFix(line) && /Under Harbour, but it is about Ferry/.test(line)), JSON.stringify(found.slice(0, 3)));
    assert.ok(mustFix(found[0]), "lines to fix come first");
  }
  assert.ok(lines(strays).some((line) => /Too many lines/.test(line)), "a list that was cut short can never be ticked through");
});
