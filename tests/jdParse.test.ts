// What lib/jd/rules reads from an advert.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  extractSalary,
  extractYears,
  extractPostedDate,
  extractFixedStart,
  extractCoreLanguages,
  extractContractType,
  splitSections,
  runRules,
} from "../src/lib/jd/rules.ts";

const __dir = dirname(fileURLToPath(import.meta.url));
const fixturesDir = resolve(__dir, "../fixtures/jds");

// ── Salary regex ──────────────────────────────────────────────────────────────

describe("extractSalary", () => {
  test("£38,000–£45,000 annual", () => {
    const s = extractSalary("Salary: £38,000 – £45,000 per annum");
    assert.ok(s);
    assert.equal(s!.min, 38000);
    assert.equal(s!.max, 45000);
    assert.equal(s!.currency, "GBP");
    assert.equal(s!.period, "annual");
  });

  test("£40k–£50k shorthand", () => {
    const s = extractSalary("We offer £40k–£50k depending on experience.");
    assert.ok(s);
    assert.equal(s!.min, 40000);
  });

  test("£32k below floor detected by runRules", () => {
    const jd = `Junior Developer\nSalary: £32,000 per annum\n\nRequirements:\n- Python`;
    const r = runRules(jd, { salaryFloor: 35_000 });
    const codes = r.red_flags.map((f) => f.code);
    assert.ok(codes.includes("SALARY_BELOW_FLOOR"), `expected SALARY_BELOW_FLOOR in ${codes}`);
  });

  test("£500 per day detected as daily", () => {
    const s = extractSalary("Day rate: £500 per day, inside IR35");
    assert.ok(s);
    assert.equal(s!.period, "daily");
  });

  test("numbers that are not pay never become a salary", () => {
    for (const text of ["We work with the FTSE 200. Competitive salary and 41 days of leave.", "Salary reviewed yearly. 401(k) matching.",
      "A weekly lunch stipend of $75/£75 and a $500 home office stipend. Competitive package.", "We raised $140M. Great compensation.",
      "24 countries, 202 people, annual bonus and a fair salary."]) {
      assert.ok(!runRules("Junior Developer\n" + text).red_flags.some((f) => f.code === "SALARY_BELOW_FLOOR"), text);
    }
  });

  test("the ways UK adverts write a range", () => {
    const read = (text: string) => { const s = extractSalary(text); return s && [s.min, s.max]; };
    for (const text of ["Salary: £28-32k", "Salary £28 - 32k DOE", "Competitive (£28-32k)", "Pay: 28k-32k"]) assert.deepEqual(read(text), [28000, 32000], text);
    assert.deepEqual(read("Salary: 30,000 GBP"), [30000, null]);
    assert.deepEqual(read("£30,000 per annum plus £5,000 bonus"), [30000, null]);
    assert.deepEqual(read("Salary: £33,882 rising to £38,784"), [33882, 38784]);
    assert.equal(read("We manage £30,000 grants. Competitive salary."), null);
  });

  test("the top of a range decides, and only in pounds", () => {
    const low = (pay: string) => runRules("Junior Developer\nSalary: " + pay, { salaryFloor: 35_000 }).red_flags.some((f) => f.code === "SALARY_BELOW_FLOOR");
    assert.equal(low("£30,000 – £34,000 per annum"), true);
    assert.equal(low("£30,000 – £40,000 per annum"), false);
    assert.equal(low("£30k-34k"), true);
    assert.equal(low("$30,000 per year"), false);
    assert.equal(low("£2,500 per month"), false);
  });

  test("no salary text returns null", () => {
    assert.equal(extractSalary("Come join our team. Great benefits."), null);
  });
});

// ── Years regex ───────────────────────────────────────────────────────────────

describe("extractYears", () => {
  test("3-5 years' experience", () => {
    const y = extractYears("Requirements:\n- 3-5 years of experience in backend development");
    assert.ok(y);
    assert.equal(y!.min, 3);
  });

  test("5+ years triggers hard flag", () => {
    const y = extractYears("You will have 5+ years of commercial software engineering experience.");
    assert.ok(y);
    assert.equal(y!.min, 5);
  });

  test("'at least 2 years' returns 2", () => {
    const y = extractYears("Essential: at least 2 years of relevant experience.");
    assert.ok(y);
    assert.equal(y!.min, 2);
  });

  test("does not match company age in years", () => {
    // "founded 10 years ago" should not trigger
    const y = extractYears("Founded 10 years ago, we build fintech products.");
    assert.equal(y, null);
  });
});

// ── Posted date / stale ───────────────────────────────────────────────────────

describe("extractPostedDate", () => {
  test("'Posted 72 days ago' → stale", () => {
    const p = extractPostedDate("Posted 72 days ago · 15 applicants");
    assert.ok(p);
    assert.ok(p!.daysOld >= 72);
  });

  test("'Posted 3 weeks ago' → 21 days", () => {
    const p = extractPostedDate("Posted 3 weeks ago");
    assert.ok(p);
    assert.equal(p!.daysOld, 21);
  });

  test("no date returns null", () => {
    assert.equal(extractPostedDate("Join our growing team today."), null);
  });
});

// ── Fixed start date ──────────────────────────────────────────────────────────

describe("extractFixedStart", () => {
  test("'September 2027 start'", () => {
    const s = extractFixedStart("Graduate placement — September 2027 start.");
    assert.ok(s);
    assert.ok(s!.toLowerCase().includes("september"));
  });

  test("'start date: September 2027'", () => {
    const s = extractFixedStart("Start date: September 2027");
    assert.ok(s);
  });

  test("no fixed start returns null", () => {
    assert.equal(extractFixedStart("Start as soon as possible, flexible."), null);
  });
});

// ── Core language detection ───────────────────────────────────────────────────

describe("extractCoreLanguages", () => {
  test("Java as core language in req section", () => {
    const lines = splitSections(
      "Requirements:\n- 3+ years of Java experience\n- Strong Java background required"
    );
    const [c] = extractCoreLanguages(lines);
    assert.ok(c);
    assert.match(c!.lang.toLowerCase(), /java/);
  });

  test("C# in requirements", () => {
    const lines = splitSections(
      "What you'll need:\n- Proficiency in C#\n- Experience with .NET framework"
    );
    const [c] = extractCoreLanguages(lines);
    assert.ok(c);
  });

  test("Python NOT in undefendable list", () => {
    const lines = splitSections("Requirements:\n- Strong Python skills");
    const [c] = extractCoreLanguages(lines);
    // Python is not in UNDEFENDABLE_CORE_LANGS, so should not trigger
    assert.equal(c, undefined);
  });
});

// ── Contract and seniority ────────────────────────────────────────────────────

describe("extractContractType", () => {
  test("fixed-term", () => {
    assert.equal(extractContractType("This is a 12-month fixed-term contract."), "fixed_term");
  });

  test("IR35 contractor", () => {
    assert.equal(extractContractType("Contract role, inside IR35, day rate £450."), "contract");
  });

  test("permanent", () => {
    assert.equal(extractContractType("This is a permanent role with great benefits."), "permanent");
  });
});

// ── 20-JD fixture integration ─────────────────────────────────────────────────

describe("20 fixture JDs", () => {
  const expected: Array<{ file: string; flags: string[] }> = JSON.parse(readFileSync(resolve(fixturesDir, "expected.json"), "utf-8"));
  for (const { file, flags } of expected) {
    test(`${file}: ${flags.join(", ") || "no flags"}`, () => {
      const found = new Set<string>(runRules(readFileSync(resolve(fixturesDir, file), "utf-8"), { salaryFloor: 35_000, staleDays: 60 }).red_flags.map((f) => f.code));
      for (const code of flags) assert.ok(found.has(code), `${file}: ${code} is missing. Got: ${[...found].join(", ")}`);
    });
  }
});
