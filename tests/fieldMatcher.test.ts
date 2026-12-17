// Unit tests for the extension's label→field matcher (30 real Greenhouse label variants).
// No DOM, no browser API — pure logic.

import { test } from "node:test";
import assert from "node:assert/strict";
import { matchFieldLabel, isKnownLabel } from "../extension/src/lib/fieldMatcher.ts";

function assertKey(label: string, expectedKey: string) {
  const result = matchFieldLabel(label);
  assert.equal(
    result.key,
    expectedKey,
    `Label "${label}" → expected "${expectedKey}", got "${result.key}"`
  );
}

// ── First name (5 variants) ────────────────────────────────────────────────
test("first name exact", () => assertKey("First Name", "first_name"));
test("first name short", () => assertKey("First", "first_name"));
test("first name given", () => assertKey("Given Name", "first_name"));
test("first name forename", () => assertKey("Forename", "first_name"));
test("first name with asterisk", () => assertKey("First Name *", "first_name"));

// ── Last name (5 variants) ─────────────────────────────────────────────────
test("last name exact", () => assertKey("Last Name", "last_name"));
test("last name short", () => assertKey("Last", "last_name"));
test("last name surname", () => assertKey("Surname", "last_name"));
test("last name family", () => assertKey("Family Name", "last_name"));
test("last name with asterisk", () => assertKey("Last Name *", "last_name"));

// ── Email (3 variants) ────────────────────────────────────────────────────
test("email exact", () => assertKey("Email", "email"));
test("email address", () => assertKey("Email Address", "email"));
test("email e-mail dash", () => assertKey("E-Mail", "email"));

// ── Phone (4 variants) ────────────────────────────────────────────────────
test("phone exact", () => assertKey("Phone", "phone"));
test("phone number", () => assertKey("Phone Number", "phone"));
test("phone mobile", () => assertKey("Mobile Number", "phone"));
test("phone contact", () => assertKey("Contact Number", "phone"));

// ── Resume / CV (4 variants) ──────────────────────────────────────────────
test("resume exact", () => assertKey("Resume", "resume"));
test("resume upload", () => assertKey("Upload Resume", "resume"));
test("cv short", () => assertKey("CV", "resume"));
test("cv curriculum", () => assertKey("Curriculum Vitae", "resume"));

// ── Location (3 variants) ─────────────────────────────────────────────────
test("location exact", () => assertKey("Location", "location"));
test("location city", () => assertKey("City", "location"));
test("location current", () => assertKey("Current Location", "location"));

// ── LinkedIn (2 variants) ─────────────────────────────────────────────────
test("linkedin exact", () => assertKey("LinkedIn", "linkedin"));
test("linkedin profile url", () => assertKey("LinkedIn Profile URL", "linkedin"));

// ── Cover letter (2 variants) ─────────────────────────────────────────────
test("cover letter exact", () => assertKey("Cover Letter", "cover_letter"));
test("cover letter upload", () => assertKey("Upload Cover Letter", "cover_letter"));

// ── Website / Portfolio (2 variants) ─────────────────────────────────────
test("website exact", () => assertKey("Website", "website"));
test("portfolio url", () => assertKey("Portfolio URL", "portfolio"));

// ── isKnownLabel helper ───────────────────────────────────────────────────
test("isKnownLabel true for phone", () => {
  assert.equal(isKnownLabel("Phone Number"), true);
});
test("isKnownLabel false for gibberish", () => {
  assert.equal(isKnownLabel("Xyzzy frobble"), false);
});
test("isKnownLabel false for empty string", () => {
  assert.equal(isKnownLabel(""), false);
});
