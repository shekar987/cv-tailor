// POST /api/applications/log's rules (Chunk 22, 12 Nov 2026): the form, the strict
// 90-day duplicate, source, force, the fingerprint; and the cover letter's place in the
// bucket. The route itself on the real database is scripts/smoke-fast-tracker.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CV_AB_TAG_HINT, CV_AB_TAG_INVALID_MESSAGE, LOG_DUPLICATE_DAYS, checkCvAbTag, duplicateMessage, findRecentDuplicate, logFormFingerprint, readForce, readLogForm, readLogSource, windowRowsFilter, windowStart, type FormEntry, type LoggedRow,
} from "../src/lib/applicationLog.ts";
import { displayFileName, ownsPath, readSentDoc, sentCvPath } from "../src/lib/sentCv.ts";

const file = (name: string, sha = "f".repeat(64)) => ({ name, size: 1234, sha256: sha });

test("the form: known text fields, cv and cover_letter as files, nothing else", () => {
  const ok = readLogForm([
    { name: "company_name", value: "Sage" },
    { name: "role", value: "Graduate Engineer" },
    { name: "status", value: "Ready to submit" },
    { name: "cv", file: file("cv.pdf") },
    { name: "cover_letter", file: file("letter.docx") },
  ]);
  assert.deepEqual(ok, { body: { company_name: "Sage", role: "Graduate Engineer", status: "Ready to submit" }, files: ["cv", "cover_letter"] });
  const bad: FormEntry[][] = [
    [{ name: "company", value: "Sage" }],
    [{ name: "cv", value: "not a file" }],
    [{ name: "resume", file: file("cv.pdf") }],
    [{ name: "role", value: "A" }, { name: "role", value: "B" }],
  ];
  for (const entries of bad) assert.ok("error" in readLogForm(entries), JSON.stringify(entries));
});

test("the form accepts cv_reference and allow_untagged", () => {
  const ok = readLogForm([
    { name: "company_name", value: "Sage" },
    { name: "cv_reference", value: "Alex_Morgan_CV.pdf | AB:A" },
    { name: "allow_untagged", value: "1" },
  ]);
  assert.deepEqual(ok, {
    body: { company_name: "Sage", cv_reference: "Alex_Morgan_CV.pdf | AB:A", allow_untagged: "1" },
    files: [],
  });
});

const TAG = "Alex_Morgan_CV.pdf | AB:A";
const manual = { source: "manual" as const, role: "Graduate Engineer" };

test("cv_reference: a valid A/B tag is stored", () => {
  assert.deepEqual(checkCvAbTag({ ...manual, cvReference: `  ${TAG}  ` }), { ok: true, cvReference: TAG });
  assert.equal(checkCvAbTag({ ...manual, cvReference: "notes.docx | AB:B" }).ok, true);
  assert.equal(checkCvAbTag({ ...manual, cvReference: "AB:Z" }).ok, true);
  assert.equal(checkCvAbTag({ ...manual, cvReference: "x.pdf|AB:A" }).ok, true);
  // A second letter without a hyphen is not a variant code. A lower-case "ab:" is still not a tag.
  assert.deepEqual(checkCvAbTag({ ...manual, cvReference: "file.pdf | AB:AB" }), {
    ok: false,
    error: "cv_ab_tag_invalid",
    hint: CV_AB_TAG_INVALID_MESSAGE,
    message: CV_AB_TAG_INVALID_MESSAGE,
  });
  assert.deepEqual(checkCvAbTag({ ...manual, cvReference: "file.pdf | ab:a" }), {
    ok: false,
    error: "cv_ab_tag_required",
    hint: CV_AB_TAG_HINT,
  });
});

test("cv_reference: a variant code at the end is stored", () => {
  for (const cvReference of ["x.pdf | AB:A", "x.pdf | AB:E", "x.pdf | AB:B-2", "x.pdf|AB:E", "AB:B-123456", "notes.docx | AB:B-ABC123"]) {
    assert.deepEqual(checkCvAbTag({ ...manual, cvReference: `  ${cvReference}  ` }), { ok: true, cvReference }, cvReference);
  }
});

test("cv_reference: a filename or a non-variant after AB: is refused", () => {
  assert.match(CV_AB_TAG_INVALID_MESSAGE, /<file>\.pdf \| AB:A/);
  assert.match(CV_AB_TAG_INVALID_MESSAGE, /AB:E/);
  assert.match(CV_AB_TAG_INVALID_MESSAGE, /AB:B-2/);
  for (const cvReference of [
    "AB:soma_shekar_Hash_CV.pdf",
    "x.pdf | AB:a",
    "x.pdf | AB:",
    "x.pdf | AB:CV.pdf",
    "x.pdf | AB:B-1234567",
    "x.pdf | AB:B_2",
  ]) {
    assert.deepEqual(
      checkCvAbTag({ ...manual, cvReference }),
      { ok: false, error: "cv_ab_tag_invalid", hint: CV_AB_TAG_INVALID_MESSAGE, message: CV_AB_TAG_INVALID_MESSAGE },
      cvReference
    );
  }
  // allow_untagged saves a missing tag. A filename after AB: is still refused.
  const forced = checkCvAbTag({ ...manual, cvReference: "AB:soma_shekar_Hash_CV.pdf", allowUntagged: "1" });
  assert.deepEqual(forced, {
    ok: false,
    error: "cv_ab_tag_invalid",
    hint: CV_AB_TAG_INVALID_MESSAGE,
    message: CV_AB_TAG_INVALID_MESSAGE,
  });
});

test("cv_reference: missing or with no A/B letter is refused", () => {
  for (const cvReference of [undefined, null, "", "   ", "Alex_Morgan_CV.pdf"]) {
    const result = checkCvAbTag({ ...manual, cvReference });
    assert.deepEqual(result, { ok: false, error: "cv_ab_tag_required", hint: CV_AB_TAG_HINT });
  }
  assert.equal(CV_AB_TAG_HINT, "cv_reference must look like '<file>.pdf | AB:A'");
});

test("cv_reference: a cold email is exempt", () => {
  assert.deepEqual(checkCvAbTag({ source: "cold-email", role: "Engineer", cvReference: undefined }), { ok: true, cvReference: null });
  assert.deepEqual(checkCvAbTag({ source: "cold_email", role: "Engineer", cvReference: "  " }), { ok: true, cvReference: null });
  // A hand-logged title, whatever the source. The tag is not required; a value sent is kept.
  assert.deepEqual(
    checkCvAbTag({ source: "manual", role: "Cold email — Acme", cvReference: undefined }),
    { ok: true, cvReference: null }
  );
  const kept = checkCvAbTag({ source: "manual", role: "cold-email to Acme", cvReference: "plain.pdf" });
  assert.equal(kept.ok && kept.cvReference, "plain.pdf");
  assert.equal("warning" in checkCvAbTag({ source: "cold-email", role: "Engineer", allowUntagged: "1" }), false);
  // A filename where a variant would go is stored as sent. Cold email is not part of the check.
  const filename = "AB:soma_shekar_Hash_CV.pdf";
  assert.deepEqual(checkCvAbTag({ source: "cold-email", role: "Engineer", cvReference: filename }), { ok: true, cvReference: filename });
  assert.deepEqual(checkCvAbTag({ source: "cold_email", role: "Engineer", cvReference: "x.pdf | AB:a" }), { ok: true, cvReference: "x.pdf | AB:a" });
  assert.deepEqual(checkCvAbTag({ source: "manual", role: "Cold email — Hash", cvReference: "x.pdf | AB:" }), { ok: true, cvReference: "x.pdf | AB:" });
  assert.deepEqual(checkCvAbTag({ source: "manual", role: "Cold email — Hash", cvReference: "x.pdf | AB:CV.pdf" }), {
    ok: true,
    cvReference: "x.pdf | AB:CV.pdf",
  });
});

test("cv_reference: allow_untagged=1 saves and warns", () => {
  assert.deepEqual(checkCvAbTag({ ...manual, cvReference: "", allowUntagged: "1" }), {
    ok: true,
    cvReference: null,
    warning: "untagged_cv",
  });
  assert.deepEqual(checkCvAbTag({ ...manual, cvReference: "Alex_Morgan_CV.pdf", allowUntagged: "1" }), {
    ok: true,
    cvReference: "Alex_Morgan_CV.pdf",
    warning: "untagged_cv",
  });
  // A real tag does not warn, and any other value still refuses.
  const tagged = checkCvAbTag({ ...manual, cvReference: TAG, allowUntagged: "1" });
  assert.equal(tagged.ok, true);
  assert.equal("warning" in tagged, false);
  assert.equal(checkCvAbTag({ ...manual, cvReference: undefined, allowUntagged: "0" }).ok, false);
  const yes = checkCvAbTag({ ...manual, cvReference: undefined, allowUntagged: "yes" });
  assert.equal(yes.ok && yes.warning, "untagged_cv");
});

test("source: by hand or a cold email; tailored rows come from /app", () => {
  assert.deepEqual(readLogSource(undefined), { source: "manual" });
  assert.deepEqual(readLogSource("Cold_Email"), { source: "cold-email" });
  assert.ok("error" in readLogSource("tailored"));
  assert.ok("error" in readLogSource("LinkedIn"), "where you applied is a note, not a source");
  assert.equal(readForce("1"), true);
  assert.equal(readForce("yes"), true);
  assert.equal(readForce("0"), false);
  assert.equal(readForce(undefined), false);
});

const row = (over: Partial<LoggedRow>): LoggedRow => ({ id: "r", company_name: "Sage", role: "Graduate Engineer", status: "Applied", date_applied: "2026-10-01", ...over });

test("a duplicate is the same whole company and role within 90 days", () => {
  const today = "2026-11-12";
  const draft = { company_name: "Sage Group plc", role: "Graduate Engineer - London", date_applied: null };
  assert.equal(findRecentDuplicate([row({})], draft, today)?.id, "r", "corporate words and a trailing place aside");
  assert.equal(findRecentDuplicate([row({ date_applied: "2026-08-14" })], draft, today)?.id, "r", "exactly 90 days back is inside");
  assert.equal(findRecentDuplicate([row({ date_applied: "2026-08-13" })], draft, today), null, "91 days back is not");
  assert.equal(findRecentDuplicate([row({ company_name: "Sage Pay" })], draft, today), null, "another company");
  assert.equal(findRecentDuplicate([row({ company_name: "Wise" })], { ...draft, company_name: "Wise Owl Consulting" }, today), null);
  assert.equal(findRecentDuplicate([row({ role: "Graduate Engineer in Test" })], draft, today), null, "another job");
  assert.equal(findRecentDuplicate([row({ role: "Senior Graduate Engineer" })], draft, today), null);
  // An undated (Ready to submit) row counts from the day it was added.
  assert.equal(findRecentDuplicate([row({ date_applied: null, created_at: "2026-11-10T09:00:00Z" })], draft, today)?.id, "r");
  // The nearest in time wins; the new row's own date is the reference when it has one.
  const near = findRecentDuplicate([row({ id: "old", date_applied: "2026-09-01" }), row({ id: "near", date_applied: "2026-11-01" })], { ...draft, date_applied: "2026-11-02" }, today);
  assert.equal(near?.id, "near");
  assert.equal(LOG_DUPLICATE_DAYS, 90);
  assert.equal(windowStart("2026-11-12"), "2026-08-14");
  // Undated rows are limited to the same window. An old Ready-to-submit row sorts
  // before every dated row, and the read stops at 2,000, so it must not be fetched.
  assert.equal(windowRowsFilter(windowStart("2026-11-12")), "date_applied.gte.2026-08-14,and(date_applied.is.null,created_at.gte.2026-08-14)");
});

test("the 409 names the row and how to log anyway", () => {
  assert.equal(
    duplicateMessage(row({ status: "Ready to submit", date_applied: null, created_at: "2026-11-10T09:00:00Z" })),
    "Already in your tracker: Sage — Graduate Engineer, logged 10 Nov 2026 (Ready to submit). Nothing was saved. If this is a new application, send force=1 to log it again (with a new Idempotency-Key, if you send one)."
  );
  assert.match(duplicateMessage(row({})), /applied 1 Oct 2026 \(Applied\)/);
});

test("the fingerprint ignores field order and the multipart boundary, not the file's bytes", () => {
  const a: FormEntry[] = [{ name: "company_name", value: "Sage" }, { name: "cv", file: file("cv.pdf", "a".repeat(64)) }];
  const b: FormEntry[] = [{ name: "cv", file: file("cv.pdf", "a".repeat(64)) }, { name: "company_name", value: "Sage" }];
  const c: FormEntry[] = [{ name: "company_name", value: "Sage" }, { name: "cv", file: file("cv.pdf", "b".repeat(64)) }];
  assert.equal(logFormFingerprint(a), logFormFingerprint(b));
  assert.notEqual(logFormFingerprint(a), logFormFingerprint(c));
});

test("the cover letter lives in the application's own folder, under its own name", () => {
  const user = "00000000-0000-0000-0000-00000000000a";
  const app = "aaaaaaaa-0000-4000-8000-000000000001";
  const cv = sentCvPath(user, app, "My CV.pdf", "pdf", 1731400000000);
  const letter = sentCvPath(user, app, "Letter to Sage.docx", "docx", 1731400000000, "cover_letter");
  assert.equal(cv, `${user}/${app}/1731400000000-My-CV.pdf`);
  assert.equal(letter, `${user}/${app}/letter-1731400000000-Letter-to-Sage.docx`);
  assert.ok(ownsPath(letter, user, app), "no subfolder: account deletion lists two levels");
  assert.equal(letter.split("/").length, 3);
  assert.equal(displayFileName("", "pdf", "cover_letter"), "Cover letter.pdf");
  assert.equal(readSentDoc(undefined), "cv");
  assert.equal(readSentDoc("cover_letter"), "cover_letter");
  assert.equal(readSentDoc("resume"), null);
});
