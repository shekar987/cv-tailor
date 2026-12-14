import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { needsSetup } from "../src/lib/startRouting.ts";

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
