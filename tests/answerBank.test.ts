// The answer bank for application forms (lib/answerBank, 31 Oct 2026): the
// stored answers come from the user's Eligibility answers, and matchQuestion()
// reads a form's question. Consent and conviction questions are never answered.
import { rightToWorkStatement } from "../src/lib/rightToWorkText.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { buildAnswerBank, matchQuestion, answerNote, answerFor, answersByQuestion, normaliseQuestion, QUESTION_BANK, type AnswerFacts } from "../src/lib/answerBank.ts";

const CAN_WORK_NOW: AnswerFacts = {
  rightToWork: { status: "time_limited", permissionEnds: "2027-12" },
  availability: { status: "now", from: null },
  canWorkFullTime: "yes",
};
const answer = (facts: AnswerFacts | null, key: string) => buildAnswerBank(facts).find((e) => e.key === key)?.answer ?? null;

// ── The stored answers ──────────────────────────────────────────────────────

test("the confirmed answers: sponsorship No, and the free-text sentence word for word", () => {
  assert.equal(answer(CAN_WORK_NOW, "sponsorship"), "No");
  assert.equal(answer(CAN_WORK_NOW, "visa_details"), "I currently hold a visa that allows me to work in the UK without sponsorship until December 2027, and would require sponsorship to continue beyond that.");
  assert.equal(answer(CAN_WORK_NOW, "right_to_work"), "Yes");
  assert.equal(answer(CAN_WORK_NOW, "start_date"), "I am available immediately for full-time employment.");
  assert.equal(answer(CAN_WORK_NOW, "full_time"), "Yes");
  assert.equal(answer({ ...CAN_WORK_NOW, rightToWork: { status: "full" } }, "sponsorship"), "No");
});

test("other Eligibility answers give their own true answers; unanswered gives none", () => {
  const needs: AnswerFacts = { rightToWork: { status: "needs_sponsorship" }, availability: { status: "from", from: "2027-01" }, canWorkFullTime: "yes" };
  assert.equal(answer(needs, "sponsorship"), "Yes");
  assert.equal(answer(needs, "right_to_work"), "No");
  assert.equal(answer(needs, "visa_details"), "I will require visa sponsorship to work in the UK.");
  for (const e of buildAnswerBank(null)) assert.equal(e.answer, null, `${e.key} unanswered`);
  const unknown: AnswerFacts = { rightToWork: { status: "unknown" }, availability: { status: "unknown", from: null }, canWorkFullTime: "unknown" };
  for (const e of buildAnswerBank(unknown)) assert.equal(e.answer, null, `${e.key} unanswered`);
});

test("no consent or conviction answer exists in the bank", () => {
  const keys = buildAnswerBank(CAN_WORK_NOW).map((e) => e.key);
  assert.deepEqual(keys, ["sponsorship", "sponsorship_future", "right_to_work", "visa_details", "start_date", "full_time", "salary_expectation", "office_days", "owned_at_work"]);
});

// ── matchQuestion: ten form questions ───────────────────────────────────────

test("matcher 1: 'Will you now or in the future require sponsorship…' is the Yes/No, asking about the future", () => {
  assert.deepEqual(matchQuestion("Will you now or in the future require sponsorship for employment visa status?"), { key: "sponsorship_future", blocked: null, asksFuture: true });
});

test("matcher 2: 'Do you require visa sponsorship to work in the UK?' is the Yes/No", () => {
  assert.deepEqual(matchQuestion("Do you require visa sponsorship to work in the UK?"), { key: "sponsorship", blocked: null, asksFuture: false });
});

test("matcher 3: 'Please provide details of your visa status' wants the sentence", () => {
  assert.equal(matchQuestion("Please provide details of your visa status and any sponsorship requirements.").key, "visa_details");
  assert.equal(matchQuestion("What is your current immigration status?").key, "visa_details");
});

test("matcher 4: right to work, however it is phrased", () => {
  assert.equal(matchQuestion("Do you have the right to work in the UK?").key, "right_to_work");
  assert.equal(matchQuestion("Are you legally eligible to work in the United Kingdom?").key, "right_to_work");
});

test("matcher 5: start date and notice period", () => {
  assert.equal(matchQuestion("When can you start?").key, "start_date");
  assert.equal(matchQuestion("What is your notice period?").key, "start_date");
  assert.equal(matchQuestion("Earliest start date").key, "start_date");
});

test("matcher 6: full time", () => {
  assert.equal(matchQuestion("Are you able to work full-time (37.5 hours per week)?").key, "full_time");
});

test("matcher 7: a criminal-record question is blocked, never answered", () => {
  assert.deepEqual(matchQuestion("Do you have any unspent criminal convictions?"), { key: null, blocked: "convictions", asksFuture: false });
  assert.equal(matchQuestion("Have you ever been convicted of an offence?").blocked, "convictions");
  assert.equal(matchQuestion("Will you consent to a DBS check?").blocked, "convictions");
});

test("matcher 8: a consent or declaration is blocked, never answered", () => {
  assert.equal(matchQuestion("I consent to Acme processing my personal data for recruitment.").blocked, "consent");
  assert.equal(matchQuestion("I agree to the privacy notice").blocked, "consent");
  assert.equal(matchQuestion("I confirm that the information I have given is true.").blocked, "consent");
  assert.equal(matchQuestion("I confirm that I do not require sponsorship").blocked, "consent", "a declaration even when it names sponsorship");
});

test("matcher 9: questions the bank does not answer match nothing", () => {
  assert.deepEqual(matchQuestion("Why do you want to work at Acme?"), { key: null, blocked: null, asksFuture: false });
  assert.equal(matchQuestion("Do you agree to relocate to Leeds?").blocked, null, "agreeing to relocate is a real question, not a consent");
  assert.equal(matchQuestion("How long have you spent working with Python?").blocked, null);
  assert.equal(matchQuestion("").key, null);
});

test("matcher 10: a time-limited permission asked about the future carries a note; the answer stays", () => {
  const future = matchQuestion("Will you now or in the future require sponsorship?");
  assert.match(answerNote(future, CAN_WORK_NOW) ?? "", /time-limited \(until December 2027\)/);
  assert.equal(answer(CAN_WORK_NOW, "sponsorship"), "No", "the note never changes the answer");
  assert.match(answerNote(matchQuestion("Do you require sponsorship?"), CAN_WORK_NOW) ?? "", /time-limited/);
  assert.equal(answerNote(future, { ...CAN_WORK_NOW, rightToWork: { status: "full" } }), null, "permanent: no note");
});

// ── The bank keyed by question text, and the fuzzy matcher ─────────────────

test("matcher 11: the future question answers Yes, exactly from the bank", () => {
  const r = answerFor("Will you now or in the future require sponsorship?", CAN_WORK_NOW);
  assert.equal(r.key, "sponsorship_future");
  assert.equal(r.answer, "Yes");
  assert.equal(QUESTION_BANK[normaliseQuestion("Will you now or in the future require sponsorship?")], "sponsorship_future");
});

test("matcher 12: fuzzy — Workday and People First wording close to a bank question", () => {
  assert.equal(answerFor("Will you, now or in the future, require visa sponsorship?", CAN_WORK_NOW).answer, "Yes");
  assert.equal(answerFor("Do you currently have the legal right to work in the UK?", CAN_WORK_NOW).answer, "Yes");
  assert.equal(answerFor("Please provide details of your current visa status.", CAN_WORK_NOW).answer, "I currently hold a visa that allows me to work in the UK without sponsorship until December 2027, and would require sponsorship to continue beyond that.");
  assert.equal(answerFor("When would you be available to start?", CAN_WORK_NOW).answer, "I am available immediately for full-time employment.");
});

test("normaliseQuestion folds case, punctuation, asides and spelling", () => {
  assert.equal(normaliseQuestion("Are you legally AUTHORISED to work in the UK? (Yes/No)"), "are you legally authorized to work in the uk");
  assert.equal(normaliseQuestion("Will you now, or in the future, require sponsorship for employment visa status (e.g. H-1B)?"), "will you now or in the future require sponsorship for employment visa status");
});

test("answersByQuestion: every bank question keyed to the user's own answer", () => {
  const byQ = answersByQuestion(CAN_WORK_NOW);
  assert.equal(byQ[normaliseQuestion("Do you require visa sponsorship?")], "No");
  assert.equal(byQ[normaliseQuestion("Do you have the right to work in the UK?")], "Yes");
  assert.equal(byQ[normaliseQuestion("What is your current immigration status?")], "I currently hold a visa that allows me to work in the UK without sponsorship until December 2027, and would require sponsorship to continue beyond that.");
  assert.ok(Object.values(answersByQuestion(null)).every((a) => a === null), "nothing until the Eligibility answers are given");
  assert.ok(!Object.keys(QUESTION_BANK).some((q) => /consent|convict|criminal|agree/.test(q.replace(/scope and change agreed$/, ""))), "no consent or convictions question in the bank");
});

test("a consent or convictions question never gets an answer, even close to a bank question", () => {
  assert.deepEqual(answerFor("I confirm that I will not require sponsorship", CAN_WORK_NOW), { answer: null, key: null, blocked: "consent", note: null });
  assert.equal(answerFor("Do you have any unspent convictions?", CAN_WORK_NOW).answer, null);
});

test("visa details use the same country and sentence as the document for every status", () => {
  for (const status of ["time_limited", "full", "needs_sponsorship", "unknown"] as const) {
    const facts = { ...CAN_WORK_NOW, rightToWork: { status, countries: ["Ireland"], permissionEnds: "2027-12" } };
    assert.equal(answer(facts, "visa_details"), rightToWorkStatement(facts).rtwSentence);
  }
});

test("start and future questions have separate answers for all permissions", () => {
  for (const [status, start, future] of [
    ["time_limited", "No", "Yes"], ["full", "No", "No"],
    ["needs_sponsorship", "Yes", "Yes"], ["unknown", null, null],
  ] as const) {
    const facts = { ...CAN_WORK_NOW, rightToWork: { status } };
    assert.equal(answerFor("Do you need visa sponsorship to start?", facts).answer, start);
    for (const q of ["Will you need it now or in the future?", "Do you require sponsorship at any point?", "Will you need UK visa sponsorship later?"]) {
      assert.equal(answerFor(q, facts).answer, future, q);
    }
  }
});

import { normalizeEligibility } from "../src/lib/knockouts.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FormAnswers from "../src/app/FormAnswers.tsx";

test("salary questions use the current user's optional saved text only", () => {
  const salaryExpectation = "GBP 35,000 to 40,000";
  const saved = normalizeEligibility({salaryExpectation});
  for (const question of ["What are your salary expectations?", "Expected salary", "Desired salary", "What salary are you looking for?"]) {
    assert.equal(QUESTION_BANK[normaliseQuestion(question)],"salary_expectation");
    assert.equal(answerFor(question,saved).answer,salaryExpectation);
    assert.equal(answerFor(question,normalizeEligibility({salaryExpectation:"  "})).answer,null);
    assert.equal(answerFor(question,CAN_WORK_NOW).answer,null);
    assert.equal(answerFor(question,null).answer,null);
  }
  assert.equal(matchQuestion("Notice period").key,"start_date");
  assert.equal(answerFor("Current salary",saved).answer,null);
});

test("Form answers offers Copy for salary and a My CV prompt when unset", () => {
  const render = (facts: AnswerFacts | null) => renderToStaticMarkup(createElement(FormAnswers,{facts}));
  assert.match(render({...CAN_WORK_NOW,salaryExpectation:"Negotiable"}),/Negotiable[^]*data-copy-answer="salary_expectation"/);
  assert.match(render(null),/Not set: add it on My CV/);
  assert.doesNotMatch(render(CAN_WORK_NOW),/data-copy-answer="salary_expectation"/);
});

test("office days use exact questions and the current user's own words only", () => {
  const officeDays = "Two mornings a week in Bristol, by train";
  const saved = normalizeEligibility({officeDays});
  for (const question of ["How many days a week can you work from the office?", "Are you able to commute to our office?", "Are you comfortable with hybrid working?"]) {
    assert.equal(matchQuestion(question).key,"office_days");
    assert.equal(answerFor(question,saved).answer,officeDays);
    assert.equal(answerFor(question,CAN_WORK_NOW).answer,null);
  }
  assert.equal(answerFor("Are you comfortable with hybrid working abroad?",saved).answer,null);
  assert.equal(normalizeEligibility({officeDays:"a".repeat(210)}).officeDays,"a".repeat(200));
  const html = renderToStaticMarkup(createElement(FormAnswers,{facts:saved}));
  assert.match(html,/Office days and commute[^]*Two mornings a week in Bristol, by train[^]*data-copy-answer="office_days"/);
});

test("work ownership is blank by default and available to copy only for exact questions", () => {
  const ownedAtWork = "I led testing.\nWe agreed scope in planning.";
  const saved = normalizeEligibility({ ownedAtWork });
  for (const question of [
    "Which stages of development did you own?",
    "How were scope and change agreed?",
    "Which stages of development did you own and how were scope and change agreed?",
  ]) {
    assert.equal(matchQuestion(question).key, "owned_at_work");
    assert.equal(answerFor(question, saved).answer, ownedAtWork);
    assert.equal(answerFor(question, CAN_WORK_NOW).answer, null);
    assert.equal(answerFor(question, normalizeEligibility({ ownedAtWork: "  " })).answer, null);
  }
  assert.equal(answerFor("I agree to disclose which stages of development I owned", saved).blocked, "consent");
  assert.equal(answerFor("Which stages of development did you own at university?", saved).answer, null);
  assert.equal(answerFor("Which stages of development did you own (at university)?", saved).answer, null);
  assert.equal(normalizeEligibility({ ownedAtWork: 42 }).ownedAtWork, "");
  const render = (facts: AnswerFacts | null) => renderToStaticMarkup(createElement(FormAnswers, { facts }));
  assert.match(render(saved), /What you owned at work[^]*I led testing\.[^]*data-copy-answer="owned_at_work"/);
  assert.doesNotMatch(render(null), /data-copy-answer="owned_at_work"/);
});

test("a sponsorship question turned round gets the true answer, not the stored word", () => {
  const facts = (status: "full" | "time_limited" | "needs_sponsorship" | "unknown") => ({ ...CAN_WORK_NOW, rightToWork: { ...CAN_WORK_NOW.rightToWork, status } });
  const said = (q: string) => (["full", "time_limited", "needs_sponsorship", "unknown"] as const).map((s) => answerFor(q, facts(s)).answer);
  const always = ["Can you work in the UK without sponsorship now or in the future?", "Do you have the right to work in the UK without requiring visa sponsorship, now or in the future?"];
  for (const q of always) assert.deepEqual(said(q), ["Yes", "No", "No", null], q);
  for (const q of ["Can you work in the UK without sponsorship?", "Do you have the right to work in the UK without visa sponsorship?"]) assert.deepEqual(said(q), ["Yes", "Yes", "No", null], q);
  // The plain way round is untouched.
  assert.deepEqual(said("Will you now or in the future require sponsorship?"), ["No", "Yes", "Yes", null]);
  assert.deepEqual(said("Do you require visa sponsorship?"), ["No", "No", "Yes", null]);
  assert.deepEqual(said("Do you have the right to work in the UK?"), ["Yes", "Yes", "No", null]);
});
