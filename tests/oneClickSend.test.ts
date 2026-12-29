import test from "node:test";
import assert from "node:assert/strict";
import { applyRules, clickCounts, onePerEmployer, livePress, oneClickStops, runSummary, tookText } from "../src/lib/agent/oneClickSend.ts";
import { ownEyes, privacyOnly } from "../src/lib/agent/ownEyes.ts";
import { controls, updateControls } from "../src/lib/agent/controls.ts";
import type { AnswerFacts } from "../src/lib/answerBank.ts";

const review = (filled: [string, string][], consents: string[] = [], more = {}) => ({
  asks: [], blank: [], blocks: [], sources: true, filled: filled.map(([label, value]) => ({ label, value })), consents: consents.map(label => ({ label, value: "Yes" })), ...more });
const plain: [string, string][] = [["First Name", "Alex"], ["Email", "alex@example.test"], ["CV", "Alex_Green_Oakline_CV.pdf"],
  ["Do you have the right to work in the UK?", "Yes"], ["Will you now or in the future require sponsorship?", "Yes"], ["How did you hear about us?", "LinkedIn"],
  ["Salary expectations", "£35,000"], ["LinkedIn profile", "https://example.test/in/alex"], ["Which languages do you use?", "Python"], ["Cover letter", "Dear team"]];
const on = { notices: true };

test("a plain form with saved answers may be sent on the click", () => {
  assert.deepEqual(oneClickStops(review(plain), on), []);
  assert.deepEqual(oneClickStops(review(plain, ["I have read the Candidate Privacy Notice"]), on), []);
});

test("one question that needs the user's own eyes stops the whole form", () => {
  for (const label of ["Do you have any unspent criminal convictions?", "Have you ever been dismissed or subject to disciplinary action?", "Do you have any CCJs or an IVA?",
    "Have you ever been arrested or charged with an offence?", "Do you have a police record?", "Are you on the barred list?", "Are you under any investigation?",
    "Are you subject to any sanctions?", "Are you willing to undergo a background check?", "Do you hold SC clearance?", "Are you SC cleared?", "Are you security cleared?", "Do you have BPSS?",
    "Are you a politically exposed person?", "Have you lived in the UK for the last 5 years?", "Do you have 5 years’ continuous UK residency?",
    "Are you related to anyone who works at Oakline?", "Do you know anyone working here?", "Are you bound by any post-termination restrictions?", "Do you hold any directorships?", "Do you have a conflict of interest?",
    "Do you have a disability or health condition?", "Do you need any reasonable adjustments?", "Do you have a long-term condition?", "How many days of sickness absence have you had?",
    "Passport number", "National Insurance number", "NINO", "Date of birth", "Birth date", "Share code", "Biometric residence permit number", "Nationality", "Country of birth", "Unique Taxpayer Reference (UTR)",
    "Choose a password", "Create a username", "Type the 9th word of this advert", "What is 4 + 3?", "What is 4 plus 3?", "Enter the code word from the job advert", "Leave this field blank",
    "Did you use AI tools to write this application?", "Did you use generative AI?", "Are you a bot?", "Was this application AI-generated?", "Did you use Claude or Copilot?", "Any pending charges against you?", "NI No.", "National ID", "Residence permit number",
    "Do you need any accommodations for the interview?", "Was any part of this application written by ChatGPT?",
    "I certify that my answers are true", "Signature", "I confirm that the above is true and accurate", "Type your full name to sign"])
    assert.equal(oneClickStops(review([...plain, [label, "No"]]), on).length, 1, label);
});

test("ordinary questions are not mistaken for a stop", () => {
  for (const label of ["Tell us about a project you led", "Notice period", "Years of experience with Python", "GitHub", "GitHub username", "Which office would you prefer?",
    "Do you have AWS certification?", "Current employer", "Healthcare domain experience", "Portfolio", "Have you worked in the health sector?", "Experience with large language models",
    "Which AI tools have you used in production?", "Have you built bank APIs?", "Have you built accommodation booking systems?", "Have you built service charge billing?", "Have you worked on fraud detection?", "Current location", "Do you have experience with SQL?", "BSc or MSc subject",
    "Full name", "Preferred name", "LinkedIn URL", "Expected salary", "When can you start?", "Are you able to work from our London office two days a week?", "What is your current job title?",
    "Do you have a degree in Computer Science?", "How many years of commercial experience do you have?", "How did you find this role?", "Website"])
    assert.deepEqual(oneClickStops(review([...plain, [label, "Yes"]]), on), [], label);
});

test("an answer we did not write is never sent unseen, and neither is a form from an older extension", () => {
  const guessed = review(plain);
  (guessed.filled[0] as { found?: boolean }).found = true;
  assert.match(oneClickStops(guessed, on)[0], /did not write: “First Name: Alex”/);
  assert.match(oneClickStops({ ...review(plain), sources: undefined }, on)[0], /Update the Jobhuntz extension/);
});

test("no permission to work, an open question, a block or no review never goes out", () => {
  assert.match(oneClickStops(review([["Are you legally entitled to work in the UK?", "No"]]), on)[0], /is No/);
  assert.equal(oneClickStops(review(plain, [], { asks: [{ label: "Why us?" }] }), on).length, 1);
  assert.deepEqual(oneClickStops(review(plain, [], { blocks: ["Complete the security check in the form’s tab."] }), on), ["Complete the security check in the form’s tab."]);
  assert.equal(oneClickStops(null, on).length, 1);
});

test("only a known privacy notice may be accepted for the user, and only when they said so", () => {
  assert.equal(oneClickStops(review(plain, ["I have read the Candidate Privacy Notice"]), { notices: false }).length, 1);
  for (const label of ["I acknowledge that you will process my personal data as set out in the privacy policy", "Privacy Policy", "Oakline Candidate Privacy Notice", "GDPR consent",
    "By submitting this application I agree to Oakline processing my personal data"])
    assert.ok(privacyOnly(label), label);
  assert.ok(privacyOnly("Data Consent", "Yes, I consent to Fernhill storing my data"));
  assert.equal(privacyOnly("Privacy Policy", "I agree to the Terms and confirm my answers are true"), false, "the option counts too");
  for (const label of ["I confirm the information is true and complete", "I agree to the Terms and Conditions and Privacy Policy", "Mutual arbitration agreement",
    "I agree that my data may be shared with third parties", "I consent to you keeping my data for future opportunities", "I consent to my interview being recorded and my personal data stored",
    "I agree to automated decisions about my personal data", "I agree to my personal data being sent to the United States", "I consent to you holding my personal data for 24 months",
    "I consent to you processing my personal data including special category data", "I have read the Privacy Policy and Candidate Agreement", "I agree to receive updates and to the Privacy Policy"])
    assert.equal(oneClickStops(review(plain, [label]), on).length, 1, label);
});

test("a press is used up when the job is cancelled, retried or gets another CV", () => {
  const at = (minutes: number) => new Date(Date.parse("2026-12-27T17:00:00Z") + minutes * 60000).toISOString();
  assert.equal(livePress([{ step: "one_click", ts: at(0) }]), at(0));
  assert.equal(livePress([{ step: "one_click_off", ts: at(5) }, { step: "one_click", ts: at(0) }]), null);
  assert.equal(livePress([{ step: "one_click_off", ts: at(5) }, { step: "one_click", ts: at(9) }]), at(9));
  assert.equal(livePress([]), null);
  assert.equal(ownEyes("Which team interests you?"), null);
});

test("the switch is off until the user has read what we will say", () => {
  assert.equal(controls().oneClick, false);
  assert.equal(controls({ agentOneClick: "yes" }).oneClick, false);
  assert.equal(updateControls({}, { oneClick: true }), null, "not without reading the answers");
  assert.deepEqual(updateControls({}, { oneClick: true, read: true, notices: false }), { agentOneClick: true, agentOneClickNotices: false });
  assert.deepEqual(updateControls({ agentOneClick: true }, { oneClick: false }), { agentOneClick: false });
  assert.deepEqual(controls({ agentOneClick: true, agentOneClickNotices: true }), { paused: false, cap: 10, oneClick: true, notices: true });
  assert.equal(updateControls({}, { notices: true }), null);
});

test("a click runs out", () => {
  const now = Date.parse("2026-12-27T18:00:00Z");
  assert.ok(clickCounts("2026-12-27T17:20:00Z", now));
  for (const at of [null, "", "2026-12-27T16:59:00Z", "2026-12-28T18:00:00Z"]) assert.equal(clickCounts(at, now), false, String(at));
});

const facts: AnswerFacts = { rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2028-01" },
  availability: { status: "now", from: null }, canWorkFullTime: "yes", salaryExpectation: "£35,000" };
test("the rules page shows the answers as an employer gets them, and names what is missing", () => {
  const { lines, missing } = applyRules({ name: "Alex Green", email: "alex@example.test", phone: "+447700900123" }, facts);
  assert.deepEqual(missing, []);
  const said = Object.fromEntries(lines.map(line => [line.label, line.value]));
  assert.equal(said["Right to work in the UK"], "Yes");
  assert.equal(said["Sponsorship, now or in the future"], "Yes");
  assert.equal(said["Where you live"], null);
  assert.deepEqual(applyRules(null, { rightToWork: { status: "unknown" }, availability: { status: "unknown", from: null }, canWorkFullTime: "unknown" }).missing,
    ["Name", "Email", "Phone", "Right to work in the UK", "Sponsorship, now or in the future"]);
});

test("one line says what happened to every job", () => {
  assert.equal(runSummary([{ status: "submitted" }, { status: "submitted" }, { status: "needs_human", extension: { status: "needs_you" } }]),
    "2 applications sent and saved in your tracker. 1 needs you.");
  assert.equal(runSummary([{ status: "needs_human", extension: { status: "check_needed" } }]), "1 was submitted without a confirmation, so check your email.");
  assert.equal(runSummary([]), "");
  assert.equal(tookText("2026-12-27T17:00:00Z", "2026-12-27T17:01:40Z"), "1 min 40 s");
  assert.equal(tookText("2026-12-27T17:00:00Z", "2026-12-27T17:00:09Z"), "9 s");
  assert.equal(tookText(null, "2026-12-27T17:00:09Z"), null);
});

test("two jobs at one employer never go out in one run", () => {
  const rows = [{ company: "Oakline" }, { company: "Fernhill" }, { company: "oakline" }, { company: null }, { company: null }];
  const { run, later } = onePerEmployer(rows, (a, b) => a.toLowerCase() === b.toLowerCase());
  assert.deepEqual([run.length, later], [4, [{ company: "oakline" }]]);
});

test("a held CV: a tick for each line, and a line to fix cannot be ticked away", async () => {
  const { FIX_FIRST, withoutChecked } = await import("../src/lib/agent/perJobCv.ts");
  const held = (flaggedLines: string[]) => ({ outcome: "needs_check", message: "Needs your check", source: "smart", flaggedLines, sections: {}, files: {} }) as never;
  const line = "Reduced query time by 30% for the claims service";
  assert.equal(withoutChecked(held([line]), new Set([line])).outcome, "ready", "asked once, not on every job");
  assert.deepEqual(withoutChecked(held([line, "Kafka"]), new Set([line])).flaggedLines, ["Kafka"]);
  const stray = FIX_FIRST + "Under RideX, but it is about CampaignPulse: Built a planner";
  assert.equal(withoutChecked(held([stray]), new Set([stray])).outcome, "needs_check");

  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HeldCv } = await import("../src/app/agent/HeldCv.tsx");
  const draw = (lines: string[], old = false) => renderToStaticMarkup(createElement(HeldCv, { jobId: "a", lines, old, letter: true, busy: false, onAccept() {}, onRemake() {}, onOwn() {} }));
  assert.match(draw([line]), /Read the CV/);
  assert.match(draw([line]), /disabled=""[^>]*>Use this CV \(1 to tick\)/);
  assert.match(draw([stray]), /has to be put right first/);
  assert.doesNotMatch(draw([stray]), /Use this CV|Fix first: /);
  assert.match(draw([], true), /not complete/);
  assert.doesNotMatch(draw([], true), /Use this CV/);
  assert.match(draw([line]), /Use my own CV/);
  const none = renderToStaticMarkup(createElement(HeldCv, { jobId: "a", lines: [], old: false, none: true, letter: false, busy: false, onAccept() {}, onRemake() {}, onOwn() {} }));
  assert.match(none, /has no CV yet[\s\S]*Make a new CV/);
  assert.doesNotMatch(none, /Read the CV|Use this CV/);
});

test("a pasted link gets the verdict Tailor would give", async () => {
  const { postingVerdict } = await import("../src/lib/agent/postingVerdict.ts");
  const base = { title: "Software Engineer", ats: "greenhouse", existingApps: [], masterCv: "EXPERIENCE\nSoftware Engineer, Brane\n- Built APIs in Python", eligibility: { yearsExperience: 2, rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2029-01" } } };
  const say = (text: string) => postingVerdict({ ...base, text });
  assert.equal(say("Build APIs in Python in our London team. Permanent, full time.").verdict, "strong");
  // Nobody asked them about clearance yet, so it is a question that waits for them. With an answer it is a stop.
  const sc = "You must hold active SC clearance. Build APIs in Python in London.";
  const clearance = say(sc);
  assert.deepEqual([clearance.verdict, clearance.ask], ["stretch", "answer"]);
  assert.ok(clearance.reasons[0]);
  assert.equal(postingVerdict({ ...base, text: sc, eligibility: { ...base.eligibility, clearance: { held: "none" } } }).verdict, "skip");
  const years = say("You need at least 6 years of commercial experience. Build APIs in Python in London.");
  assert.notEqual(years.verdict, "strong");
  assert.ok(years.reasons[0]);
});

test("an employer that sends its Greenhouse link elsewhere still has its embedded form", async () => {
  const { embeddedForm, sameJob } = await import("../src/lib/agent/oneClick.ts");
  const link = "https://job-boards.greenhouse.io/oakline/jobs/4722195006";
  const form = embeddedForm(link)!;
  assert.equal(form, "https://job-boards.greenhouse.io/embed/job_app?for=oakline&token=4722195006");
  assert.ok(sameJob(form, link));
  assert.equal(embeddedForm(form), null);
  assert.equal(embeddedForm("https://jobs.lever.co/oakline/0881a6eb"), null);
});

test("the Jobs page says before the press that it sends", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { JobResults, selectionLabel } = await import("../src/app/jobs/JobResults.tsx");
  const card = { title: "Junior Engineer", company: "Oakline", url: "https://job-boards.greenhouse.io/oakline/jobs/1", location: "London", board: "greenhouse", stamp: "Apply", reason: "", sponsor: null, age: "Posted 2 days ago" };
  const draw = (oneClick: boolean) => renderToStaticMarkup(createElement(JobResults, { page: { rows: [card], total: 1 } as never, all: false, remaining: 5, oneClick }));
  assert.match(draw(true), /Select jobs</);
  assert.equal(selectionLabel(1,true),"Apply to 1 job");
  assert.match(draw(true), /we fill and send each form/);
  assert.match(draw(false), /Select jobs</);
  assert.equal(selectionLabel(1,false),"Prepare 1 application");
  assert.match(draw(false), /You check each one before it is sent/);
});

test("a form whose questions were answered in its own tab waits for Send, and the notices say what one click does", async () => {
  const { readFileSync } = await import("node:fs");
  const form = review([["First name", "Alex"], ["CV", "Alex_Green_Oakline_CV.pdf"]]);
  form.filled.push({ label: "The other questions", value: "You answered these in the form’s tab. They are not shown here.", found: true } as never);
  assert.deepEqual(oneClickStops(form, on), ["You answered questions in the form’s tab, so this one waits for your Send."]);
  for (const file of ["src/app/privacy/page.tsx", "extension/privacy.md", "extension/store-listing.md"])
    assert.match(readFileSync(file, "utf8"), /Apply in one\s+click/, file);
});

test("a course that ends after the start date is pointed out once, and never changed", () => {
  const facts = (status: "now" | "from", from: string | null = null, canWorkFullTime = "yes") => ({ rightToWork: { status: "time_limited" }, availability: { status, from }, canWorkFullTime }) as never;
  const check = (dates: string, given: never) => applyRules({ education: [{ degree: "MSc Computer Science", dates }, { degree: "BTech", dates: "2019 – 2023" }] }, given, new Date("2026-12-27")).check;
  assert.match(check("Sep 2025 – Jan 2027", facts("now"))[0], /^Your CV says your MSc Computer Science ends in January 2027\. You tell employers you can start before that/);
  assert.match(check("2025 – 2027", facts("now"))[0], /ends in 2027/);
  assert.deepEqual(check("Sep 2025 – Jan 2027", facts("from", "2027-02")), []);
  assert.deepEqual(check("2025 – 2026", facts("now")), []);
  assert.deepEqual(check("Sep 2025 – Jan 2027", facts("now", null, "no")), []);
  assert.deepEqual(check("ongoing", facts("now")), []);
});
