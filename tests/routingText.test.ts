// Unit tests for the Settings routing summary (lib/routingText). node:test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeRouting, researchButtonLabel } from "../src/lib/routingText.ts";

const base = { dailyUsed: 1, dailyLimit: 3, claudeUsed: 0, claudeLimit: 3, unlimited: false };

test("describeRouting: the cap, the credits and the next provider, in the route's order", () => {
  const fresh = describeRouting(base, false);
  assert.equal(fresh.next, "claude");
  assert.match(fresh.headline, /2 of 3 left today\. 3 of 3 free tailored CVs left in total/);
  assert.equal(fresh.detail, "3 AI CVs included. After that, every CV is free with Smart Match.");
  const withKey = describeRouting({ ...base, claudeUsed: 3 }, true);
  assert.equal(withKey.next, "openrouter");
  assert.match(withKey.headline, /free tailored CVs are used/);
  assert.match(withKey.detail, /uses OpenRouter/);
  assert.equal(/API key|own key/i.test(withKey.detail), false);
  const stuck = describeRouting({ ...base, claudeUsed: 3 }, false);
  assert.equal(stuck.next, "smart");
  assert.equal(stuck.headline, "Your free AI CVs are used. Every CV from now on is free with Smart Match.");
  assert.equal(stuck.detail, "Smart Match builds your CV from your own CV lines. No AI and no cost.");
  const capped = describeRouting({ ...base, dailyUsed: 3 }, true);
  assert.equal(capped.next, "smart");
  assert.equal(capped.headline, "That's today's limit. Smart Match CVs are still free.");
  const unlimited = describeRouting({ ...base, unlimited: true, dailyUsed: 7 }, false, "openrouter");
  assert.equal(unlimited.next, "openrouter");
  assert.match(unlimited.headline, /unlimited: no daily limit and no count of free tailored CVs\. 7 tailored CVs so far today/);
  assert.match(unlimited.detail, /uses OpenRouter \(the provider picked on the Tailor page\)/);
  assert.equal(describeRouting({ ...base, unlimited: true }, false).next, "claude");
  assert.equal(describeRouting(null, true).next, "none");
  assert.equal(describeRouting(null, true).headline, "3 AI CVs included. After that, every CV is free with Smart Match.");
  assert.equal(/API key|own key/i.test(describeRouting(null, false).headline + describeRouting(null, false).detail), false);
  assert.ok(!/without limits/.test(unlimited.headline), "the old absolute is gone");
});

// Chunk 28: the Research company button names its cost and what is left.
test("researchButtonLabel: the cost and the count that runs out first", () => {
  const fresh = { dailyUsed: 0, dailyLimit: 3, claudeUsed: 0, claudeLimit: 3, unlimited: false };
  assert.equal(researchButtonLabel(fresh), "Research company (uses 1 of your 3 free)");
  assert.equal(researchButtonLabel({ ...fresh, dailyUsed: 1, claudeUsed: 1 }), "Research company (uses 1 of your 2 free)");
  // Fewer left today than free ones in total: today's count is the one that matters.
  assert.equal(researchButtonLabel({ ...fresh, dailyUsed: 2 }), "Research company (uses 1 of today's 1)");
  // The free ones are used: on the user's own key the daily limit still counts it.
  assert.equal(researchButtonLabel({ ...fresh, claudeUsed: 3 }), "Research company (uses 1 of today's 3)");
  assert.equal(researchButtonLabel({ ...fresh, dailyUsed: 3 }), "Research company (none left today)");
  assert.equal(researchButtonLabel({ ...fresh, unlimited: true, dailyUsed: 9 }), "Research company");
  assert.equal(researchButtonLabel(null), "Research company (uses 1 tailored CV)");
  for (const u of [fresh, { ...fresh, dailyUsed: 3 }, null]) assert.ok(!/credit/i.test(researchButtonLabel(u)));
});

// FT-6A: a non-admin with no free AI CVs and no key is not blocked.
test("describeRouting: no free AI CVs and no key is Smart Match, not a wall", () => {
  const exhausted = { dailyUsed: 1, dailyLimit: 3, claudeUsed: 3, claudeLimit: 3, unlimited: false };
  const smart = describeRouting(exhausted, false);
  assert.equal(smart.next, "smart");
  assert.notEqual(smart.next, "blocked");
  assert.notEqual(smart.next, "none");
  assert.equal(smart.headline, "Your free AI CVs are used. Every CV from now on is free with Smart Match.");
  assert.equal(smart.detail, "Smart Match builds your CV from your own CV lines. No AI and no cost.");
  for (const value of Object.values(smart)) {
    assert.equal(String(value).includes("API key"), false, String(value));
  }
  // A saved key still uses that key. Today's cap still blocks. Unlimited still runs AI.
  assert.equal(describeRouting(exhausted, true).next, "openrouter");
  assert.equal(describeRouting({ ...exhausted, dailyUsed: 3 }, false).next, "smart");
  assert.equal(describeRouting({ ...exhausted, dailyUsed: 3 }, false).headline, "That's today's limit. Smart Match CVs are still free.");
  assert.equal(describeRouting({ ...exhausted, unlimited: true }, false).next, "claude");
  assert.equal(describeRouting({ ...exhausted, claudeUsed: 0 }, false).next, "claude");
});
