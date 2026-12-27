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

test("year chips cover mid-level once chosen, and keep an exact number in the same band", () => {
  assert.deepEqual(YEAR_CHIPS.map((c) => c.label), ["0 (graduate)", "1-2", "3-5", "6+"]);
  assert.equal(yearsForChip("0"), 0);
  assert.equal(yearsForChip("1-2"), 2);
  assert.equal(yearsForChip("3-5"), 4);
  assert.equal(yearsForChip("6+"), 6);
  assert.equal(yearChipFor(null), null);
  assert.equal(yearChipFor(0), "0");
  assert.equal(yearChipFor(1), "1-2");
  assert.equal(yearChipFor(2), "1-2");
  assert.equal(yearChipFor(3), "3-5");
  assert.equal(yearChipFor(5), "3-5");
  assert.equal(yearChipFor(6), "6+");
  // Null years is the hold. A chosen 3-5 band covers mid and not senior.
  assert.equal(seniorityFit(mid, null).fits, null);
  assert.equal(seniorityFit(mid, yearsForChip("0")).fits, false);
  assert.equal(seniorityFit(mid, yearsForChip("1-2")).fits, false);
  assert.equal(seniorityFit(mid, yearsForChip("3-5")).fits, true);
  assert.equal(seniorityFit(senior, yearsForChip("3-5")).fits, false);
  assert.equal(seniorityFit(senior, yearsForChip("6+")).fits, true);
  // My CV's exact 3 stays 3 while the 3-5 chip is still the one selected.
  assert.equal(yearsToSave("3-5", 3), 3);
  assert.equal(yearsToSave("3-5", null), 4);
  assert.equal(yearsToSave("6+", 4), 6);
  assert.equal(yearsToSave("0", 0), 0);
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

test("the last tap waits only for what the CV did not say, one thing at a time", () => {
  assert.equal(startReadyBlock([], ["software"], "0"), "");
  const badEmail = checkContact({ email: "Gmail", phone: "" });
  assert.match(startReadyBlock(badEmail, [], null), /email looks wrong: 'Gmail'/);
  assert.equal(startReadyBlock([], [], null), "Choose the job you want first.");
  assert.equal(startReadyBlock([], ["software"], null), "Choose your years first.");
  assert.match(startReadyBlock(checkContact({ email: "" }), ["software"], "0"), /no email address/);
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

const ready = { step: 2 as const, fields: fields({ name: "Alex Tester", email: "alex@example.com", phone: "07700900123", location: "London" }), yearChip: "1-2" as const };

test("step 2 is one question: three right-to-work buttons, and one line for what we read", () => {
  const html = view(ready);
  assert.match(html, /<strong>Software engineer<\/strong>, 1-2 years in this work/);
  assert.match(html, /Alex Tester · alex@example.com/);
  assert.match(html, />Change</);
  assert.equal((html.match(/<button[^>]*data-rtw=/g) ?? []).length, 3);
  for (const label of ["Permanent right to work", "Time-limited visa", "I need sponsorship"]) assert.ok(html.includes(label));
  // Nothing else asks for a click, and there is no second button to find.
  assert.doesNotMatch(html, /id="start-(name|email|phone|location|linkedin|github|website)"|data-years=|data-role=|type="submit"|disabled/);
  assert.match(view({ ...ready, yearChip: "0" }), /, graduate level/);
});

test("what the CV did not say is opened and asked before the last tap", () => {
  const noRole = view({ ...ready, roles: [] });
  assert.match(noRole, /Which job do you want\?/);
  assert.match(noRole, /Choose the job you want first\./);
  assert.equal((noRole.match(/<button[^>]*data-rtw=[^>]*disabled/g) ?? []).length, 3);
  const noYears = view({ ...ready, yearChip: null });
  assert.equal((noYears.match(/data-years=/g) ?? []).length, 4);
  for (const label of ["0 (graduate)", "1-2", "3-5", "6+"]) assert.ok(noYears.includes(label));
  assert.match(noYears, /Choose your years first\./);
});

test("a failed contact check opens the details, names the problem and holds the last tap", () => {
  const html = view({ ...ready, fields: fields({ name: "Alex Tester", email: "Gmail", location: "London" }) });
  for (const field of ["name", "email", "phone", "location", "linkedin", "github", "website"]) assert.ok(html.includes('id="start-' + field + '"'));
  assert.match(html, /email looks wrong/);
  assert.match(html, /data-contact-error="email"/);
  assert.match(html, /id="start-reason"/);
  assert.equal((html.match(/<button[^>]*data-rtw=[^>]*disabled/g) ?? []).length, 3);
});

test("step 3 points at the jobs we found", () => {
  assert.match(view({ step: 3 }), /href="\/jobs\?welcome=1"/);
});

test("from a chosen file to the jobs is one tap, and pasting adds two", () => {
  // File: choosing it saves at once, then one right-to-work button.
  // Paste: Paste CV text instead, Save and continue, then the same button.
  assert.match(view({ step: 1 }), /data-paste-cv/);
  assert.match(view({ step: 1, pasting: true, cvDraft: "Alex Tester, alex@example.com" }), /data-save-cv/);
  assert.doesNotMatch(view(ready), /data-start-continue/);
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
  assert.match(page, /savePreferences\(\{ targetRoles: rolesToSave\(roles\) \}\)/);
  assert.match(page, /router\.replace\(afterSetup\(\)\)/);
});
