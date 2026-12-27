// JH-116 (27 Dec 2026): a graduate with projects and a shop job saw no jobs, because the
// matching knew a role only from job titles already on the CV.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { guessRole, MAX_ROLES, ownRole, ROLE_CHOICES, roleLabel, roleSearch, rolesToSave, savedChoices, withTyped } from "../src/lib/targetRole.ts";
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


const cv = (work: string, about = "") => `Jo Lee\nLondon\n\nPROFILE\n${about}\n\nEXPERIENCE\n${work}\n`;

test("what they say they want comes first, then the title of their latest job", () => {
  assert.equal(guessRole(cv("Software Engineer | Acme | Jan 2020 - Jan 2024\n• Built APIs in Java", "Seeking a data analyst role.")), "data-analyst");
  assert.equal(guessRole(cv("Data Analyst | Acme | Jan 2020 - Jan 2024\n• SQL", "Data analyst looking for a software engineer role.")), "software");
  for (const title of ["Software Engineer", "Senior Software Engineer", "Software Engineer II", "Full Stack Developer (Contract)", "Junior Web Developer", "Java Developer"])
    assert.equal(guessRole(cv(`${title} | Acme | Jan 2020 - Present\n• Built APIs`)), "software", title);
  assert.equal(guessRole(cv("Marketing Manager | Acme | Jan 2018 - Present\n• Ran campaigns")), "marketing");
  assert.equal(guessRole("  "), null);
});

test("nothing is guessed from a tool, an employer's name or another trade", () => {
  for (const [work, about] of [
    ["Registered Nurse | City Hospital | Jan 2019 - Jan 2024\n• Cared for patients", ""],
    ["Senior Accountant | Hale & Co | Jan 2014 - Present\n• Excel, Power BI and Tableau dashboards", "ACA-qualified accountant and Durham graduate."],
    ["UX Designer | Studio | Jan 2016 - Present\n• HTML, JavaScript, React and Vue prototypes", "Design graduate."],
    ["Mobile Engineer | Otis Lifts | Jan 2016 - Present\n• Repaired lifts", ""],
    ["PA to the Marketing Manager | Acme | Jan 2016 - Present\n• Diary", ""],
    ["Store Manager | Corner Shop | Jan 2018 - Present\n• Beat the sales target by 15% through local marketing", ""],
    ["Software Sales Executive | Acme | Jan 2019 - Present\n• Worked with marketing to target new accounts", ""],
    ["Receptionist | Bright Marketing Agency | Jan 2016 - Present\n• Answered calls", ""],
    ["Recruitment Consultant, Software Engineer desk | Hays | Jan 2016 - Present\n• Filled roles", ""],
    ["Project Manager | Acme | Jan 2016 - Present\n• Delivery", "Project manager seeking a delivery role at a web development company."],
    ["Restaurant Manager | Bistro | Jan 2020 - Present\n• Ran the floor", "Not looking for software engineer roles."],
    ["Office Manager | Hays | Jan 2020 - Present\n• Ran the desk", "Looking for a role in software engineer recruitment."],
    ["Web Developer | Old Co | Jan 2010 - Jan 2012\n• Built sites\nRestaurant Manager | Bistro | Jan 2013 - Present\n• Ran the floor", ""],
  ]) assert.equal(guessRole(cv(work, about)), null, work);
});

test("a choice is saved as job titles and read back as the same choice", () => {
  const own = ownRole("  Civil,  engineer\n");
  assert.equal(roleLabel(own), "Civil engineer");
  assert.equal(ownRole(" , "), "");
  assert.equal(roleLabel(ownRole("HR")), "HR");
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

test("a job typed but not added is still saved, and the picker stops at three", () => {
  assert.deepEqual(withTyped(["software"], " QA "), ["software", ownRole("QA")]);
  assert.deepEqual(withTyped(["software"], "x"), ["software"]);
  assert.deepEqual(withTyped(["software", "ai", "cloud"], "QA"), ["software", "ai", "cloud"]);
  const own = ownRole("Civil engineer");
  const html = renderToStaticMarkup(createElement(RolePicker, { roles: ["software", "ai", own], typed: "", onChange() {}, onTyped() {} }));
  assert.equal((html.match(/checked=""/g) ?? []).length, 3);
  assert.match(html, /Civil engineer/);
  assert.match(html, /Three is the most/);
});

test("a line of programming languages does not end the skills section", () => {
  const skillsCv = (line: string) => `Sam Example\n\nSKILLS\n${line}\nFrameworks: React, Node.js, Flask\nTools: Docker, PostgreSQL\n\nEDUCATION\nBSc Computing`;
  const advert = "You will use Python, TypeScript, React, Flask and Docker.";
  assert.equal(feedEvidence(skillsCv("Languages: Python, TypeScript, SQL"), ["Software Engineer"], true)("Software Engineer", advert), 5);
  // Spoken languages end the section, as before: they are not skills to match on.
  assert.equal(feedEvidence(skillsCv("React, Flask, Docker\\nLanguages: English, French").replace("\\n", "\n"), ["Software Engineer"], true)("Software Engineer", advert + " English and French help."), 3);
  // A section of its own still ends the skills.
  assert.equal(feedEvidence("Sam Example\n\nSKILLS\nReact, Flask, Docker\n\nLANGUAGES\nEnglish, Hindi", ["Software Engineer"], true)("Software Engineer", advert + " English and Hindi help."), 3);
});

test("a chosen job never costs a marketer the adverts their own title matched", () => {
  const { hasRole } = feedEvidence("", rolesToSave(["marketing"]), true);
  for (const title of ["Marketing Executive", "Senior Marketing Manager", "Digital Marketing Executive", "Junior Marketing Assistant"]) assert.ok(hasRole(title), title);
  for (const title of ["Product Marketing Manager", "Marketing Data Analyst", "Sales Executive"]) assert.ok(!hasRole(title), title);
});
