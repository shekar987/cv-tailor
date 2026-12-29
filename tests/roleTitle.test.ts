// Unit tests: the exact role title must appear in the professional summary. node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coreTitle, titleInText, titleAsIdentity, taglineRoles } from "../src/lib/roleTitle.ts";

test("coreTitle strips qualifiers and keeps the title itself", () => {
  assert.equal(coreTitle("Software Engineer (AI/Backend)"), "Software Engineer");
  assert.equal(coreTitle("Forward Deployed Engineer - London"), "Forward Deployed Engineer");
  assert.equal(coreTitle("Applied AI Engineer | Seamflow"), "Applied AI Engineer");
  assert.equal(coreTitle("Senior Full Stack Developer (Java)"), "Senior Full Stack Developer");
  assert.equal(coreTitle("Fullstack Engineer (TypeScript / Python / AWS)"), "Fullstack Engineer");
  assert.equal(coreTitle(""), "");
  assert.equal(coreTitle(null), "");
});

test("titleInText: the two real gaps are caught, natural phrasings pass", () => {
  const missing = "Full-stack engineer with two years shipping Python/FastAPI services and React frontends.\nBuilt Jobhuntz, an LLM product, solo.\nAWS Certified AI Practitioner.";
  assert.equal(titleInText(missing, "Forward Deployed Engineer"), false);
  assert.equal(titleInText(missing, "Applied AI Engineer"), false);
  const present = "Full-stack engineer with two years shipping Python/FastAPI services, targeting a Forward Deployed Engineer role.\nBuilt Jobhuntz solo.\nAWS certified.";
  assert.equal(titleInText(present, "Forward Deployed Engineer"), true);
  assert.equal(titleInText("Applied AI Engineer with two years of production Python.", "Applied AI Engineer"), true);
  // Case, hyphens and punctuation don't matter; partial words do.
  assert.equal(titleInText("Seeking a forward-deployed engineer position.", "Forward Deployed Engineer"), true);
  assert.equal(titleInText("Seeking a Forward Deployed Engineering position.", "Forward Deployed Engineer"), false);
  assert.equal(titleInText("Backend engineer.", "Engineer"), true);
  assert.equal(titleInText("", "Engineer"), false);
  assert.equal(titleInText("Engineer", ""), false);
});

test("titleAsIdentity: a plain software title or one the candidate held opens the summary; a specialised or senior one never does", () => {
  const held = ["Research Assistant", "Full Stack Engineer", "Full Stack Development Intern"];
  assert.equal(titleAsIdentity("Software Developer – AI & Business Systems", held), true);
  assert.equal(titleAsIdentity("Junior Software Engineer", held), true);
  assert.equal(titleAsIdentity("Graduate Software Engineer", held), true);
  assert.equal(titleAsIdentity("Fullstack Engineer (TypeScript / Python / AWS)", held), true, "held, spelled differently");
  assert.equal(titleAsIdentity("Full Stack Developer", held), true, "developer and engineer read alike");
  assert.equal(titleAsIdentity("Product Engineer", held), false);
  assert.equal(titleAsIdentity("Forward Deployed Engineer", held), false);
  assert.equal(titleAsIdentity("Frontend Engineer", held), false);
  assert.equal(titleAsIdentity("Senior Software Engineer", held), false, "never claims seniority");
  assert.equal(titleAsIdentity("Lead Full Stack Engineer", held), false);
  assert.equal(titleAsIdentity("", held), false);
});

test("taglineRoles: the roles a tagline names, so Customize can warn on two", () => {
  assert.deepEqual(taglineRoles("Full Stack Engineer | AI Engineer"), ["Full Stack Engineer", "AI Engineer"]);
  assert.deepEqual(taglineRoles("Backend Developer / Data Scientist"), ["Backend Developer", "Data Scientist"]);
  assert.deepEqual(taglineRoles("Backend Engineer"), ["Backend Engineer"]);
  assert.deepEqual(taglineRoles("MSc Computer Science (in progress) · Python · 2 years' experience · Backend engineer"), ["Backend engineer"], "a headline's other parts are not roles");
  assert.deepEqual(taglineRoles(""), []);
  assert.deepEqual(taglineRoles(42), []);
});

test("identityTitle keeps only grades from held roles and refuses seniority", async () => {
  const { identityTitle, summaryIdentity } = await import("../src/lib/roleTitle.ts");
  assert.equal(summaryIdentity("Associate Software Engineer with 2 years", "Associate Software Engineer", "Software Engineer"), "Software Engineer with 2 years");
  for (const grade of ["Associate","Junior","Graduate","Entry Level","Mid-level","Intermediate","Trainee"]) {
    const title = grade + " Software Engineer";
    assert.equal(identityTitle(title, ["Software Engineer"]), "Software Engineer");
    assert.equal(identityTitle(title, [grade.toLowerCase()+" Software Developer"]), title);
  }
  assert.equal(identityTitle("Software Developer Graduate", ["Software Developer"]), "Software Developer");
  assert.equal(identityTitle("Graduate Data Analyst", ["Data Analyst"]), "Data Analyst");
  assert.equal(identityTitle("Graduate Data Analyst", ["Software Developer"]), null);
  for (const title of ["Senior Software Engineer", "Lead Software Developer", "Junior Lead Engineer", ""]) {
    assert.equal(identityTitle(title, [title]), null);
  }
});

test("generic software identity requires a software role in the work history", async () => {
  const { identityTitle } = await import("../src/lib/roleTitle.ts");
  for (const held of [[],["Staff Nurse"],["Marketing Assistant"],["Business Developer"],["Application Support Analyst"]]) {
    assert.equal(identityTitle("Junior Software Developer",held),null);
    assert.equal(identityTitle("Software Engineer",held),null);
  }
  for (const held of ["Backend Developer","Web Developer","Full Stack Engineer","Developer","Programmer","Mobile Engineer","Cloud Developer","Application Engineer","Front-end Engineer","Senior Software Engineer"]) {
    assert.equal(identityTitle("Junior Software Developer",[held]),"Software Developer",held);
  }
});

test("the letter gets the advertised core title without teams, locations or references", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("src/app/api/tailor/route.ts","utf8");
  assert.match(route,/const advertTitle = coreTitle\(rawTitle\)/);
  assert.match(route,/roleTitle: advertTitle \|\| "advertised"/);
  assert.equal(coreTitle("Software Engineer - Payments Platform (JR-0000129330)"),"Software Engineer");
  assert.equal(coreTitle("Python Software Developer, Algos (London, hybrid) REF035093"),"Python Software Developer");
  assert.equal(coreTitle("Associate Software Engineer"),"Associate Software Engineer");
});
