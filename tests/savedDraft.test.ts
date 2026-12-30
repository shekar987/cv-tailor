import { bestOfThree } from "./support/timing.ts";
// JH-136: a tailored CV saved before 27 Dec 2026 can hold one project's bullets under
// another. It is checked again when it is opened. All names and facts here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildCvPdfWithPages } from "../src/lib/buildCvPdf.ts";
import { diffAgainstMaster, parseMasterExperience } from "../src/lib/bulletIds.ts";
import { misplacedBullets } from "../src/lib/placedBullets.ts";
import { normalizeProfile, type Profile } from "../src/lib/profile.ts";
import { checkDraft, checkSnapshot, CV_UNREAD, wasSent, type DraftReport } from "../src/lib/savedDraft.ts";

const DAY = Date.UTC(2026, 11, 20), SAVED = "2026-12-20T10:00:00.000Z", LATER = DAY + 5 * 864e5;
type Draft = { summary: string; skills: string; experience: string; projects: Record<string, string[]>; coverLetter: string; profile: Profile };
type Case = { name: string; master: string; list: string[]; pages: 1 | 2; draft: Draft };

const harbour = ["Built an event-driven delivery pipeline on AWS with Lambda, SQS and a dead-letter queue.", "Wrote 192 unit tests and 16 browser tests that run in GitHub Actions."];
const ferry = ["Stopped double bookings with Firestore transactions when two drivers accept a trip.", "Added card payments with Stripe and a weekly payout report for drivers."];
const lantern = ["Drew live tide charts with D3 from a public weather feed.", "Cached 40 stations in the browser so the map opens offline."];
const work = ["Built 12 REST APIs in Python for a stock system used by 30 shops.", "Tuned SQL queries, reducing report time by 30%.", "Mentored 3 juniors through code review."];
const reworded = {
  harbour: ["Designed an event-driven pipeline on AWS using Lambda and SQS.", "Wrote 192 unit tests and 16 browser tests, run in GitHub Actions."],
  ferry: ["Prevented double bookings with Firestore transactions.", "Added Stripe card payments and a weekly payout report."],
};
const names = ["Harbour | 2026", "Ferry | 2025", "Lantern | 2024"];
const PROJECTS = `PROJECTS\nHarbour | 2026\nReact, AWS Lambda, SQS\n- ${harbour.join("\n- ")}\nFerry | 2025\nReact, Firebase, Stripe\n- ${ferry.join("\n- ")}\nLantern | 2024\nD3, TypeScript\n- ${lantern.join("\n- ")}`;
const STUDY = "EDUCATION\nBSc Computer Science | UEL | 2016 – 2019\nFirst Class\nCERTIFICATIONS\nAWS Certified AI Practitioner";
const letter = "I am applying for the Backend Engineer role at Elm.\nAt Acme Ltd, I built 12 REST APIs in Python.";
const person = (projects: string[]) => normalizeProfile({ name: "Ava Stone", tagline: "Backend Engineer", location: "London, UK", phone: "+44 7700 900123", email: "ava@example.com", linkedin: "", github: "", website: "",
  rightToWork: [], certifications: ["AWS Certified AI Practitioner"], education: [{ degree: "BSc Computer Science", dates: "2016 – 2019", institution: "UEL", note: "First Class" }],
  projects: projects.map((name) => ({ name, tech: "React", links: [], originalBullets: [] })) });
const cv = (job: string, projects = PROJECTS) => `Ava Stone\nSUMMARY\nBackend engineer with Python and SQL.\nWORK EXPERIENCE\n${job}\n- ${work.join("\n- ")}\n${projects}\n${STUDY}`;
const draft = (head: string, projects: string[], bullets: Record<string, string[]>, lines = work): Draft => ({
  summary: "Backend engineer with Python and SQL.", skills: "Technical Tools: Python, SQL, React, AWS", experience: `${head}\n• ${lines.join("\n• ")}`, projects: bullets, coverLetter: letter, profile: person(projects) });

const oak = "Backend Engineer | Acme Ltd | Jan 2022 – Mar 2024";
const layouts: [string, string][] = [
  [oak, oak],
  ["Backend Engineer, Acme Ltd, London\nJan 2022 – Mar 2024", oak],
  ["Acme Ltd\nBackend Engineer\t2022 – 2024", "Backend Engineer | Acme Ltd | 2022 – 2024"],
  ["Backend Engineer\nAcme Ltd\n2022 – 2024", "Backend Engineer | Acme Ltd | 2022 – 2024"],
  ["Acme Ltd — Backend Engineer (2022 to 2024)", "Backend Engineer | Acme Ltd | 2022 – 2024"],
  ["Backend Engineer at Acme Ltd\nMar 22 - Apr 24", "Backend Engineer | Acme Ltd | Mar 22 – Apr 24"],
];
const example = readFileSync("fixtures/cv.example.txt", "utf8");
const alexLines = parseMasterExperience(example);
const alex = (projects: Record<string, string[]>, listed = ["RideX (personal portfolio project modelled on a real-world brief)"]): Draft => ({
  summary: "Full-stack engineer with five years building reliable backend services.", skills: "Technical Tools: Python, FastAPI, PostgreSQL, Redis",
  experience: alexLines.map((r) => `${r.header}\n• ${r.bullets.map((b) => b.text).join("\n• ")}`).join("\n"), projects, coverLetter: "",
  profile: { ...person(listed), certifications: ["AWS Certified Developer – Associate"], education: [{ degree: "BSc Computer Science", institution: "University of Bristol", dates: "2016 – 2019", note: "First-class honours" }] } });
const ride = ["Built a ride-booking demo with live driver tracking over WebSockets.", "Added an automated test suite with Playwright covering the booking flow."];

const honest: Case[] = [
  ...layouts.map(([job, head], i): Case => ({ name: `layout ${i + 1}, every project`, master: cv(job), list: names, pages: i % 2 ? 1 : 2, draft: draft(head, names, { "0": harbour, "1": ferry, "2": lantern }) })),
  ...layouts.slice(0, 3).map(([job, head], i): Case => ({ name: `layout ${i + 1}, two projects reworded and in another order`, master: cv(job), list: names, pages: 1, draft: draft(head, [names[1], names[0]], { "0": reworded.ferry, "1": reworded.harbour }, [work[1], "Built 12 Python REST APIs for a stock system used by 30 shops."]) })),
  { name: "no projects", master: cv(oak, ""), list: [], pages: 1, draft: draft(oak, [], {}) },
  { name: "projects on the CV, none printed", master: cv(oak), list: names, pages: 1, draft: draft(oak, [], {}) },
  { name: "two jobs and a labelled project", master: example, list: ["RideX"], pages: 2, draft: alex({ "0": ride }) },
  { name: "two jobs, project reworded", master: example, list: ["RideX"], pages: 1, draft: alex({ "0": ["Built a ride-booking demo with live tracking over WebSockets."] }) },
  { name: "@@JOB@@ headings, as the page sends them", master: cv(oak), list: names, pages: 2, draft: draft("@@JOB@@Backend Engineer | Acme Ltd@@Jan 2022 – Mar 2024", names, { "0": harbour, "1": ferry, "2": lantern }) },
];
const wrong: Case[] = [
  { name: "one project's bullets under another", master: cv(oak), list: names, pages: 2, draft: draft(oak, names.slice(0, 2), { "0": harbour, "1": harbour }) },
  { name: "bullets of a project the draft does not print", master: cv(oak), list: names, pages: 2, draft: draft(oak, names.slice(0, 2), { "0": harbour, "1": lantern }) },
  { name: "a project's bullet under a job", master: cv(oak), list: names, pages: 1, draft: draft(oak, [names[0]], { "0": harbour }, [work[0], ferry[0]]) },
  { name: "a title the CV does not have", master: cv(oak), list: names, pages: 1, draft: draft(oak.replace("Backend", "Lead"), names, { "0": harbour, "1": ferry, "2": lantern }) },
  { name: "an employer the CV does not have", master: cv(oak), list: names, pages: 1, draft: draft(oak.replace("Acme Ltd", "Zentrova"), names, { "0": harbour, "1": ferry, "2": lantern }) },
  { name: "dates the CV does not have", master: cv(oak), list: names, pages: 1, draft: draft(oak.replace("2022", "2019"), names, { "0": harbour, "1": ferry, "2": lantern }) },
];
const check = (c: Case, updatedAt = DAY) => checkSnapshot(c.draft, SAVED, { master: c.master, pool: "", projectList: c.list, updatedAt, profile: null });
const say = (r: DraftReport) => JSON.stringify(r.issues.map((i) => [i.line, i.source]));

test("true drafts: 0 held, and each one is a file that really prints", () => {
  assert.ok(honest.length >= 12);
  const pages = new Set<number>();
  for (const c of honest) for (const at of [DAY, LATER]) {
    const report = check(c, at);
    assert.deepEqual([report.held, report.issues.length, report.changed.length], [false, 0, 0], `${c.name}: ${say(report)}`);
    pages.add(buildCvPdfWithPages({ ...c.draft, projectsMeta: c.draft.profile.projects, sectionOrder: undefined, targetPages: c.pages, formatStyle: undefined } as never).pages);
  }
  assert.ok(pages.has(1));
});

test("false drafts: all held, and a line in the wrong place also after the main CV was edited", () => {
  assert.equal(wrong.length, 6);
  for (const c of wrong) assert.equal(check(c).held, true, c.name);
  // Once the main CV was edited, only a line in the wrong place is still certain. The rest is a quiet note.
  for (const [i, c] of wrong.entries()) {
    const report = check(c, LATER);
    assert.deepEqual([report.held, report.changed.length > 0], [i < 3, i >= 3], c.name);
    assert.ok(report.issues.every((issue) => issue.placed), c.name);
  }
  const [stray] = check(wrong[1]).issues;
  assert.deepEqual([stray.placed?.printedUnder, stray.placed?.belongsTo], ["Ferry", "Lantern"]);
});

test("the old gap: with the printed names alone, a line of a project left off the CV passed", () => {
  const bullets = { "0": harbour, "1": lantern };
  assert.deepEqual(misplacedBullets(cv(oak), names.slice(0, 2), bullets), []);
  assert.equal(misplacedBullets(cv(oak), names, bullets).length, 2);
});

test("a main CV edited since the draft is said to have changed, never held", () => {
  const all = { "0": harbour, "1": ferry, "2": lantern };
  const renamed = check({ ...honest[0], master: cv(oak).replace("Ferry", "Barge"), list: ["Harbour", "Barge", "Lantern"] }, LATER);
  assert.deepEqual([renamed.held, renamed.changed.length], [false, 2]);
  // The saved list of projects still has the old name.
  assert.equal(check({ ...honest[0], master: cv(oak).replace("Ferry", "Barge") }, LATER).held, false);
  const two = `${oak}\n- ${work.join("\n- ")}\nJunior Developer | Tide Board | Jan 2020 – Dec 2021\n- Kept the booking site running for 9 ferries.`;
  const removed = { ...honest[0], draft: { ...draft(two.replace(/^- /gm, "• "), names, all, []), coverLetter: "I worked at Tide Board as a Junior Developer." } };
  const report = check(removed, LATER);
  assert.deepEqual([report.held, report.changed.length], [false, 2], say(report));
  assert.equal(check(removed, DAY).held, true, "the CV was not touched, so the job was never in it");
  const studies = { ...honest[0], master: cv(oak).replace("First Class", "Distinction").replace("AWS Certified AI Practitioner", "NPTEL: Deep Learning") };
  assert.deepEqual([check(studies, LATER).held, check(studies, LATER).changed.length], [false, 2]);
  assert.equal(check(studies).held, true);
});

test("on the Tailor page the draft's own record of the main CV decides, not a date", () => {
  const before = cv(oak), then = (now = before) => diffAgainstMaster(`${oak}\n• ${work.join("\n• ")}`, parseMasterExperience(now))!.roles;
  const run = (master: string, d: Draft, record = then()) => checkDraft({ master, pool: "", projectList: names, evidence: { then: record }, projects: d.profile.projects, doc: { ...d, education: d.profile.education, certifications: d.profile.certifications } });
  const all = draft(oak, names, { "0": harbour, "1": ferry, "2": lantern });
  assert.deepEqual([run(before, all).held, run(before, all).changed.length], [false, 0]);
  const fixed = run(before.replace("Mar 2024", "Apr 2024"), all);
  assert.deepEqual([fixed.held, fixed.changed.length], [false, 1], "the user corrected a date");
  assert.equal(run(before, wrong[3].draft).held, true);
  assert.equal(run(before.replace("Mentored 3", "Mentored 4"), wrong[4].draft).held, false, "after any edit it is a note");
  assert.equal(run(before.replace("Mentored 3", "Mentored 4"), wrong[0].draft).held, true);
});

test("no main CV to read: nothing is held and the page says so", () => {
  const report = check({ ...wrong[0], master: "" });
  assert.deepEqual([report.held, report.issues.length, report.notice], [false, 0, CV_UNREAD]);
});

test("sent or not, from the row", () => {
  const row = (status: string, date_applied: string | null = null, notes_not_submitted = false) => wasSent({ status, date_applied, notes_not_submitted });
  assert.deepEqual([row("saved"), row("applied", "2026-12-01", true), row("withdrawn")], [false, false, false]);
  assert.deepEqual([row("applied", "2026-12-01"), row("interview"), row("rejected", "2026-12-01")], [true, true, true]);
});

test("odd stored shapes and long junk lines are read in time", () => {
  for (const junk of [" ", "-", "(", "@@JOB@@", "|"].map((c) => c.repeat(19_000))) {
    const ms = bestOfThree(() => {
      checkSnapshot({ experience: junk, summary: junk, projects: { "0": [junk, 3], x: "no" }, profile: null }, SAVED, { master: cv(oak) + "\n" + junk, pool: "", projectList: names, updatedAt: DAY, profile: null });
    });
    assert.ok(ms < 2000, JSON.stringify(junk.slice(0, 8)) + Math.round(ms));
  }
});

test("Applications: a draft not sent is held with one button; the CV that was sent keeps its download and a note", async () => {
  const { SavedDraftNote } = await import("../src/app/applications/SavedDraft.tsx");
  const html = (report: DraftReport, sent: boolean) => renderToStaticMarkup(createElement(SavedDraftNote, { report, sent, sentLine: "This is the CV you sent.", busy: false, error: "", onRemake() {}, onConfirm() {} }));
  const bad = check(wrong[1]);
  assert.match(html(bad, false), /Some lines do not match your main CV[^]*This line is under Ferry\. Your main CV has it under Lantern[^]*Make a new CV/);
  assert.equal(html(bad, false).split("Make a new CV</button>").length, 2);
  assert.match(html(bad, true), /This is the CV you sent[^]*under Lantern/);
  assert.doesNotMatch(html(bad, true), /<button/);
  assert.equal(html(check(honest[0]), false), "");
  const renamed = html(check({ ...honest[0], master: cv(oak).replace("Ferry", "Barge"), list: ["Harbour", "Barge", "Lantern"] }, LATER), false);
  assert.match(renamed, /Your main CV has changed since this draft/);
  assert.doesNotMatch(renamed, /Make a new CV|do not match/);
  assert.match(html(check({ ...wrong[0], master: "" }), false), /could not read your main CV/);
  // Every stored CV and letter on the page takes the hold; nothing here writes to the draft.
  const board = readFileSync("src/app/applications/ApplicationsBoard.tsx", "utf8");
  const panel = board.slice(board.indexOf("<SavedDraft "), board.indexOf("</SavedDraft>"));
  assert.equal(panel.split("downloadsDisabled={hold.disabled}").length, 3);
  assert.equal(board.split("<CvPreview\n").length, 2);
  assert.doesNotMatch(readFileSync("src/app/applications/SavedDraft.tsx", "utf8"), /"(?:PUT|POST|DELETE|PATCH)"|fetch\(/);
});

test("Tailor: a held draft offers Make a new CV, and does not say its dates match", async () => {
  const { default: DownloadChecks } = await import("../src/app/app/DownloadChecks.tsx");
  const { default: WhatChanged } = await import("../src/app/app/WhatChanged.tsx");
  const show = (facts: DraftReport) => renderToStaticMarkup(createElement(DownloadChecks, { groups: [], lines: [], letter: false, facts, confirmFact() {}, remake: "Make a new CV" }));
  assert.match(show(check(wrong[0])), /under Ferry\. Your main CV has it under Harbour[^]*Make a new CV/);
  assert.equal(show(check(honest[0])), "");
  const result = { bulletChanges: { experience: diffAgainstMaster(honest[0].draft.experience, parseMasterExperience(cv(oak))), projects: [], headers: { locked: [{ output: "a", master: "b" }], unmatched: [], droppedEmpty: [] } } };
  const line = (facts: DraftReport) => renderToStaticMarkup(createElement(WhatChanged, { view: { result, facts } as never }));
  assert.match(line(check(honest[0])), /Dates, titles and employers match your main CV/);
  assert.doesNotMatch(line(check(wrong[0])), /match your main CV/);
});
