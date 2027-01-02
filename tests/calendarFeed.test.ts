// The private calendar link in Settings. A calendar app has no session, so until 2 Jan 2027 every link answered 404.
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { withServerOnly } from "./support/serverOnly.mjs";

const TOKEN = "a".repeat(64), OTHER = "b".repeat(64), OLD = "c".repeat(64), BROKEN = "d".repeat(64);
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const tables: Record<string, Record<string, unknown>[]> = {
  calendar_feeds: [{ user_id: "ana", token_hash: hash(TOKEN) }, { user_id: "ben", token_hash: hash(OTHER) }],
  application_events: [
    { id: "ana-interview", user_id: "ana", kind: "interview", status: "scheduled", title: "Interview with Oak Studio", starts_at: "2027-01-12T10:00:00Z" },
    { id: "ana-test", user_id: "ana", kind: "assessment", status: "scheduled", title: "Coding test", due_at: "2027-01-14T17:00:00Z" },
    { id: "ana-to-book", user_id: "ana", kind: "interview", status: "to_book", title: "Second round" },
    { id: "ana-done", user_id: "ana", kind: "interview", status: "done", title: "First call", starts_at: "2027-01-02T10:00:00Z" },
    { id: "ben-interview", user_id: "ben", kind: "interview", status: "scheduled", title: "Interview with Elm", starts_at: "2027-01-12T10:00:00Z" },
  ],
};
let down = "";
function from(table: string) {
  let rows = tables[table];
  const answer = () => (down === table ? { data: null, error: { code: "57014", message: "statement timeout" } } : { data: rows, error: null });
  const query = {
    select: () => query, order: () => query,
    eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === value); return query; },
    in: (column: string, values: unknown[]) => { rows = rows.filter((row) => values.includes(row[column])); return query; },
    maybeSingle: async () => { const { data, error } = answer(); return { data: data?.[0] ?? null, error }; },
    then: (done: (value: unknown) => unknown) => Promise.resolve(answer()).then(done),
  };
  return query;
}

test("the calendar link works for an app that has no session, and shows one person's open events only", async () => {
  mock.module(new URL("../src/lib/supabase/server.ts", import.meta.url).href, { namedExports: { createClient: () => { throw new Error("asked who is signed in"); } } });
  mock.module("@supabase/supabase-js", { namedExports: { createClient: () => ({ from }) } });
  mock.method(console, "error", () => {}); mock.method(console, "warn", () => {});
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY };
  const { NextRequest } = await import("next/server.js");
  const { GET } = await withServerOnly(() => import("../src/app/api/calendar/[token]/route.ts"));
  const ask = (token: string) => GET(new NextRequest(`https://www.jobhuntz.app/api/calendar/${token}.ics`), { params: Promise.resolve({ token: token + ".ics" }) });
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.SUPABASE_SECRET_KEY;
    assert.equal((await ask(BROKEN)).status, 503, "no key: say so, do not say the calendar is gone");
    process.env.SUPABASE_SECRET_KEY = "test";

    const good = await ask(TOKEN), text = await good.text();
    assert.equal(good.status, 200);
    assert.match(good.headers.get("content-type") ?? "", /text\/calendar/);
    assert.equal(good.headers.get("cache-control"), "no-store, max-age=0");
    assert.deepEqual(text.match(/UID:\S+/g), ["UID:ana-interview@jobhuntz.app", "UID:ana-test@jobhuntz.app"]);
    assert.match(text, /SUMMARY:Interview with Oak Studio/);
    assert.doesNotMatch(text, /Elm|Second round|First call/);

    assert.equal((await ask(OLD)).status, 404, "a token that was replaced");
    assert.equal((await ask("x")).status, 404);
    for (const table of ["calendar_feeds", "application_events"]) {
      down = table;
      assert.equal((await ask(OTHER)).status, 503, "a calendar app drops a calendar that answers 404");
    }
  } finally {
    down = "";
    for (const [name, value] of [["NEXT_PUBLIC_SUPABASE_URL", saved.url], ["SUPABASE_SECRET_KEY", saved.key]] as const)
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});
