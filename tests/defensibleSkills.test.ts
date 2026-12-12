// Defensible skills: implied map (TL-17A, 11 Dec 2026).
// Tests the ImpliedPair structure, the impliedSkills() function and the
// "still blocked" property: nothing invented may appear in `implies`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPLIED_PAIRS, impliedSkills, type ImpliedPair } from "../src/lib/defensibleSkills.ts";

// ── property: at least 40 pairs ─────────────────────────────────────────────
test("at least 40 implied pairs", () => {
  assert.ok(IMPLIED_PAIRS.length >= 40, `only ${IMPLIED_PAIRS.length} pairs — need ≥ 40`);
});

// ── property: no `g` flag on any signal ─────────────────────────────────────
test("no signal has the g flag (avoids lastIndex state)", () => {
  const bad = IMPLIED_PAIRS.filter((p: ImpliedPair) => p.signal.global);
  assert.deepEqual(bad.map((p: ImpliedPair) => p.signal.toString()), [], "g-flagged signals would have lastIndex bugs");
});

// ── still-blocked: no digit in any `implies` ────────────────────────────────
test("still blocked: no years-of-experience or version number in implies", () => {
  // "3 years of Kubernetes", "Python 3.11", "v2" etc. are invented facts.
  const bad = IMPLIED_PAIRS.filter((p: ImpliedPair) => /\d/.test(p.implies));
  assert.deepEqual(bad.map((p: ImpliedPair) => p.implies), [], "digits make a figure, which is an invented fact");
});

// ── still-blocked: no degree or certification words in `implies` ─────────────
test("still blocked: no degree or certification words in implies", () => {
  const degreeWords = /\b(bachelor|master|msc|bsc|phd|degree|diploma|certificate|certified|certification|cka|aws certified|google cloud|associate|professional)\b/i;
  const bad = IMPLIED_PAIRS.filter((p: ImpliedPair) => degreeWords.test(p.implies));
  assert.deepEqual(bad.map((p: ImpliedPair) => p.implies), [], "degrees and certs are invented qualifications");
});

// ── still-blocked: no job title words in `implies` ──────────────────────────
test("still blocked: no employer, job title or seniority words in implies", () => {
  const titleWords = /\b(engineer|developer|analyst|architect|manager|lead|senior|junior|graduate|intern|consultant|director|officer|specialist|coordinator)\b/i;
  const bad = IMPLIED_PAIRS.filter((p: ImpliedPair) => titleWords.test(p.implies));
  assert.deepEqual(bad.map((p: ImpliedPair) => p.implies), [], "job titles are invented roles");
});

// ── still-blocked: no years-of-experience phrasing in `implies` ─────────────
test("still blocked: no 'N years of' phrasing in implies", () => {
  const yearsPattern = /\d+\s+years?\b/i;
  const bad = IMPLIED_PAIRS.filter((p: ImpliedPair) => yearsPattern.test(p.implies));
  assert.deepEqual(bad.map((p: ImpliedPair) => p.implies), []);
});

// ── signal tests: key pairs match what they should ───────────────────────────
test("FastAPI in CV implies Python and REST APIs", () => {
  const cv = "Built REST endpoints in FastAPI, deployed on AWS.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("Python"), "FastAPI → Python");
  assert.ok(skills.includes("REST APIs"), "FastAPI → REST APIs");
});

test("PostgreSQL in CV implies SQL and relational databases", () => {
  const cv = "Used PostgreSQL for data persistence.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("SQL"), "PostgreSQL → SQL");
  assert.ok(skills.includes("relational databases"), "PostgreSQL → relational databases");
});

test("React in CV implies JavaScript, HTML, CSS", () => {
  const cv = "Built an analytics dashboard in React.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("JavaScript"), "React → JavaScript");
  assert.ok(skills.includes("HTML"), "React → HTML");
  assert.ok(skills.includes("CSS"), "React → CSS");
});

test("GitHub Actions in CV implies CI/CD and Git", () => {
  const cv = "Set up GitHub Actions pipeline for automated tests.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("CI/CD"), "GitHub Actions → CI/CD");
  assert.ok(skills.includes("Git"), "GitHub Actions → Git");
});

test("pytest in CV implies unit testing", () => {
  const cv = "Wrote 90 % test coverage with pytest.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("unit testing"), "pytest → unit testing");
});

test("Docker in CV implies containers but NOT Kubernetes", () => {
  const cv = "Containerised services using Docker and Docker Compose.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("containers"), "Docker → containers");
  assert.ok(!skills.includes("Kubernetes"), "Docker never implies Kubernetes");
});

test("AWS in CV implies cloud but not Azure or GCP", () => {
  const cv = "Deployed Lambda functions on AWS S3 and EC2.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("cloud"), "AWS → cloud");
  assert.ok(!skills.includes("Azure"), "AWS does not imply Azure");
  assert.ok(!skills.includes("GCP"), "AWS does not imply GCP");
});

test("TypeScript in CV implies JavaScript", () => {
  const cv = "Rewrote the frontend in TypeScript.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("JavaScript"), "TypeScript → JavaScript");
});

test("Spring Boot in CV implies Java", () => {
  const cv = "Built microservices with Spring Boot.";
  const skills = impliedSkills(cv);
  assert.ok(skills.includes("Java"), "Spring Boot → Java");
});

// ── one-directional invariants ───────────────────────────────────────────────
test("Python alone does NOT imply Django, FastAPI or Flask", () => {
  const cv = "Three years of Python data processing.";
  const skills = impliedSkills(cv);
  assert.ok(!skills.includes("Django"), "Python alone ≠ Django");
  assert.ok(!skills.includes("FastAPI"), "Python alone ≠ FastAPI");
  assert.ok(!skills.includes("Flask"), "Python alone ≠ Flask");
});

test("SQL alone does NOT imply PostgreSQL, MySQL or any named database", () => {
  const cv = "Experience with SQL queries and stored procedures.";
  const skills = impliedSkills(cv);
  assert.ok(!skills.includes("PostgreSQL"), "SQL alone ≠ PostgreSQL");
  assert.ok(!skills.includes("MySQL"), "SQL alone ≠ MySQL");
});

test("JavaScript alone does NOT imply React, Vue or Angular", () => {
  const cv = "Vanilla JavaScript for DOM manipulation.";
  const skills = impliedSkills(cv);
  assert.ok(!skills.includes("React"), "JavaScript ≠ React");
  assert.ok(!skills.includes("Vue"), "JavaScript ≠ Vue");
  assert.ok(!skills.includes("Angular"), "JavaScript ≠ Angular");
});

test("containers alone does NOT imply Kubernetes", () => {
  const cv = "Shipped containerised micro-services.";
  const skills = impliedSkills(cv);
  assert.ok(!skills.includes("Kubernetes"), "containers ≠ Kubernetes");
});

// ── MSc fixture (the chunk's key example) ───────────────────────────────────
const MSC_CV = `
Alex Student
Software Engineer

EXPERIENCE
Research Assistant | Example University | Oct 2024 – Present
• Built evaluation harness for retrieval models in Python
• REST endpoint integration with FastAPI

SKILLS
FastAPI, PostgreSQL, React

PROJECTS
Dissertation App | 2024
• Full-stack app: React frontend, FastAPI backend, PostgreSQL database
`;

// JD asks for: Python, SQL, Git, unit testing, Agile, Kubernetes
test("MSc fixture: FastAPI+PostgreSQL+React CV implies Python, SQL, REST APIs, JavaScript", () => {
  const skills = impliedSkills(MSC_CV);
  assert.ok(skills.includes("Python"), "FastAPI → Python");
  assert.ok(skills.includes("SQL"), "PostgreSQL → SQL");
  assert.ok(skills.includes("REST APIs"), "FastAPI → REST APIs");
  assert.ok(skills.includes("JavaScript"), "React → JavaScript");
});

test("MSc fixture: Kubernetes is NOT implied (not in CV, nothing implies it)", () => {
  const skills = impliedSkills(MSC_CV);
  assert.ok(!skills.includes("Kubernetes"), "Kubernetes must not appear — the CV never shows it");
});

test("MSc fixture: Git and unit testing NOT implied (no Git/CI tool, no test framework in CV)", () => {
  const skills = impliedSkills(MSC_CV);
  // The MSc CV has no GitHub/GitLab/GitLab CI/GitHub Actions mention, so Git is not implied
  // and no pytest/Jest etc., so unit testing is not implied
  assert.ok(!skills.includes("unit testing"), "no test framework in CV → no unit testing implied");
});

// ── neverSay filter ──────────────────────────────────────────────────────────
test("neverSay blocks a matching implied skill (case-insensitive)", () => {
  const cv = "Built with FastAPI and PostgreSQL.";
  const skills = impliedSkills(cv, ["python", "SQL"]);
  assert.ok(!skills.includes("Python"), "Python blocked by neverSay");
  assert.ok(!skills.includes("SQL"), "SQL blocked by neverSay");
  assert.ok(skills.includes("REST APIs"), "REST APIs not blocked");
  assert.ok(skills.includes("relational databases"), "relational databases not blocked");
});

test("neverSay with mixed-case entries still blocks correctly", () => {
  const cv = "React and TypeScript SPA.";
  const skills = impliedSkills(cv, ["JavaScript", "HTML"]);
  assert.ok(!skills.includes("JavaScript"), "JavaScript blocked (neverSay is case-insensitive)");
  assert.ok(!skills.includes("HTML"), "HTML blocked");
  assert.ok(skills.includes("CSS"), "CSS not blocked — React → CSS");
  // TypeScript is a signal in this CV, but its only implied value is JavaScript (blocked),
  // so it never appears as a result.
  assert.ok(!skills.includes("TypeScript"), "TypeScript is a signal, never an implied value here");
});

// ── deduplication ────────────────────────────────────────────────────────────
test("multiple signals that imply the same skill deduplicate correctly", () => {
  const cv = "FastAPI, Flask, and Django REST services on AWS.";
  const skills = impliedSkills(cv);
  const pythonCount = skills.filter((s) => s === "Python").length;
  assert.equal(pythonCount, 1, "Python appears exactly once despite FastAPI + Flask + Django");
  const restCount = skills.filter((s) => s === "REST APIs").length;
  assert.equal(restCount, 1, "REST APIs appears exactly once");
});

test("two database signals deduplicate SQL", () => {
  const cv = "PostgreSQL for OLTP and MySQL for reporting.";
  const skills = impliedSkills(cv);
  const sqlCount = skills.filter((s) => s === "SQL").length;
  assert.equal(sqlCount, 1, "SQL appears once");
});

// ── empty / edge cases ───────────────────────────────────────────────────────
test("empty CV returns empty array", () => {
  assert.deepEqual(impliedSkills(""), []);
});

test("CV with no matching signals returns empty array", () => {
  const cv = "Managed spreadsheets and wrote documentation.";
  assert.deepEqual(impliedSkills(cv), []);
});

test("neverSay=undefined is the same as no filter", () => {
  const cv = "Built with FastAPI.";
  assert.deepEqual(impliedSkills(cv), impliedSkills(cv, undefined));
});
