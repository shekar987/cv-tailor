// POST /api/applications/log's account cap (14 Dec 2026). The count is a fake
// PostgREST answer, the same shape the route awaits: { count, error }.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server";
import { MAX_APPLICATIONS, MAX_TRACKED_APPLICATIONS } from "../src/lib/applicationRows.ts";
import { windowRowsFilter, windowStart } from "../src/lib/applicationLog.ts";

const routeAuthUrl = new URL("../src/lib/routeAuth.ts", import.meta.url).href;

let accountCount = 0;
let inserts = 0;
const windowFilters: string[] = [];

function supabase() {
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    or(filter: string) {
      windowFilters.push(filter);
      return builder;
    },
    order() {
      return builder;
    },
    insert() {
      inserts += 1;
      return builder;
    },
    range() {
      return Promise.resolve({ data: [], error: null });
    },
    single() {
      return Promise.resolve({ data: { id: "new-row" }, error: null });
    },
    then(resolve: (value: { count: number; error: null; data: null }) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve({ count: accountCount, error: null, data: null }).then(resolve, reject);
    },
  };
  return {
    from() {
      return builder;
    },
    storage: {
      from() {
        return {
          upload: async () => ({ error: null }),
          remove: async () => ({ error: null }),
        };
      },
    },
  };
}

mock.module(routeAuthUrl, {
  namedExports: {
    signedIn: async () => ({ supabase: supabase(), userId: "00000000-0000-4000-8000-000000000001", email: "keesarishekar99@gmail.com" }),
    unauthorized: () => NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    declaresMoreThan: () => false,
    invalidBody: () => NextResponse.json({ error: "Invalid request body" }, { status: 400 }),
    payloadTooLarge: () => NextResponse.json({ error: "Document payload is too large." }, { status: 413 }),
    readJsonBody: async () => null,
  },
});

const { POST } = await import("../src/app/api/applications/log/route.ts");

function logRequest(company: string) {
  const form = new FormData();
  form.set("company_name", company);
  form.set("role", "Software Engineer");
  form.set("date_applied", "2026-12-14");
  form.set("source", "cold-email");
  return new NextRequest("http://localhost/api/applications/log", { method: "POST", body: form });
}

test("a log succeeds at the old 2,000-row cap and is refused at 5,000", async () => {
  assert.equal(MAX_APPLICATIONS, 2000);
  assert.equal(MAX_TRACKED_APPLICATIONS, 5000);

  accountCount = MAX_APPLICATIONS;
  inserts = 0;
  windowFilters.length = 0;
  const saved = await POST(logRequest("ClearRoute"));
  const savedBody = await saved.json();
  assert.equal(saved.status, 200, JSON.stringify(savedBody));
  assert.equal(savedBody.ok, true);
  assert.equal(inserts, 1);
  assert.equal(windowFilters.at(-1), windowRowsFilter(windowStart("2026-12-14")));

  accountCount = MAX_TRACKED_APPLICATIONS;
  const refused = await POST(logRequest("BearingPoint"));
  const refusedBody = await refused.json();
  assert.equal(refused.status, 400);
  assert.equal(refusedBody.error, `You can track up to ${MAX_TRACKED_APPLICATIONS} applications. Delete some to add more.`);
  assert.equal(inserts, 1, "a full account writes nothing");
});
