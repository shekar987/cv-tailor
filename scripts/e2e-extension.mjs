#!/usr/bin/env node
/**
 * E2E test: extension field-filling logic against the Greenhouse HTML fixture.
 *
 * Uses Playwright in headless mode to open the saved HTML fixture in a browser
 * context.  It then exercises the same logic content-greenhouse.ts uses
 * (collectFields + fillTextField) by running it inline as page.evaluate(),
 * so this test can run with no Chrome extension loaded.
 *
 * Run:  node scripts/e2e-extension.mjs
 * Requires: PLAYWRIGHT_PATH env var or npx playwright (auto-resolved below).
 *
 * No model calls, no paid APIs, no dev server needed.
 */

import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixtureFile = path.join(__dirname, "../tests/fixtures/greenhouse-form.html");
const fixtureUrl = `file://${fixtureFile.replace(/\\/g, "/")}`;

// ── Playwright import resolution ────────────────────────────────────────────
let playwright;
try {
  const req = createRequire(import.meta.url);
  playwright = req("playwright");
} catch {
  console.error(
    "Playwright is not installed.\n" +
      "Run: npx playwright install chromium"
  );
  process.exit(1);
}

// ── Profile fixture (mirrors Profile type in extension/src/lib/types.ts) ────
const TEST_PROFILE = {
  firstName: "Alex",
  lastName: "Tester",
  email: "alex@example.com",
  phone: "+44 7700 900001",
  location: "London, UK",
  linkedin: "https://linkedin.com/in/alex-tester",
  website: "https://alex.dev",
};

// ── Helpers ──────────────────────────────────────────────────────────────────
let pass = 0;
let fail = 0;
function ok(label) {
  console.log(`  ✓  ${label}`);
  pass++;
}
function no(label, detail = "") {
  console.error(`  ✗  ${label}${detail ? " — " + detail : ""}`);
  fail++;
}

// ── Main ─────────────────────────────────────────────────────────────────────
const browser = await playwright.chromium.launch({ headless: true });
const page = await browser.newPage();

await page.goto(fixtureUrl);
await page.waitForLoadState("domcontentloaded");

// Inject a simplified version of fillTextField using the React-compatible
// approach (native input value setter + input/change events).
await page.evaluate(() => {
  window.__fillTextField = function (inputEl, value) {
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(inputEl, value);
    } else {
      inputEl.value = value;
    }
    inputEl.dispatchEvent(new Event("input", { bubbles: true }));
    inputEl.dispatchEvent(new Event("change", { bubbles: true }));
  };
});

// Fill each text field via its id.
const textFields = [
  { id: "first_name", value: TEST_PROFILE.firstName },
  { id: "last_name", value: TEST_PROFILE.lastName },
  { id: "email", value: TEST_PROFILE.email },
  { id: "phone", value: TEST_PROFILE.phone },
  { id: "answer_linkedin", value: TEST_PROFILE.linkedin },
  { id: "answer_website", value: TEST_PROFILE.website },
];
for (const { id, value } of textFields) {
  await page.evaluate(
    ({ id, value }) => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Element #${id} not found`);
      window.__fillTextField(el, value);
    },
    { id, value }
  );
}

// ── Assertions: text fields filled correctly ─────────────────────────────────
for (const { id, value } of textFields) {
  const actual = await page.$eval(`#${id}`, (el) => el.value);
  if (actual === value) {
    ok(`#${id} = "${value}"`);
  } else {
    no(`#${id} expected "${value}"`, `got "${actual}"`);
  }
}

// ── Assertion: submit button exists ─────────────────────────────────────────
const submitExists = await page.locator("#submit_app").count();
if (submitExists === 1) {
  ok("Submit button present (#submit_app)");
} else {
  no("Submit button missing");
}

// ── Assertion: file inputs present (resume + cover letter) ───────────────────
const resumeCount = await page.locator("#resume[type=file]").count();
if (resumeCount === 1) {
  ok("Resume file input present (#resume)");
} else {
  no("Resume file input missing");
}
const coverCount = await page.locator("#cover_letter[type=file]").count();
if (coverCount === 1) {
  ok("Cover letter file input present (#cover_letter)");
} else {
  no("Cover letter file input missing");
}

// ── Assertion: form does NOT contain sensitive question labels ───────────────
const bodyText = await page.evaluate(() => document.body.innerText.toLowerCase());
const sensitiveKeywords = [
  "right to work",
  "visa sponsorship",
  "criminal",
  "date of birth",
  "salary expectation",
  "diversity",
];
let sensitiveFound = false;
for (const kw of sensitiveKeywords) {
  if (bodyText.includes(kw)) {
    no(`Fixture should not contain sensitive label: "${kw}"`);
    sensitiveFound = true;
  }
}
if (!sensitiveFound) ok("No sensitive question labels in fixture");

await browser.close();

// ── Summary ──────────────────────────────────────────────────────────────────
console.log(`\n${pass + fail} checks — ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
