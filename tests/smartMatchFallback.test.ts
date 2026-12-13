// FT-6A: POST /api/tailor must not wall a non-admin who has used their free
// AI CVs and has no own key. The decision is pure (lib/smartMatchFallback);
// the route returns it before any model call. node:test.
import test from "node:test";
import assert from "node:assert/strict";
import { isAdminEmail } from "../src/lib/admin.ts";
import { tailorPostWhenNoAiCredit } from "../src/lib/smartMatchFallback.ts";

const ADMINS = "owner@example.com";
const usedUp = { unlimited: false, claudeUsed: 3, claudeLimit: 3, hasOwnKey: false };

test("POST /api/tailor: non-admin with no AI credit and no key returns 200 smart, never a 402", () => {
  const isAdmin = isAdminEmail("alex.tester@example.com", ADMINS);
  assert.equal(isAdmin, false);
  const res = tailorPostWhenNoAiCredit({ isAdmin, ...usedUp });
  assert.ok(res);
  assert.equal(res.status, 200);
  assert.notEqual(res.status, 402);
  assert.notEqual(res.status, 403);
  assert.deepEqual(res.body, { mode: "smart", redirect: "/api/tailor/smart" });
  assert.equal(/api key/i.test(JSON.stringify(res.body)), false);
});

test("admin, a saved key, credits still left, and an unlimited account stay off the smart reply", () => {
  assert.equal(isAdminEmail("owner@example.com", ADMINS), true);
  assert.equal(tailorPostWhenNoAiCredit({ ...usedUp, isAdmin: true }), null);
  assert.equal(tailorPostWhenNoAiCredit({ ...usedUp, isAdmin: false, hasOwnKey: true }), null);
  assert.equal(tailorPostWhenNoAiCredit({ ...usedUp, isAdmin: false, claudeUsed: 2 }), null);
  assert.equal(tailorPostWhenNoAiCredit({ ...usedUp, isAdmin: false, unlimited: true }), null);
});
