import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeProfile } from "../src/lib/profile.ts";
import { keptCount, reviewedProfile, uncertainItems } from "../src/lib/quickStart.ts";
import StartView, { fieldsFromProfile } from "../src/app/start/StartView.tsx";

const cv = "PROJECTS\r\n  River–Map | 2024  \r\n• Mapped bus stops\r\nEDUCATION\r\nBSc Computing | Alder College | 2021–2023";
const profile = normalizeProfile({
  projects: [{ name: "River Map | 2024", originalBullets: ["MAPPED   bus-stops"] }],
  education: [{ degree: "BSc Computing", institution: "Alder College", dates: "2021 - 2023" }],
});

test("printed values survive case, whitespace, dashes, bullets and wrapping without a card", () => {
  assert.deepEqual(uncertainItems(cv.replace("bus stops", "bus\nstops"), profile), []);
  assert.deepEqual(reviewedProfile(cv, profile, "extracted").profile, profile);
});

test("a missing year is first, with a genuine source line including its original spaces", () => {
  const p = normalizeProfile({ projects: [{ name: "Other" }, { name: "River Map | 2029" }] });
  const [date, project] = uncertainItems(cv, p);
  assert.equal(date.kind, "project");
  assert.equal(date.value, "2029");
  assert.match(date.reason, /2029/);
  assert.equal(date.sourceLine, "  River–Map | 2024  ");
  assert.equal(project.value, "Other");
  assert.equal(project.sourceLine, null);
  assert.equal(reviewedProfile(cv, p, "extracted", { [date.id]: null, [project.id]: project.value }).profile.projects[1].name, "River Map");
});

test("education dates precede projects, education, certifications and section gaps", () => {
  const p = normalizeProfile({
    projects: [{ name: "River Chart" }, { name: "Green" }],
    education: [{ degree: "BSc Computing", institution: "Alder School", dates: "2021 - 2028" }],
    certifications: ["River Award"],
  });
  const text = cv.replace("EDUCATION", "Green\r\nWest\r\nEDUCATION");
  const items = uncertainItems(text, p);
  assert.deepEqual(items.map((i) => i.kind), ["education", "project", "education", "certification", "section"]);
  assert.equal(items[0].value, "2021 - 2028");
  assert.equal(items[4].reason, "Your CV looks like it has 3 projects. We read 2.");
  assert.equal(items[1].sourceLine, "  River–Map | 2024  ");
  for (const { sourceLine } of items) assert.ok(sourceLine === null || text.split("\r\n").includes(sourceLine));
});

test("only five cards appear, but every unchecked unprinted value is omitted, even below the cut", () => {
  const p = normalizeProfile({ certifications: ["Java", "A", "B", "C", "D", "E", "F", "Printed"] });
  const text = "JavaScript\nPrinted";
  assert.equal(uncertainItems(text, p).length, 5);
  const result = reviewedProfile(text, p, "extracted");
  assert.deepEqual(result.profile.certifications, ["Printed"]);
  assert.equal(result.omitted, 7);
});

test("Drop targets only one occurrence and Keep and Fix use the original indices", () => {
  const p = normalizeProfile({ ...profile, certifications: ["Missing", "Missing", "Other", "Printed"] });
  const text = cv + "\r\nPrinted";
  const [drop, keep, fix] = uncertainItems(text, p);
  const result = reviewedProfile(text, p, "extracted", { [drop.id]: null, [keep.id]: keep.value, [fix.id]: "Corrected" });
  assert.equal(result.omitted, 0);
  assert.deepEqual(result.profile, { ...profile, certifications: ["Missing", "Corrected", "Printed"] });
  assert.deepEqual(p.certifications, ["Missing", "Missing", "Other", "Printed"]);
});

test("dropping a project preserves its neighbour and the exact printed date separator", () => {
  const p = normalizeProfile({ projects: [{ name: "Other" }, { name: "River Map|2024" }] });
  const [drop] = uncertainItems(cv, p);
  assert.deepEqual(reviewedProfile(cv, p, "extracted", { [drop.id]: null }).profile.projects, [p.projects[1]]);
});

test("skipping an unprinted date or bullet preserves the rest of that entry and the master text", () => {
  const p = normalizeProfile({
    projects: [{ name: "River Map", originalBullets: ["Mapped bus stops", "Invented metric"] }],
    education: [{ degree: "BSc Computing", institution: "Alder College", dates: "2021 - 2027" }],
  });
  const { profile: saved, omitted } = reviewedProfile(cv, p, "extracted");
  assert.equal(omitted, 2);
  assert.deepEqual(saved.education[0], { ...p.education[0], dates: "" });
  assert.deepEqual(saved.projects[0].originalBullets, ["Mapped bus stops"]);
  assert.equal(p.education[0].dates, "2021 - 2027");
});

test("section gaps are advisory, never counted as omitted or subtracted from printed values", () => {
  const p = normalizeProfile({ projects: [{ name: "Park" }] });
  const text = "PROJECTS\nPark\nRivers";
  const items = uncertainItems(text, p);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "section");
  assert.equal(keptCount(p, items), 1);
  assert.deepEqual(reviewedProfile(text, p, "extracted"), { profile: p, omitted: 0 });
});

const handEdited = normalizeProfile({
  projects: [{ name: "Community Timetable", tech: "Rust", originalBullets: ["Coordinated local routes"] }],
  education: [{ degree: "BSc Computing", dates: "2021 - 2027", note: "First term\n\nSecond term" }],
  certifications: ["Volunteer Award", "First Aid"],
});

test("a saved profile without confirmation keeps hand-typed values even beyond the card limit", () => {
  assert.equal(handEdited.detailsConfirmedAt, undefined);
  assert.equal(uncertainItems(cv, handEdited).length, 5);
  const before = structuredClone(handEdited);
  const result = reviewedProfile(cv, handEdited, "saved");
  assert.equal(result.omitted, 0);
  assert.equal(result.profile.projects[0].name, "Community Timetable");
  assert.deepEqual(result.profile, before);
});

test("Fix and Drop on saved values leave other edits and blank lines intact", () => {
  const p = normalizeProfile({
    ...handEdited,
    projects: [{ name: "Community Timetable" }],
  });
  const items = uncertainItems(cv, p);
  const date = items.find((item) => item.value === "2021 - 2027")!;
  const award = items.find((item) => item.value === "Volunteer Award")!;
  const result = reviewedProfile(cv, p, "saved", { [date.id]: "2021 - 2026", [award.id]: null });
  assert.equal(result.omitted, 0);
  assert.deepEqual(result.profile, {
    ...p, education: [{ ...p.education[0], dates: "2021 - 2026" }], certifications: ["First Aid"],
  });
  assert.equal(p.education[0].dates, "2021 - 2027");
});

test("only extraction during this visit omits the same unchecked project, date and certification", () => {
  const p = normalizeProfile({
    projects: [{ name: "Community Timetable" }],
    education: [{ degree: "BSc Computing", dates: "2021 - 2027" }],
    certifications: ["Volunteer Award"],
  });
  assert.deepEqual(reviewedProfile(cv, p, "saved"), { profile: p, omitted: 0 });
  const result = reviewedProfile(cv, p, "extracted");
  assert.equal(result.omitted, 3);
  assert.deepEqual(result.profile.projects, []);
  assert.deepEqual(result.profile.education, [{ ...p.education[0], dates: "" }]);
  assert.deepEqual(result.profile.certifications, []);
});

test("step 2 quotes evidence, keeps one question in front and does not gate on untouched cards", () => {
  const p = normalizeProfile({ name: "Lee Lane", email: "lee@example.org", projects: [{ name: "Park View" }] });
  const items = uncertainItems("PROJECTS\nPark Map\nRivers", p);
  const html = renderToStaticMarkup(createElement(StartView, {
    step: 2, fields: fieldsFromProfile(p), rightToWork: "full", yearChip: "0",
    items, roles: ["software"],
  }));
  // The cards are optional, so they wait behind one quiet line.
  assert.match(html, /<details class="startLater"><summary>2 things on your CV were hard to read\. Check them if you like\.</);
  assert.match(html, /Your CV says:.*Park Map/);
  for (const label of ["Keep", "Fix", "Drop", "Looks right", "Add it later on My CV"]) assert.ok(html.includes(">" + label + "<"));
  assert.equal((html.match(/class="cta"/g) ?? []).length, 1);
  assert.equal((html.match(/data-rtw=/g) ?? []).length, 3);
  assert.doesNotMatch(html, /disabled/);
});
