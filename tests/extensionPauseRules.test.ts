// Tests for pause/needs-human rules used by the extension.
// Uses the existing guardrails from src/lib/agent/guardrails.ts
// (the extension imports the same file).

import { test } from "node:test";
import assert from "node:assert/strict";
import { matchSensitiveQuestion, isSensitiveQuestion } from "../src/lib/agent/guardrails.ts";

// Fields that must pause for user review
const MUST_PAUSE = [
  { label: "Do you have the right to work in the UK?", expectedKey: "right_to_work" },
  { label: "Are you eligible to work in the United States?", expectedKey: "right_to_work" },
  { label: "Will you require visa sponsorship now or in the future?", expectedKey: "sponsorship" },
  { label: "What is your visa status?", expectedKey: "visa" },
  { label: "What are your salary expectations?", expectedKey: "salary" },
  { label: "What is your expected compensation?", expectedKey: "salary" },
  { label: "Equal opportunities monitoring form", expectedKey: "diversity" },
  { label: "Do you identify as having a disability?", expectedKey: "diversity" },
  { label: "Have you ever been convicted of a criminal offence?", expectedKey: "criminal_record" },
  { label: "DBS check required", expectedKey: "criminal_record" },
  { label: "Date of birth", expectedKey: "date_of_birth" },
  { label: "What is your current home address?", expectedKey: "home_address" },
  { label: "Tell us about yourself in your own words", expectedKey: "own_words" },
  { label: "Cover letter — please write in your own words", expectedKey: "own_words" },
];

// Fields that must NOT pause (safe to fill automatically)
const MUST_NOT_PAUSE = [
  "First Name",
  "Last Name",
  "Email Address",
  "Phone Number",
  "Current Location",
  "LinkedIn Profile URL",
  "Upload Resume",
  "Notice Period",
  "Website",
];

for (const { label, expectedKey } of MUST_PAUSE) {
  test(`pause: "${label}"`, () => {
    const match = matchSensitiveQuestion(label);
    assert.ok(match !== null, `Expected a match for: "${label}"`);
    assert.equal(match!.key, expectedKey);
    assert.equal(isSensitiveQuestion(label), true);
  });
}

for (const label of MUST_NOT_PAUSE) {
  test(`no pause: "${label}"`, () => {
    assert.equal(isSensitiveQuestion(label), false);
  });
}

test("empty string does not pause", () => {
  assert.equal(isSensitiveQuestion(""), false);
});

test("matchSensitiveQuestion returns null for safe label", () => {
  assert.equal(matchSensitiveQuestion("Phone Number"), null);
});

test("a time-limited applicant answers unclear sponsorship wording once, and it is flagged every time", async () => {
  const { answer, normal } = await import("../extension/src/lib/questions.ts");
  const facts = { rightToWork: { status: "time_limited" }, availability: { status: "unknown", from: null }, canWorkFullTime: "unknown" } as const;
  for (const label of ["Do you need UK visa sponsorship to start?", "Do you require sponsorship?"]) {
    assert.equal(answer(label, {}, facts, true), null);
    assert.deepEqual(answer(label, { [normal(label)]: "No" }, facts, true), { value: "No", check: true });
  }
  assert.deepEqual(answer("Will you need UK visa sponsorship now or in the future?", {}, facts), { value: "Yes", check: true });
  assert.equal(answer("Will you need it now or in the future?", {}, facts, true), null);
});
