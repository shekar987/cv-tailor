// JH-86: the application form's own questions, read against the user's saved
// answers. The shapes follow Greenhouse's public answer as read live on
// 27 Dec 2026; the employers are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkForm, formLine, formQuestions, formGates, type FormItem } from "../src/lib/formCheck.ts";
import { normalizeEligibility, type Eligibility } from "../src/lib/knockouts.ts";
import FormCheck from "../src/app/app/FormCheck.tsx";
import Checking, { autoContinue, jobVerdict, uncheckedReceipt, unchecked } from "../src/app/app/Checking.tsx";
import type { TailorView } from "../src/app/app/useTailor";

type Status = Eligibility["rightToWork"]["status"];
const person = (status: Status, more: Record<string, unknown> = {}) =>
  normalizeEligibility({ rightToWork: { status, countries: ["UK"], permissionEnds: null }, ...more });
const ALL: Status[] = ["full", "time_limited", "needs_sponsorship", "unknown"];

const list = (label: string, options: string[], required = true, type = "multi_value_single_select") =>
  ({ label, required, fields: [{ name: "question_1", type, values: options.map((o, value) => ({ label: o, value })) }] });
const box = (label: string, required = true) => ({ label, required, fields: [{ name: "question_1", type: "input_text", values: [] }] });
const one = (question: unknown, who: Status | Eligibility): FormItem => {
  const items = checkForm([question], typeof who === "string" ? person(who) : who);
  assert.equal(items.length, 1, JSON.stringify(items));
  return items[0];
};
const states = (question: unknown) => ALL.map((s) => one(question, s).state);
const answers = (question: unknown) => ALL.map((s) => one(question, s).yourAnswer);

const NOW = "Do you require visa sponsorship to work in the UK?";
const EVER = "Will you now or in the future require sponsorship for a visa to remain in your current location?";
const RIGHT = "Do you currently have the right to work in the UK?";
const STATUS = "Please select your right to work status";

test("sponsorship now, Yes / No: only needing it to start is a risk, and never a stop", () => {
  assert.deepEqual(states(list(NOW, ["Yes", "No"])), ["fine", "fine", "risk", "you_answer"]);
  assert.deepEqual(answers(list(NOW, ["Yes", "No"])), ["No", "No", "Yes", null]);
  assert.match(one(list(NOW, ["Yes", "No"]), "needs_sponsorship").reason ?? "", /need sponsorship to start/);
  assert.match(one(list(NOW, ["Yes", "No"]), "time_limited").reason ?? "", /time-limited/, "the bank's own caution comes with a No");
});

test("sponsorship now or in the future: a time-limited visa is a risk", () => {
  const q = list("Will you now or in the future require sponsorship?", ["Yes", "No"]);
  assert.deepEqual(states(q), ["fine", "risk", "risk", "you_answer"]);
  assert.deepEqual(answers(q), ["No", "Yes", "Yes", null]);
  assert.match(one(q, "time_limited").reason ?? "", /need sponsorship later/);
});

test("a future question whose only visas are foreign ones is a risk with no answer picked", () => {
  const q = list(EVER, ["No", "Yes, Netherlands Highly Skilled Migrant Visa", "Yes, EU Blue Card"]);
  assert.deepEqual(states(q), ["fine", "risk", "risk", "you_answer"]);
  assert.deepEqual(answers(q), ["No", null, null, null]);
  assert.match(one(q, "time_limited").reason ?? "", /UK visa/);
});

test("a status list with a temporary right to work", () => {
  const options = [
    "I am a citizen or have permanent residency",
    "I have a visa which gives me permanent right to work",
    "I have a visa which gives me temporary right to work",
    "I require Oakfold to provide sponsorship to work in the UK",
  ];
  const q = list("Please confirm your current Right to Work status in the location where this job is advertised.", options);
  assert.deepEqual(states(q), ["fine", "risk", "risk", "you_answer"]);
  assert.deepEqual(answers(q), [null, options[2], options[3], null], "two permanent choices: the user picks");
});

test("No listed before Yes is read by its words, not its place", () => {
  const options = ["No, I am not legally authorized to work in this location", "Yes, I am legally authorized to work in this location"];
  const q = list(RIGHT, options);
  assert.deepEqual(states(q), ["fine", "fine", "risk", "you_answer"]);
  assert.deepEqual(answers(q), [options[1], options[1], options[0], null]);
});

test("a visa list that may lack the user's own visa is never a stop", () => {
  const q = list(STATUS, ["British or Irish Citizen", "EU Pre-Settled Status", "EU Settled Status", "Indefinite leave to remain (ILR)", "Skilled worker or Tier 2 (General) Visa", "Global Talent Visa"]);
  assert.deepEqual(states(q), ["fine", "risk", "risk", "you_answer"]);
  assert.deepEqual(answers(q), [null, null, null, null]);
  assert.match(one(q, "time_limited").reason ?? "", /ask the employer/);
});

test("a stop needs a required closed list where every choice is plainly untrue", () => {
  const permanent = ["British citizen", "Irish citizen", "EU Settled Status", "Indefinite leave to remain (ILR)"];
  assert.deepEqual(states(list(STATUS, permanent)), ["fine", "stop", "stop", "you_answer"]);
  assert.match(one(list(STATUS, permanent), "time_limited").reason ?? "", /No choice on the form is true for you/);
  assert.deepEqual(states(list(STATUS, permanent, false)), ["fine", "risk", "risk", "you_answer"], "an optional question can be left");
  assert.deepEqual(states(list("Do you require visa sponsorship to work in the UK?", ["No"])), ["fine", "fine", "stop", "you_answer"]);
  // One choice we cannot read, or one that leaves a way out, is enough to hold back.
  for (const way of ["Other", "None of the above", "Visa holder", "EU citizen", "Spouse or partner of a British citizen", "British National (Overseas) visa", "Prefer to discuss"]) {
    assert.deepEqual(states(list(STATUS, [...permanent, way])).slice(1, 3), ["risk", "risk"], way);
  }
});

test("an option saying they do not sponsor stops only someone who needs it to start", () => {
  const q = (text: string) => list(RIGHT, ["Yes", text]);
  for (const text of ["No (please note we do not offer visa sponsorship)", "No, and I understand sponsorship is not available", "No - we are unable to sponsor visas for this role", "No. We can't provide sponsorship"]) {
    assert.deepEqual(states(q(text)), ["fine", "risk", "stop", "you_answer"], text);
    for (const s of ["time_limited", "needs_sponsorship"] as const) assert.match(one(q(text), s).reason ?? "", /do not sponsor/);
    assert.equal(one(q(text), "time_limited").yourAnswer, "Yes", "they can start; the reason says what comes later");
  }
  // The applicant's own words, and an employer who only might not, are not that.
  for (const text of ["No, my current employer does not sponsor me", "No, I cannot provide sponsorship papers", "No, I do not require sponsorship", "No sponsorship required", "No, sponsorship may not be available for all roles"]) {
    const read = one(q(text), "needs_sponsorship");
    assert.doesNotMatch(read.reason ?? "", /do not sponsor/, text);
    assert.equal(read.yourAnswer, null, "never a choice that says they need no sponsorship: " + text);
    // "Yes" and "No sponsorship required" are both untrue for them; the others are not that plain.
    assert.equal(read.state, text === "No sponsorship required" ? "stop" : "risk", text);
  }
  // Said in the question, not in a choice: a risk, with the reason.
  const said = one(list("We are unable to offer sponsorship. Do you have the right to work in the UK?", ["Yes", "No"]), "needs_sponsorship");
  assert.equal(said.state, "risk");
  assert.match(said.reason ?? "", /do not sponsor/);
});

test("a text box is never a stop, required or not", () => {
  for (const label of [NOW, EVER, RIGHT, STATUS, "We do not offer sponsorship. What is your visa status?"]) {
    for (const required of [true, false]) assert.ok(!states(box(label, required)).includes("stop"), label);
  }
  assert.match(one(box(EVER, false), "time_limited").yourAnswer ?? "", /would require sponsorship/);
  const countries = one(box("In what countries do you have the unrestricted right to work?"), "full");
  assert.deepEqual([countries.state, countries.yourAnswer], ["you_answer", null]);
});

test("a question turned round, or asking for a permanent right, is not given the wrong answer", () => {
  const without = list("Are you able to work in the UK without sponsorship now or in the future?", ["Yes", "No"]);
  assert.deepEqual(answers(without), ["Yes", "No", "No", null]);
  assert.deepEqual(states(without), ["fine", "risk", "risk", "you_answer"]);
  assert.deepEqual(answers(list("Do you have the permanent right to work in the UK?", ["Yes", "No"])), ["Yes", "No", "No", null]);
  assert.deepEqual(answers(list("Do you have the right to work in the UK without visa sponsorship?", ["Yes", "No"])), ["Yes", "Yes", "No", null]);
});

test("another country, nationality and look-alike questions are left to the user", () => {
  for (const label of [
    "Do you have the right to work in the US?",
    "Will you require sponsorship to work in Germany?",
    "Is your most recent country of citizenship one of the following countries: Freedonia, Sylvania?",
    "Do you require relocation to work in the UK?",
    "Do you have experience with sponsorship deals?",
    "Are you currently in full-time education?",
    "LinkedIn Profile",
  ]) {
    assert.deepEqual(states(list(label, ["Yes", "No"])), Array(4).fill("you_answer"), label);
    assert.deepEqual(answers(list(label, ["Yes", "No"])), Array(4).fill(null), label);
  }
  const irish = normalizeEligibility({ rightToWork: { status: "full", countries: ["Ireland"] } });
  assert.equal(one(list(RIGHT, ["Yes", "No"]), irish).state, "you_answer", "a right to work saved for another country");
  const here = [list("Do you have the right to work in the country where this job is based?", ["Yes", "No"])];
  const at = (place: string) => checkForm(here, person("full"), place)[0].state;
  assert.deepEqual(["Berlin, Germany", "London, United Kingdom", "London or Dublin, Ireland", "Leeds", ""].map(at), ["you_answer", "fine", "fine", "fine", "fine"]);
});

test("consent, criminal-record and diversity questions are never read or listed", () => {
  const raw = [
    list("GDPR Notice", ["Acknowledge"]),
    list("Privacy Notice Acknowledgement", ["Acknowledge"]),
    list("How we use AI in hiring", ["I acknowledge"]),
    list("Do you have any unspent criminal convictions?", ["Yes", "No"]),
    list("What is your gender identity?", ["Woman", "Man"]),
    list("What is your ethnic background?", ["Prefer not to say"]),
    list("Do you consider yourself to have a disability?", ["Yes", "No"]),
    list("What is your age range?", ["18-24", "25-34"]),
    list("What was your parents' main occupation when you were 14?", ["Professional", "Other"]),
  ];
  assert.deepEqual(formQuestions(raw), []);
  for (const s of ALL) assert.deepEqual(checkForm(raw, person(s)), []);
});

test("office days are compared only with a saved office answer, and only when both name one number", () => {
  const q = list("Can you attend our Cannon Street office 3x a week?", ["Yes", "No"]);
  assert.deepEqual(states(q), Array(4).fill("you_answer"));
  const office = (officeDays: string) => one(q, person("full", { officeDays }));
  assert.equal(office("Up to 3 days a week in London").state, "fine");
  assert.equal(office("Up to 3 days a week in London").yourAnswer, "Up to 3 days a week in London");
  assert.equal(office("2 days a week").state, "risk");
  assert.match(office("2 days a week").reason ?? "", /3 office days a week/);
  for (const vague of ["Happy to commute", "2 days in the office, 3 from home", "2 days a month"]) assert.equal(office(vague).state, "you_answer", vague);
  assert.equal(one(list("Rate your Microsoft Office experience", ["1", "2"]), person("full")).topic, null);
});

test("empty and malformed payloads never throw and never stop", () => {
  for (const raw of [undefined, null, [], {}, "questions", 7, [null, 3, "x", {}, { label: 5, fields: [] }, { label: "No fields" }, { label: NOW, fields: "x" }]]) {
    assert.deepEqual(checkForm(raw, person("needs_sponsorship")), []);
  }
  // A list we could not read whole is treated as open.
  const broken = { label: STATUS, required: true, fields: [{ type: "multi_value_single_select", values: [{ label: "British citizen" }, { value: 2 }] }] };
  assert.equal(one(broken, "needs_sponsorship").state, "risk");
  const long = list(STATUS, Array.from({ length: 400 }, () => "British citizen"));
  assert.equal(one(long, "needs_sponsorship").state, "risk");
  assert.deepEqual(checkForm([list(NOW, ["Yes", "No"])], null).map((i) => i.state), ["you_answer"]);
  // What the server sends is read the same way again in the browser.
  const raw = [list(NOW, ["Yes", "No"]), box("First Name"), list("GDPR Notice", ["Acknowledge"])];
  assert.deepEqual(formQuestions(formQuestions(raw)), formQuestions(raw));
  assert.deepEqual(checkForm(formQuestions(raw), person("full")), checkForm(raw, person("full")));
});

test("the one line is only as sure as the answers", () => {
  const form = [box("First Name"), list(NOW, ["Yes", "No"])];
  assert.equal(formLine(checkForm(form, person("full"))), "The form asks nothing that rules you out.");
  assert.match(formLine(checkForm(form, person("unknown"))), /your right to work\. We can't answer that for you/);
  assert.match(formLine(checkForm([list("Can you attend our Leeds office 3 days a week?", ["Yes", "No"])], person("full"))), /office days/);
});

const words = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;|[“”]/g, '"').replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const render = (items: FormItem[] | null) => renderToStaticMarkup(createElement(FormCheck, { items }));

test("the check screen lists stops, then risks, with the rest behind one link", () => {
  const permanent = "Which status do you hold: right to work?";
  const form = [list(EVER, ["Yes", "No"]), list(permanent, ["British citizen"]), box("First Name")];
  const html = render(checkForm(form, person("time_limited")));
  assert.match(html, /What the form will ask/);
  assert.ok(html.indexOf(permanent) < html.indexOf("Will you now or in the future"), "the stop comes first");
  assert.equal(html.match(/<details/g)?.length, 1);
  assert.match(html, /All form questions/);
  assert.ok(html.indexOf("First Name") > html.indexOf("All form questions"));
  assert.doesNotMatch(html, /%|<button/);
  const quiet = render(checkForm([box("First Name"), list(NOW, ["Yes", "No"])], person("full")));
  assert.equal(words(quiet.slice(0, quiet.indexOf("<details"))), "The form asks nothing that rules you out.");
  assert.equal(render(null), "");
  assert.equal(render([]), "");
});

const view = {
  jobDescription: "Python role", gateVerdicts: [], gateRead: "apply", shownTriage: null,
  gateExtras: { companyHits: { jd: "Python role", hits: [] }, evidence: { items: [] } },
} as unknown as TailorView;
const screen = (v: TailorView) => {
  const receipt = jobVerdict(v);
  return { receipt, html: words(renderToStaticMarkup(createElement(Checking, { receipt, choose() {}, proceed() {} }))) };
};

test("a stop turns the verdict to Skip with the reason and the exact question; the user can carry on", () => {
  const formCheck = checkForm([list(STATUS, ["British citizen", "Irish citizen"])], person("needs_sponsorship"));
  const { receipt, html } = screen({ ...view, formCheck } as TailorView);
  assert.equal(receipt?.stamp, "Skip");
  assert.equal(autoContinue(receipt), false);
  assert.ok(html.includes("No choice on the form is true for you"));
  assert.ok(html.includes(`"${STATUS}"`));
  assert.match(html, /Make it anyway/);
  // The paid check failing must not hide what the form already told us.
  const offline = uncheckedReceipt({ ...view, formCheck } as TailorView);
  assert.equal(autoContinue(offline), false);
  assert.match(offline.reason, /No choice on the form/);
  assert.equal(uncheckedReceipt(view), unchecked);
});

test("a risk adds one line and leaves the verdict alone; nothing found adds nothing", () => {
  const risk = checkForm([list(EVER, ["Yes", "No"])], person("time_limited"));
  const shown = screen({ ...view, formCheck: risk } as TailorView);
  assert.equal(shown.receipt?.stamp, "Apply");
  assert.equal(autoContinue(shown.receipt), true);
  assert.match(shown.html, /The form asks about your right to work\. You will need sponsorship later/);
  assert.ok(shown.html.split(" ").length <= 40, shown.html);
  const fine = checkForm([list(NOW, ["Yes", "No"])], person("full"));
  assert.equal(formGates(fine).length, 0);
  assert.equal(screen({ ...view, formCheck: fine } as TailorView).html, screen(view).html);
});

test("sponsorship to continue or extend is about later, not today", () => {
  const q = list("Will you require our sponsorship to continue or extend your work authorization status?", ["Yes", "No"]);
  assert.deepEqual(states(q), ALL.map((s) => (s === "full" ? "fine" : s === "unknown" ? "you_answer" : "risk")));
  assert.deepEqual(answers(q), ALL.map((s) => (s === "full" ? "No" : s === "unknown" ? null : "Yes")));
});

test("a form that will not sponsor is a risk even when the question names citizenship", () => {
  const q = list("Do you currently have the right to work in the UK? (ie: British Citizenship, Settled Status, Graduate Visa, etc). Please note that we do not provide sponsorship for this role.", ["Yes", "No"]);
  assert.deepEqual(states(q), ALL.map((s) => (s === "full" || s === "unknown" ? "you_answer" : "risk")));
});
