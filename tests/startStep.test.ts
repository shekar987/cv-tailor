// Chunk JH-15A (10 Dec 2026): /start steps 1 and 2.
// The step helper, the year chips, and the screen a new user actually sees.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EMPTY_ELIGIBILITY, normalizeEligibility } from "../src/lib/knockouts.ts";
import { seniorityFit, type SeniorityRead } from "../src/lib/seniority.ts";
import { checkContact } from "../src/lib/contactCheck.ts";
import {
  startStep,
  startReadyBlock,
  withStartAnswers,
  yearChipFor,
  yearsForChip,
  yearsToSave,
  YEAR_CHIPS,
  type StartState,
} from "../src/lib/startStep.ts";
import StartView, { EMPTY_START_FIELDS, type StartFields } from "../src/app/start/StartView.tsx";

const state = (s: Partial<StartState>): StartState => ({
  hasCv: false,
  detailsConfirmed: false,
  rightToWork: "unknown",
  yearsExperience: null,
  ...s,
});

const mid: SeniorityRead = { level: "mid", signals: [], score: { junior: 0, mid: 1, senior: 0 } };
const senior: SeniorityRead = { level: "senior", signals: [], score: { junior: 0, mid: 0, senior: 1 } };

test("no CV is step 1, even when the other answers are already in", () => {
  assert.equal(startStep(state({})), 1);
  assert.equal(startStep(state({ detailsConfirmed: true, rightToWork: "full", yearsExperience: 4 })), 1);
});

test("a saved CV with details unconfirmed, or no right to work, or years unset, is step 2", () => {
  assert.equal(startStep(state({ hasCv: true })), 2);
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: false, rightToWork: "full", yearsExperience: 4 })), 2);
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "unknown", yearsExperience: 4 })), 2);
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "full", yearsExperience: null })), 2);
  // A non-number is the same as never asked.
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "full", yearsExperience: Number.NaN })), 2);
});

test("CV, confirmed details, right to work and years — including 0 — is step 3", () => {
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "full", yearsExperience: 0 })), 3);
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "time_limited", yearsExperience: 2 })), 3);
  assert.equal(startStep(state({ hasCv: true, detailsConfirmed: true, rightToWork: "needs_sponsorship", yearsExperience: 6 })), 3);
});

test("a year chip saves exactly the number on it, and a larger one saved before stays", () => {
  assert.deepEqual(YEAR_CHIPS.map((c) => c.label), ["None yet", "1", "2", "3", "4", "5", "6 or more"]);
  for (const { id, years } of YEAR_CHIPS) {
    assert.equal(yearsForChip(id), years);
    assert.equal(yearChipFor(years), id);
    assert.equal(yearsToSave(id, null), years);
  }
  assert.equal(yearChipFor(null), null);
  assert.equal(yearChipFor(Number.NaN), null);
  assert.equal(yearChipFor(2.9), "2");
  assert.equal(yearChipFor(12), "6+");
  assert.equal(yearsToSave("6+", 12), 12);
  assert.equal(yearsToSave("6+", 4), 6);
  assert.equal(yearsToSave("1", 2), 1);
  // Null years is the hold. Three cover mid and not senior.
  assert.equal(seniorityFit(mid, null).fits, null);
  assert.equal(seniorityFit(mid, yearsForChip("2")).fits, false);
  assert.equal(seniorityFit(mid, yearsForChip("3")).fits, true);
  assert.equal(seniorityFit(senior, yearsForChip("4")).fits, false);
  assert.equal(seniorityFit(senior, yearsForChip("6+")).fits, true);
});

test("setup writes right to work and years, and leaves every other answer alone", () => {
  const saved = normalizeEligibility({
    ...EMPTY_ELIGIBILITY,
    rightToWork: { status: "unknown", countries: ["United Kingdom"], permissionEnds: "2027-05" },
    licences: ["Full UK driving licence"],
    earlyCareerOnly: true,
  });
  const next = withStartAnswers(saved, { rightToWork: "time_limited", yearsExperience: 4 });
  assert.equal(next.rightToWork.status, "time_limited");
  assert.deepEqual(next.rightToWork.countries, ["United Kingdom"]);
  assert.equal(next.rightToWork.permissionEnds, "2027-05");
  assert.equal(next.yearsExperience, 4);
  assert.equal(next.earlyCareerOnly, true);
  assert.deepEqual(next.licences, ["Full UK driving licence"]);
  assert.equal(saved.rightToWork.status, "unknown");
  assert.equal(saved.yearsExperience, null);
});

test("what is missing is said one thing at a time", () => {
  assert.equal(startReadyBlock([], ["software"], "0", "full"), "");
  assert.match(startReadyBlock(checkContact({ email: "Gmail", phone: "" }), [], null, "unknown"), /email looks wrong: 'Gmail'/);
  assert.match(startReadyBlock(checkContact({ email: "" }), ["software"], "0", "full"), /no email address/);
  assert.equal(startReadyBlock([], [], null, "unknown"), "Choose the job you want.");
  assert.equal(startReadyBlock([], ["software"], null, "unknown"), "Choose your years.");
  assert.equal(startReadyBlock([], ["software"], "0", "unknown"), "Choose your right to work.");
});

const fields = (f: Partial<StartFields>): StartFields => ({ ...EMPTY_START_FIELDS, ...f });

function view(props: Partial<Parameters<typeof StartView>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(StartView, {
      step: 1,
      fields: fields({}),
      rightToWork: "unknown",
      yearChip: null,
      roles: ["software"],
      upload: createElement("div", { "data-upload": "true" }, "Upload a file"),
      ...props,
    })
  );
}

test("step 1 offers an upload that has no second save, and paste with Save and continue", () => {
  const idle = view({ step: 1 });
  assert.match(idle, /Add your CV/);
  assert.match(idle, /data-upload="true"/);
  assert.match(idle, /Paste CV text instead/);
  assert.doesNotMatch(idle, /Save my CV/);
  assert.doesNotMatch(idle, /Save and continue/);
  assert.doesNotMatch(idle, /Reading your CV and contact details\.\.\./);

  const reading = view({ step: 1, reading: true });
  assert.match(reading, /Reading your CV and contact details\.\.\./);
  assert.doesNotMatch(reading, /data-upload="true"/);

  const pasting = view({ step: 1, pasting: true, cvDraft: "Alex Tester\nalex@example.com" });
  assert.match(pasting, /Paste CV text instead|id="start-cv"/);
  assert.match(pasting, /id="start-cv"/);
  assert.match(pasting, />Save and continue</);
});

const ready = { step: 2 as const, fields: fields({ name: "Alex Tester", email: "alex@example.com", phone: "07700900123", location: "London" }) };

test("step 2 is two questions, and one line for what we read", () => {
  const html = view(ready);
  assert.match(html, /Two taps, then your jobs/);
  assert.match(html, /<strong>Software engineer<\/strong>/);
  assert.match(html, /Alex Tester · alex@example.com/);
  assert.match(html, />Change</);
  assert.equal((html.match(/<button[^>]*data-years=/g) ?? []).length, 7);
  assert.equal((html.match(/<button[^>]*data-rtw=/g) ?? []).length, 3);
  for (const label of ["Permanent right to work", "Time-limited visa", "I need sponsorship"]) assert.ok(html.includes(label));
  // Nothing is answered for them, nothing is held back, and the last answer is the way on.
  assert.doesNotMatch(html, /id="start-(name|email|phone|location|linkedin|github|website)"|data-role=|type="submit"|disabled|aria-pressed="true"|data-start-continue|start-reason/);
});

test("only a job the CV did not name is asked as well", () => {
  const html = view({ ...ready, roles: [], yearChip: "0", rightToWork: "full" });
  assert.match(html, /Which job do you want\?/);
  assert.match(html, /Choose the job you want\./);
  assert.doesNotMatch(html, /id="start-email"|data-start-continue/);
});

test("with every answer in, one button leads on: after a failed save, or for someone who comes back", () => {
  const html = view({ ...ready, yearChip: "2", rightToWork: "full" });
  assert.match(html, />Show my jobs</);
  assert.equal((html.match(/aria-pressed="true"/g) ?? []).length, 2);
  assert.match(view({ ...ready, yearChip: "2", rightToWork: "full", saving: true }), /Finding your jobs…/);
});

test("a failed contact check opens the details, names the problem and holds the way on", () => {
  const html = view({ ...ready, fields: fields({ name: "Alex Tester", email: "Gmail", location: "London" }), yearChip: "2", rightToWork: "full" });
  for (const field of ["name", "email", "phone", "location", "linkedin", "github", "website"]) assert.ok(html.includes('id="start-' + field + '"'));
  assert.match(html, /email looks wrong/);
  assert.match(html, /data-contact-error="email"/);
  assert.match(html, /id="start-reason"/);
  assert.doesNotMatch(html, /data-start-continue|data-role=/);
});

test("step 3 points at the jobs we found", () => {
  assert.match(view({ step: 3 }), /href="\/jobs\?welcome=1"/);
});

test("pasting is there for anyone without a file", () => {
  assert.match(view({ step: 1 }), /data-paste-cv/);
  assert.match(view({ step: 1, pasting: true, cvDraft: "Alex Tester, alex@example.com" }), /data-save-cv/);
});

test("/start is signed-in, not indexed, and does not repeat the upload banner", () => {
  const root = new URL("../src/", import.meta.url);
  const proxy = readFileSync(new URL("lib/supabase/proxy.ts", root), "utf8");
  const robots = readFileSync(new URL("app/robots.ts", root), "utf8");
  const banner = readFileSync(new URL("components/FirstRunBanner.tsx", root), "utf8");
  const css = readFileSync(new URL("app/globals.css", root), "utf8");
  assert.match(proxy, /'\/start'/);
  assert.match(robots, /"\/start"/);
  assert.match(banner, /pathname === "\/start"/);
  assert.match(css, /\.startChoice \{[\s\S]*?min-height: 44px;/);
  assert.match(css, /\.startChip \{[\s\S]*?min-height: 44px;/);
  assert.match(css, /\.startUpload \.dropBrowse \{[\s\S]*?min-height: 44px;/);
  const page = readFileSync(new URL("app/start/page.tsx", root), "utf8");
  assert.match(page, /saveMasterCV/);
  assert.match(page, /\/api\/extract-profile/);
  assert.match(page, /saveProfile/);
  assert.match(page, /saveEligibility/);
  assert.match(page, /checkContact/);
  assert.match(page, /detailsConfirmedAt/);
  assert.match(page, /busyTitle="Reading your CV and contact details\.\.\."/);
  assert.match(page, /savePreferences\(\{ targetRoles: rolesToSave\(wantedRoles\) \}\)/);
  assert.match(page, /router\.replace\(afterSetup\(\)\)/);
});
