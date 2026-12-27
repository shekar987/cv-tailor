import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { jobForPrefill, needsSetup, rememberPendingJob, setupRoute } from "../src/lib/startRouting.ts";
import { normalizeEligibility } from "../src/lib/knockouts.ts";

const DONE = {
  hasCv: true,
  detailsConfirmed: true,
  rightToWork: "full" as const,
  yearsExperience: 2,
};

describe("needsSetup", () => {
  it("returns true when no CV", () => {
    assert.equal(needsSetup({ ...DONE, hasCv: false }), true);
  });

  it("returns true when details not confirmed", () => {
    assert.equal(needsSetup({ ...DONE, detailsConfirmed: false }), true);
  });

  it("returns true when right-to-work is unknown", () => {
    assert.equal(needsSetup({ ...DONE, rightToWork: "unknown" }), true);
  });

  it("returns true when years not set (null)", () => {
    assert.equal(needsSetup({ ...DONE, yearsExperience: null }), true);
  });

  it("returns false when all setup is complete", () => {
    assert.equal(needsSetup(DONE), false);
  });

  it("returns false when years is 0 (graduate)", () => {
    assert.equal(needsSetup({ ...DONE, yearsExperience: 0 }), false);
  });

  it("returns false with needs_sponsorship right-to-work", () => {
    assert.equal(needsSetup({ ...DONE, rightToWork: "needs_sponsorship" }), false);
  });

  it("returns false with time_limited right-to-work", () => {
    assert.equal(needsSetup({ ...DONE, rightToWork: "time_limited" }), false);
  });
});

describe("setupRoute", () => {
  const settings = {
    eligibility: normalizeEligibility({ rightToWork: { status: "full" }, yearsExperience: 0 }),
    readFailed: false,
    missingTable: false,
  };

  it("redirects only for successful, genuinely incomplete reads", () => {
    assert.equal(setupRoute(DONE, settings), "ready");
    assert.equal(setupRoute({ ...DONE, hasCv: false }, settings), "start");
    assert.equal(setupRoute({ ...DONE, detailsConfirmed: false }, settings), "start");
    assert.equal(setupRoute(DONE, { ...settings, eligibility: null }), "start");
  });

  it("a user who has made a tailored CV is not sent back when a new read clears the confirmation", () => {
    const back = { ...settings, preferences: { first_tailored_at: "2026-12-26T13:33:36.273Z" } };
    assert.equal(setupRoute({ hasCv: true, detailsConfirmed: false }, back), "ready");
    assert.equal(setupRoute({ hasCv: false, detailsConfirmed: false }, back), "start");
    assert.equal(setupRoute({ hasCv: true, detailsConfirmed: false }, { ...back, eligibility: null }), "start");
    assert.equal(setupRoute({ hasCv: true, detailsConfirmed: false }, { ...settings, preferences: {} }), "start");
  });

  it("a failed CV or profile read overrides other missing answers", () => {
    assert.equal(setupRoute({ hasCv: null, detailsConfirmed: false }, settings), "unknown");
    assert.equal(setupRoute({ hasCv: false, detailsConfirmed: null }, settings), "unknown");
  });

  it("a missing or incomplete plan response cannot establish that setup is unfinished", () => {
    assert.equal(setupRoute(null, settings), "unknown");
    assert.equal(setupRoute({ hasCv: true }, settings), "unknown");
  });

  it("settings failures and missing tables never redirect, even with no CV", () => {
    const empty = { hasCv: false, detailsConfirmed: false };
    assert.equal(setupRoute(empty, { ...settings, readFailed: true }), "unknown");
    assert.equal(setupRoute(empty, { ...settings, missingTable: true }), "unknown");
  });
});

describe("job prefill", () => {
  const job = "https://example.org/jobs/123?team=R%26D&location=UK";
  function tab() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };
  }

  it("takes the home page link once when the URL has no job", () => {
    const storage = tab();
    storage.setItem("jh.pendingJob", " " + job + " ");
    assert.equal(jobForPrefill(null, storage), job);
    assert.equal(storage.getItem("jh.pendingJob"), null);
    assert.equal(jobForPrefill(null, storage), "");
  });

  it("preserves a query link across /start, including a repeated redirect without a job", () => {
    const storage = tab();
    const params = new URLSearchParams({ job });
    rememberPendingJob(params.get("job"), storage);
    rememberPendingJob(null, storage);
    assert.equal(jobForPrefill("  ", storage), job);
  });

  it("prefers an explicit URL to a pending home page link", () => {
    const storage = tab();
    rememberPendingJob("https://example.org/other", storage);
    assert.equal(jobForPrefill(job, storage), job);
  });

  it("storage restrictions do not prevent navigation or an explicit import", () => {
    const unavailable = () => { throw new Error("Blocked"); };
    const storage = { setItem: unavailable, getItem: unavailable, removeItem: unavailable };
    assert.doesNotThrow(() => rememberPendingJob(job, storage));
    assert.equal(jobForPrefill(null, storage), "");
    assert.equal(jobForPrefill(job, storage), job);
  });
});

it("distinguishes pasted job descriptions from single links", async () => {
  const { isJobLink } = await import("../src/lib/startRouting.ts");
  assert.equal(isJobLink("https://example.com/jobs/12"), true);
  assert.equal(isJobLink("Software engineer\nUK, full time"), false);
  assert.equal(isJobLink("https://example.com/jobs/12\nPython required"), false);
});
