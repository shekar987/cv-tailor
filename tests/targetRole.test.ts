// JH-116 (27 Dec 2026): a graduate with projects and a shop job saw no jobs, because the
// matching knew a role only from job titles already on the CV.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { guessRole, MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel, roleSearch, rolesToSave, savedChoices, yearsInRole } from "../src/lib/targetRole.ts";
import { feedEvidence, searchRoles } from "../src/lib/agent/feedEvidence.ts";
import { feedVerdict } from "../src/lib/agent/feedMatch.ts";
import { EMPTY_ELIGIBILITY } from "../src/lib/knockouts.ts";
import { afterSetup, rememberPendingJob } from "../src/lib/startRouting.ts";
import RolePicker from "../src/app/start/RolePicker.tsx";

const NOW = new Date("2026-12-27T12:00:00Z");
const GRADUATE = `Priya Example
London | priya@example.test

PROFILE
MSc Computer Science student. I like building web products and testing them well.

SKILLS
Languages: Python, JavaScript, TypeScript, SQL, Java
Frameworks: React, Node.js, Flask

PROJECTS
Rideshare | React, Node.js, PostgreSQL | 2026
• Built a ride booking web app with React and Node.js.

EXPERIENCE
Sales Assistant, Corner Shop, London, Oct 2025 - Present
• Serve customers in a busy store.
`;
const ENGINEER = `Arjun Example
London | arjun@example.test

EXPERIENCE
Software Engineer | Brightlane | Jul 2023 - Aug 2025
• Built REST APIs in Python and FastAPI.
Junior Web Developer | Oakline | Jan 2022 - Jul 2023
• Built React screens.
Barista | Bean Bar | 2019 - 2021
• Made coffee.

SKILLS
Python, React, SQL, Docker
`;
const job = { external_id: "1", board: "ashby" as const, slug: "oakline", company: "Oakline", url: "https://jobs.ashbyhq.com/oakline/1",
  title: "Software Engineer", location: "London", posted_at: "2026-12-20T00:00:00Z",
  description: "Join our product team. You will use Python, React, TypeScript and SQL with other engineers." };
const settings = { ...EMPTY_ELIGIBILITY, yearsExperience: 0, rightToWork: { ...EMPTY_ELIGIBILITY.rightToWork, status: "time_limited" as const } };

test("a graduate without the job title on the CV finds the job once we know what they want", () => {
  assert.equal(feedVerdict(GRADUATE, [], settings, [], NOW.getTime())(job).verdict, "Skip");
  const role = guessRole(GRADUATE);
  assert.equal(role, "software");
  const wanted = searchRoles(null, null, { targetRoles: rolesToSave([role!]) });
  assert.equal(feedVerdict(GRADUATE, wanted.roles, settings, [], NOW.getTime(), [], wanted.only)(job).verdict, "Apply");
});

test("what they say they want beats what they have done, and a weak hint is not a guess", () => {
  assert.equal(guessRole("Lee Lane\n\nPROFILE\nSeeking a data analyst role.\n\nEXPERIENCE\nSoftware Engineer | Acme | 2020 - 2024\n• Built APIs in Java"), "data-analyst");
  assert.equal(guessRole(ENGINEER), "software");
  assert.equal(guessRole("Sam Moor\n\nEXPERIENCE\nRegistered Nurse | City Hospital | 2019 - 2024\n• Cared for patients"), null);
  assert.equal(guessRole("Kim Park\n\nSKILLS\nExcel, Java"), null);
  assert.equal(guessRole("  "), null);
});

test("years count only this kind of work, and jobs in the same months count once", () => {
  // Jan 2022 to Aug 2025 is 43 months. The bar work is not counted.
  assert.equal(yearsInRole(ENGINEER, ["software"], NOW), 3);
  assert.equal(yearsInRole(ENGINEER, ["ai"], NOW), 3);
  assert.equal(yearsInRole(ENGINEER, ["marketing"], NOW), 0);
  assert.equal(yearsInRole(GRADUATE, ["software"], NOW), 0);
  assert.equal(yearsInRole("Jo Lee\n\nEDUCATION\nBSc Computing, 2022 - 2025", ["software"], NOW), 0);
  assert.equal(yearsInRole(ENGINEER.replace("Aug 2025", "Present"), ["software"], NOW), 4);
  // A work section we cannot read is a question for the user, never a zero.
  assert.equal(yearsInRole("Jo Lee\n\nWORK EXPERIENCE\n", ["software"], NOW), null);
});

test("years are never rounded up, whatever the CV leaves open", () => {
  const years = (dates: string) => yearsInRole(`Jo Lee\n\nEXPERIENCE\nSoftware Engineer | Acme | ${dates}\n• Built APIs`, ["software"], NOW);
  assert.equal(years("Jul 2023 - Jul 2025"), 2);
  assert.equal(years("Jul 2023 - Jun 2025"), 1);
  assert.equal(years("Jan 2024 - Present"), 2);
  assert.equal(years("2019 - 2021"), 2);
  assert.equal(years("2024 - Present"), 2);
  assert.equal(years("2025 - Present"), 1);
  assert.equal(years("03/2022 - 03/2023"), 1);
  assert.equal(years("Jan 2030 - Present"), 0);
  // Internships and study placements are not years of experience.
  assert.equal(yearsInRole(ENGINEER.replace("Junior Web Developer |", "Web Developer Intern |"), ["software"], NOW), 2);
  assert.equal(yearsInRole(ENGINEER.replace("Junior Web Developer |", "Web Developer (Industrial Placement) |"), ["software"], NOW), 2);
});

test("a choice is saved as job titles and read back as the same choice", () => {
  const own = ownRole("  Civil,  engineer\n");
  assert.equal(roleLabel(own), "Civil engineer");
  assert.equal(ownRole(" , "), "");
  const chosen = ["ai", own];
  const titles = rolesToSave(chosen);
  assert.deepEqual(titles, ["Machine Learning Engineer", "AI Engineer", "Civil engineer"]);
  assert.deepEqual(savedChoices({ targetRoles: titles }), chosen);
  assert.equal(roleSearch(own), "Civil engineer");
  for (const { id, label } of ROLE_CHOICES) {
    assert.deepEqual(savedChoices({ targetRoles: rolesToSave([id]) }), [id]);
    assert.ok(roleSearch(id) && roleLabel(id) === label);
  }
  for (const bad of [null, undefined, {}, { targetRoles: 4 }, { targetRoles: [null, 3, ""] }]) assert.deepEqual(savedChoices(bad), []);
  assert.equal(rolesToSave(ROLE_CHOICES.map((role) => role.id)).length, rolesToSave(ROLE_CHOICES.slice(0, MAX_ROLES).map((role) => role.id)).length);
});

test("once a job is chosen, the titles on the CV no longer decide", () => {
  assert.deepEqual(searchRoles(null, "Backend Engineer", null), { roles: ["Backend Engineer"], only: false });
  assert.deepEqual(searchRoles(null, "Backend Engineer", { targetRoles: ["Data Analyst"] }), { roles: ["Data Analyst"], only: true });
  assert.equal(feedEvidence(ENGINEER, []).hasRole("Software Engineer"), true);
  const only = feedEvidence(ENGINEER, ["Data Analyst"], true);
  assert.equal(only.hasRole("Software Engineer"), false);
  assert.equal(only.hasRole("Data Analyst"), true);
});

test("setup ends at the job they came with, or at their jobs", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  assert.equal(afterSetup(storage), "/jobs?welcome=1");
  rememberPendingJob("https://jobs.example.test/1", storage);
  assert.equal(afterSetup(storage), "/app?welcome=1");
  // Looking does not use the job up: Tailor still has to read it.
  assert.equal(afterSetup(storage), "/app?welcome=1");
  assert.equal(afterSetup({ getItem() { throw Error("blocked"); } }), "/jobs?welcome=1");
});

test("the picker stops at three and keeps a typed job on the list", () => {
  const own = ownRole("Civil engineer");
  const html = renderToStaticMarkup(createElement(RolePicker, { roles: ["software", "ai", own], onChange() {} }));
  assert.equal((html.match(/checked=""/g) ?? []).length, 3);
  assert.match(html, /Civil engineer/);
  assert.match(html, /Three is the most/);
  assert.equal((html.match(/type="checkbox"[^>]*disabled/g) ?? []).length + (html.match(/disabled=""[^>]*type="checkbox"/g) ?? []).length, ROLE_CHOICES.length - 2);
});

test("a line of programming languages does not end the skills section", () => {
  const cv = (line: string) => `Sam Example\n\nSKILLS\n${line}\nFrameworks: React, Node.js, Flask\nTools: Docker, PostgreSQL\n\nEDUCATION\nBSc Computing`;
  const advert = "You will use Python, TypeScript, React, Flask and Docker.";
  assert.equal(feedEvidence(cv("Languages: Python, TypeScript, SQL"), ["Software Engineer"], true)("Software Engineer", advert), 5);
  // Spoken languages are not skills to match on, and do not hide the lines after them either.
  assert.equal(feedEvidence(cv("Languages: English, Hindi"), ["Software Engineer"], true)("Software Engineer", advert + " English and Hindi help."), 3);
  // A section of its own still ends the skills.
  assert.equal(feedEvidence("Sam Example\n\nSKILLS\nReact, Flask, Docker\n\nLANGUAGES\nEnglish, Hindi", ["Software Engineer"], true)("Software Engineer", advert + " English and Hindi help."), 3);
});
