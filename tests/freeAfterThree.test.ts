// Somebody whose 3 AI CVs are used still gets a CV: the free one. Their CV is never sent to a model, and no credit is asked for.
import { mock, test } from "node:test";
import assert from "node:assert/strict";

test("after 3 AI CVs the same button answers with the free match, before a credit or a model is touched", async () => {
  const at = (path: string) => new URL("../src/lib/" + path, import.meta.url).href;
  let used = 3, unlimited = false, credits = 0, sent = 0;
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { is_unlimited: unlimited, claude_tailors_used: used, preferences: {} }, error: null }) };
  // The credit check is a database function. Here it answers that it is down, so a press that reaches it stops there.
  const supabase = { from: () => query, rpc: async () => { credits++; return { data: null, error: { message: "down" } }; } };
  mock.module(at("supabase/server.ts"), { namedExports: { createClient: () => { throw new Error("asked for a second session"); } } });
  mock.module(at("routeAuth.ts"), { namedExports: {
    signedIn: async () => ({ userId: "ana", email: "ana@example.test", supabase }),
    unauthorized: () => new Response(null, { status: 401 }), invalidBody: () => new Response(null, { status: 400 }), readJsonBody: (request: Request) => request.json(),
  } });
  mock.method(globalThis, "fetch", async () => { sent++; throw new Error("went online"); });
  mock.method(console, "warn", () => {}); mock.method(console, "error", () => {});
  const { POST } = await import("../src/app/api/tailor/route.ts");
  const press = async () => {
    const answer = await POST(new Request("https://example.test/api/tailor", { method: "POST", body: JSON.stringify({ jobDescription: "Junior engineer. Python.", cvText: "Ana. Python engineer." }) }) as never);
    return { status: answer.status, body: await answer.json() };
  };
  assert.deepEqual(await press(), { status: 200, body: { mode: "smart" } });
  assert.deepEqual([credits, sent], [0, 0]);
  // One AI CV is left, or the account has no limit: that press goes on to the credit check.
  for (const change of [() => { used = 2; }, () => { used = 3; unlimited = true; }]) {
    change(); credits = 0;
    const answer = await press();
    assert.ok(credits > 0 && answer.status >= 400 && answer.body.mode !== "smart", JSON.stringify(answer));
  }
  assert.equal(sent, 0);
});
