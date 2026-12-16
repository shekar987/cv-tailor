// A claims repair that throws, or a check that still blocks, holds both downloads.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLAIMS_CHECK_FAILED, claimsDownloadHeld } from "../src/lib/claimsHold.ts";

test("a failed or still-blocking claims check holds both downloads", () => {
  assert.equal(CLAIMS_CHECK_FAILED, "We couldn't finish checking this CV. Try again.");
  assert.equal(claimsDownloadHeld(null, true), true, "the repair threw");
  assert.equal(claimsDownloadHeld({ blocking: true }, false), true, "the check still blocks");
  assert.equal(claimsDownloadHeld({ blocking: false }, false), false);
  assert.equal(claimsDownloadHeld(null, false), false);

  const page = readFileSync(new URL("../src/app/app/page.tsx", import.meta.url), "utf8");
  const cover = readFileSync(new URL("../src/app/CoverLetterPreview.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("claimsDownloadHeld("), "the page decides the hold");
  assert.ok((page.match(/claimsHeld/g) ?? []).length >= 2, "the CV and the letter both use the hold");
  assert.match(page, /CLAIMS_CHECK_FAILED/);
  assert.match(page, /data-claims-retry/);
  assert.doesNotMatch(page, /data-fix-claims/);
  assert.doesNotMatch(page, /data-claim-check/);
  assert.doesNotMatch(cover, /Fix it/);
});
