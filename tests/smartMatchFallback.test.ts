// FT-6A: POST /api/tailor must not wall a non-admin who has used their free
// AI CVs and has no own key. The decision is pure (lib/smartMatchFallback);
// the route returns it before any model call. node:test.
import test from "node:test";
import assert from "node:assert/strict";
import { isAdminEmail } from "../src/lib/admin.ts";
import { tailorPostWhenNoAiCredit, tailorWithoutProvider } from "../src/lib/smartMatchFallback.ts";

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

test("a non-admin whose free AI CVs are used never sends the CV to a provider", async () => {
  let calls = 0;
  const cv = "Alex Tester\nSoftware Developer\nBuilt the ledger in TypeScript and Postgres.";
  const res = await tailorWithoutProvider(
    {
      isAdmin: isAdminEmail("alex.tester@example.com", ADMINS),
      unlimited: false,
      claudeUsed: 3,
      claudeLimit: 3,
      hasOwnKey: false,
      cvText: cv,
    },
    async () => {
      calls += 1;
      return { wrote: true };
    }
  );
  assert.equal(calls, 0);
  assert.equal(res.providerCalls, 0);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { mode: "smart", redirect: "/api/tailor/smart" });
});

test("a non-admin who still has a free AI CV does send the CV to the provider", async () => {
  let calls = 0;
  let seen = "";
  const cv = "Alex Tester\nSoftware Developer\nShipped the API.";
  const res = await tailorWithoutProvider(
    { isAdmin: false, unlimited: false, claudeUsed: 1, claudeLimit: 3, hasOwnKey: false, cvText: cv },
    async (sent) => {
      calls += 1;
      seen = sent;
      return { wrote: true };
    }
  );
  assert.equal(calls, 1);
  assert.equal(seen, cv);
  assert.equal(res.providerCalls, 1);
  if (res.body.mode !== "ai") assert.fail("expected the AI path");
  assert.deepEqual(res.body.result, { wrote: true });
});
