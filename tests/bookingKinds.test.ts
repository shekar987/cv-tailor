// Tests that /interviews and needsYou always agree on which event kinds to show.
// A kind on one page but not the other causes bookings to silently disappear.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BOOKING_KINDS, KIND_LABELS, PANEL_KINDS } from "../src/lib/interviewsPanel.ts";

describe("booking kinds", () => {
  it("BOOKING_KINDS includes all PANEL_KINDS", () => {
    for (const k of PANEL_KINDS) {
      assert(BOOKING_KINDS.includes(k), `BOOKING_KINDS is missing "${k}" which is in PANEL_KINDS`);
    }
  });

  it("BOOKING_KINDS includes call and networking (needsYou special cases)", () => {
    assert(BOOKING_KINDS.includes("call"), "BOOKING_KINDS must include 'call'");
    assert(BOOKING_KINDS.includes("networking"), "BOOKING_KINDS must include 'networking'");
  });

  it("every kind in BOOKING_KINDS has a label in KIND_LABELS", () => {
    for (const k of BOOKING_KINDS) {
      assert(k in KIND_LABELS, `KIND_LABELS is missing a label for "${k}"`);
    }
  });

  it("BOOKING_KINDS covers all 8 expected booking kinds", () => {
    const expected = [
      "interview", "screening_call", "assessment", "take_home",
      "video", "work_trial", "call", "networking",
    ];
    for (const k of expected) {
      assert(BOOKING_KINDS.includes(k), `BOOKING_KINDS is missing "${k}"`);
    }
    assert.equal(BOOKING_KINDS.length, expected.length,
      `BOOKING_KINDS has ${BOOKING_KINDS.length} kinds but expected ${expected.length}`);
  });
});

describe("rateLine — LinkedIn with no recorded replies", () => {
  // Import after defining the test so the module resolves at run time.
  it("shows 'X sent, replies not recorded' instead of 0% when no LinkedIn replies recorded", async () => {
    const { rateLine } = await import("../src/lib/replyRates.ts");
    const result = rateLine({ source: "LinkedIn", sent: 310, replies: 0 });
    assert(!result.includes("0%"), `rateLine should not show 0% for LinkedIn with no replies: ${result}`);
    assert(result.includes("not recorded"), `rateLine should say "not recorded": ${result}`);
    assert(result.includes("310"), `rateLine should include the sent count: ${result}`);
  });

  it("shows the answered count for LinkedIn when at least one reply is recorded", async () => {
    const { rateLine } = await import("../src/lib/replyRates.ts");
    const result = rateLine({ source: "LinkedIn", sent: 100, replies: 5 });
    assert(result.includes("5 answered"), `rateLine should show 5 answered: ${result}`);
    assert(result.includes("100 sent"), `rateLine should show 100 sent: ${result}`);
  });

  it("shows 'Not enough yet' for fewer than 5 sent", async () => {
    const { rateLine } = await import("../src/lib/replyRates.ts");
    const result = rateLine({ source: "LinkedIn", sent: 3, replies: 0 });
    assert(result.includes("Not enough yet"), `rateLine should say 'Not enough yet': ${result}`);
  });
});
