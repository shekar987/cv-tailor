// tests/fitGate.test.ts — AA-3: Fit gate before anything is queued.
// 12 fictional job texts, one per rule, all verified deterministically.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runFitGate } from "../src/lib/fitGate.ts";

// ── Helpers ───────────────────────────────────────────────────────────────────

function gate(jobText: string, ats = "greenhouse", existingApps: Array<{ company: string; date_applied: string }> = []) {
  return runFitGate({ jobText, ats, existingApps });
}

// ── 1. CAPTCHA ATS — Workday → skip ──────────────────────────────────────────

test("Workday ATS is a skip before the job text is even read", () => {
  const result = gate(
    "Software Engineer at Luminos Corp. Requirements: Python, teamwork.",
    "workday"
  );
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.length > 0, "should give a reason");
  assert.ok(result.reasons[0].toLowerCase().includes("workday"), result.reasons[0]);
});

// ── 2. Contract / day rate / IR35 → skip ──────────────────────────────────────

test("Contract or day-rate wording is a hard skip", () => {
  const jd = `
    Backend Engineer — Contract Role
    Meridian Consulting · London · £450/day rate
    Inside IR35. We are looking for a contractor to join for 6 months.
    Required: Node.js, TypeScript, PostgreSQL.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /contract|day.?rate|IR35/i.test(r)), JSON.stringify(result.reasons));
});

// ── 3. Security clearance → skip ──────────────────────────────────────────────

test("Security clearance requirement is a hard skip", () => {
  const jd = `
    Software Engineer — Secure Intelligence Group
    Location: Cheltenham, UK
    You must hold or be eligible for SC clearance before joining.
    Tech stack: Python, AWS, Terraform.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /security.?clearance|SC/i.test(r)), JSON.stringify(result.reasons));
});

// ── 4. Five years' UK residence → skip ────────────────────────────────────────

test("Five years' UK residence requirement is a hard skip", () => {
  const jd = `
    Junior Software Developer · Orion Defence Systems · Bristol
    Applicants must have been continuously resident in the United Kingdom
    for at least 5 years.
    Skills: Python, SQL, Git.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /5.*years|UK.*residen/i.test(r)), JSON.stringify(result.reasons));
});

// ── 5. No sponsorship ever → skip ─────────────────────────────────────────────

test("No sponsorship now or in the future is a hard skip", () => {
  const jd = `
    Full Stack Engineer — Apex Financial Technologies
    London / Hybrid
    We are unable to offer visa sponsorship now or in the future.
    Requirements: React, TypeScript, Node.js, AWS.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /sponsor/i.test(r)), JSON.stringify(result.reasons));
});

// ── 6. 3+ years required → skip ───────────────────────────────────────────────

test("Minimum 3+ years experience is a hard skip", () => {
  const jd = `
    Software Engineer — NovaTech Solutions
    Edinburgh (Hybrid)
    Requirements:
    - At least 3 years of professional software engineering experience.
    - Proficiency in Python and Django.
    - Experience with CI/CD pipelines.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /3.*year|years.*required/i.test(r)), JSON.stringify(result.reasons));
});

// ── 7. Undefendable core language (Java) → skip ───────────────────────────────

test("Java as the required core language is a hard skip", () => {
  const jd = `
    Software Engineer (Java) — Stellar Payments Ltd
    Manchester / Remote
    We are looking for someone to join our payments team.
    Requirements:
    - 2+ years of experience with Java (Spring Boot).
    - Experience with Kafka and PostgreSQL.
    Nice to have: Kotlin, AWS.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /Java|core language/i.test(r)), JSON.stringify(result.reasons));
});

// ── 8. Stale posting (>30 days) → skip ────────────────────────────────────────

test("Posting older than 30 days is a skip (not just stretch)", () => {
  const jd = `
    Graduate Software Engineer — Bright Futures Analytics
    London · Full-time
    Posted 45 days ago
    Requirements: Python, SQL, communication skills.
    Salary: £35,000 – £40,000 per year.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /stale|old|posting/i.test(r)), JSON.stringify(result.reasons));
});

// ── 9. 90-day duplicate → skip ────────────────────────────────────────────────

test("Same company applied to within 90 days is a skip", () => {
  const jd = `
    Junior Developer at Ellipse Analytics Ltd, we are growing
    London / Hybrid
    Join our growing engineering team.
    Requirements: JavaScript, React, PostgreSQL.
  `;
  const ninetyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const result = gate(jd, "greenhouse", [
    { company: "Ellipse Analytics", date_applied: ninetyDaysAgo },
  ]);
  assert.equal(result.verdict, "skip");
  assert.ok(result.reasons.some((r) => /applied|90 days|Ellipse/i.test(r)), JSON.stringify(result.reasons));
});

// ── 10. Fixed-term contract → stretch ─────────────────────────────────────────

test("Fixed-term contract is a stretch (not a hard skip)", () => {
  const jd = `
    Software Engineer — 12-month FTC — Cloudrise Ltd
    Remote
    This is a fixed-term contract covering a period of strategic growth.
    You will work on our Python microservices and AWS infrastructure.
    Salary: £45,000 pro-rata.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "stretch");
  assert.ok(result.reasons.some((r) => /fixed.?term|FTC/i.test(r)), JSON.stringify(result.reasons));
});

// ── 11. Mid/senior seniority signal → stretch ─────────────────────────────────

test("Explicit mid/senior seniority signal is a stretch", () => {
  const jd = `
    Mid-Level Software Engineer — Cascade Systems
    Bristol / Hybrid
    We are looking for a mid-level engineer with some prior professional experience.
    You should be comfortable working independently on complex features.
    Tech: Python, Django, PostgreSQL, AWS.
    Salary: £50,000 – £60,000.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "stretch");
  assert.ok(result.reasons.some((r) => /mid|senior|seniority/i.test(r)), JSON.stringify(result.reasons));
});

// ── 12. Clean posting → strong ────────────────────────────────────────────────

test("A clean graduate-friendly posting is a strong match", () => {
  const jd = `
    Graduate Software Engineer — Prism Digital Ltd
    London (Hybrid)
    Posted 10 days ago
    We welcome recent graduates and those in the first year of their career.
    No sponsorship restrictions — we support visa applications.
    Salary: £38,000 – £42,000 per year.
    Requirements:
    - Knowledge of Python or JavaScript.
    - Eagerness to learn and grow.
  `;
  const result = gate(jd);
  assert.equal(result.verdict, "strong");
  assert.equal(result.reasons.length, 0);
});

// ── Extra: empty job text with non-CAPTCHA ATS passes through ─────────────────

test("Empty job text with a non-CAPTCHA ATS gives strong (text not fetched yet)", () => {
  const result = gate("", "greenhouse");
  assert.equal(result.verdict, "strong");
  assert.equal(result.reasons.length, 0);
});

// ── Extra: 90-day duplicate outside the window is not a skip ─────────────────

test("Application older than 90 days does not trigger duplicate skip", () => {
  const jd = `
    Junior Developer at Ellipse Analytics Ltd, we are growing
    London / Hybrid
    Requirements: JavaScript, React, PostgreSQL.
  `;
  const ninetyOneDaysAgo = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString();
  const result = gate(jd, "greenhouse", [
    { company: "Ellipse Analytics", date_applied: ninetyOneDaysAgo },
  ]);
  // Should not skip on the duplicate rule; may still be strong/stretch based on JD content
  assert.ok(
    result.reasons.every((r) => !/applied|90 days/i.test(r)),
    "should not mention the 90-day rule: " + JSON.stringify(result.reasons)
  );
});
