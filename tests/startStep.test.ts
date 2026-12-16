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
  startContinueBlock,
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

test("the continue button stays off while a contact check fails, or right to work or years is missing", () => {
  const badEmail = checkContact({ email: "Gmail", phone: "" });
  assert.match(startContinueBlock(badEmail, "full", 4), /email looks wrong: 'Gmail'/);
  assert.equal(startContinueBlock([], "unknown", 4), "Choose your right to work.");
  assert.equal(startContinueBlock([], "full", null), "Choose your years of experience.");
  assert.equal(startContinueBlock([], "needs_sponsorship", 0), "");
  // A contact problem is named before the questions still to answer.
  assert.match(startContinueBlock(checkContact({ email: "" }), "unknown", null), /no email address/);
});

const fields = (f: Partial<StartFields>): StartFields => ({ ...EMPTY_START_FIELDS, ...f });

function view(props: Partial<Parameters<typeof StartView>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(StartView, {
      step: 1,
      fields: fields({}),
      rightToWork: "unknown",
      yearChip: null,
      upload: createElement("div", { "data-upload": "true" }, "Upload a file"),
      ...props,
    })
  );
}

test("step 1 offers an upload that has no second save, and paste with Save and continue", () => {
  const idle = view({ step: 1 });
  assert.match(idle, /Step 1 of 3/);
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

test("step 2 is one screen: details, three right-to-work cards, four year chips, and the continue button", () => {
  const html = view({
    step: 2,
    fields: fields({ name: "Alex Tester", email: "alex@example.com", phone: "07700900123", location: "London" }),
    rightToWork: "full",
    yearChip: "1-2",
  });
  assert.match(html, /Step 2 of 3/);
  assert.match(html, /Nothing needs checking\./);
  assert.match(html, /Alex Tester.*alex@example.com/);
  assert.match(html, />Edit</);
  assert.doesNotMatch(html, /id="start-(name|email|phone|location|linkedin|github|website)"/);
  assert.equal((html.match(/name="start-rtw"/g) ?? []).length, 3);
  assert.match(html, /Permanent right to work/);
  assert.match(html, /Time-limited visa/);
  assert.match(html, /I need sponsorship/);
  assert.equal((html.match(/name="start-years"/g) ?? []).length, 4);
  for (const label of ["0 (graduate)", "1-2", "3-5", "6+"]) {
    assert.match(html, new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(html, /Tailor my first CV/);
  assert.doesNotMatch(html, /disabled/);
});

test("a failed contact check disables continue and shows the reason", () => {
  const html = view({
    step: 2,
    fields: fields({ name: "Alex Tester", email: "Gmail", location: "London" }),
    rightToWork: "full",
    yearChip: "3-5",
  });
  assert.match(html, /disabled/);
  for (const field of ["name", "email", "phone", "location", "linkedin", "github", "website"]) {
    assert.ok(html.includes('id="start-' + field + '"'));
  }
  assert.match(html, /email looks wrong/);
  assert.match(html, /Gmail/);
  assert.match(html, /data-contact-error="email"/);
  assert.match(html, /id="start-reason"/);
});

test("continue stays off until right to work and years are chosen", () => {
  const html = view({
    step: 2,
    fields: fields({ email: "alex@example.com" }),
    rightToWork: "unknown",
    yearChip: null,
  });
  assert.match(html, /disabled/);
  assert.match(html, /Choose your right to work\./);
  const years = view({
    step: 2,
    fields: fields({ email: "alex@example.com" }),
    rightToWork: "needs_sponsorship",
    yearChip: null,
  });
  assert.match(years, /Choose your years of experience\./);
});

test("step 3 points at the Tailor page", () => {
  const html = view({ step: 3 });
  assert.match(html, /Step 3 of 3/);
  assert.match(html, /href="\/app\?welcome=1"/);
});

test("the paste path is five clicks and the file path does not add a save click", () => {
  // Paste: 1 Paste CV text instead, 2 Save and continue, 3 one right-to-work
  // card, 4 one years chip, 5 Tailor my first CV.
  // File: choosing the file saves at once, then the same three clicks on step 2.
  const idle = view({ step: 1 });
  assert.match(idle, /data-paste-cv/);
  const paste = view({ step: 1, pasting: true, cvDraft: "Alex Tester, alex@example.com" });
  assert.match(paste, /data-save-cv/);
  const step2 = view({
    step: 2,
    fields: fields({ email: "alex@example.com" }),
    rightToWork: "unknown",
    yearChip: null,
  });
  assert.equal((step2.match(/data-rtw=/g) ?? []).length, 3);
  assert.equal((step2.match(/data-years=/g) ?? []).length, 4);
  assert.match(step2, /data-start-continue/);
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
  assert.match(page, /\/app\?welcome=1/);
});
