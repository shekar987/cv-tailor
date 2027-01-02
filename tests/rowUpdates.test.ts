// PUT /api/applications on one stored row, through the real route: what the write leaves in the table.
import { mock, test } from "node:test";
import assert from "node:assert/strict";

type Row = Record<string, unknown>;
const ID = "00000000-0000-4000-8000-000000000001";
let stored: Row = {};
let writes: Row[] = [];
const db = {
  // The database puts the line on top of the notes in one statement.
  async rpc(_name: string, { p_line }: { p_line: string }) {
    stored.notes = `${p_line}\n${stored.notes}`;
    return { data: stored.notes, error: null };
  },
  from() {
    let patch: Row | null = null;
    const answer = () => {
      if (patch) {
        writes.push(patch);
        Object.assign(stored, patch);
      }
      return { data: patch ? [{ id: ID, updated_at: stored.updated_at }] : { ...stored }, error: null };
    };
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      update(value: Row) { patch = value; return query; },
      maybeSingle: async () => answer(),
      then: (done: (value: unknown) => unknown) => Promise.resolve(answer()).then(done),
    };
    return query;
  },
};
mock.module(new URL("../src/lib/routeAuth.ts", import.meta.url).href, { namedExports: {
  signedIn: async () => ({ userId: "owner", email: "owner@example.test", supabase: db }),
  unauthorized: () => new Response(null, { status: 401 }),
  invalidBody: () => new Response(null, { status: 400 }),
  readJsonBody: (request: Request) => request.json(),
} });

async function change(row: Row, body: object) {
  const { NextRequest } = await import("next/server.js");
  const { PUT } = await import("../src/app/api/applications/route.ts");
  stored = { id: ID, company_name: "Oakline", role: "Writer", status: "applied", notes: "Mine", date_applied: "2026-11-16", followup_date: null,
    closed_at: null, updated_at: "2026-12-01T10:00:00Z", stages_reached: ["applied"], ...row };
  writes = [];
  const response = await PUT(new NextRequest("https://example.test/api/applications", {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: ID, ...body }),
  }));
  return { status: response.status, answer: await response.json(), stored, writes };
}
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test("closing an application clears its next chase, and keeps a day set to write to them again", async () => {
  const chase = await change({ followup_date: inDays(7) }, { status: "Rejected" });
  assert.equal(chase.status, 200, JSON.stringify(chase.answer));
  assert.equal(chase.stored.status, "rejected");
  assert.equal(chase.stored.followup_date, null);
  assert.match(String(chase.stored.notes), /Follow-up .* cleared when marked Rejected/);
  assert.ok(chase.answer.followupCleared);

  for (const status of ["Rejected", "Withdrawn", "Ghosted"]) {
    const again = await change({ followup_date: inDays(60) }, { status });
    assert.equal(again.status, 200, JSON.stringify(again.answer));
    assert.equal(again.stored.status, status.toLowerCase());
    assert.equal(again.stored.followup_date, inDays(60));
    assert.equal(again.stored.notes, "Mine");
    assert.equal(again.answer.followupCleared, undefined);
  }
  // The job was won: there is nobody to write to again.
  const won = await change({ status: "offer", followup_date: inDays(60) }, { status: "accepted" });
  assert.equal(won.status, 200, JSON.stringify(won.answer));
  assert.equal(won.stored.followup_date, null, JSON.stringify([won.answer, won.writes]));
  // The same write may still name its own date, or none.
  assert.equal((await change({ followup_date: inDays(60) }, { status: "Rejected", followup_date: null })).stored.followup_date, null);
  assert.equal((await change({ followup_date: inDays(7) }, { status: "Rejected", followup_date: inDays(7) })).stored.followup_date, inDays(7));
});

test("a closed application keeps its day through a second ending, however near the day is", async () => {
  const closed = { status: "ghosted", date_applied: inDays(-60), followup_date: inDays(5) };
  for (const body of [{ status: "Rejected" }, { status: "Ghosted", append_note: "They confirmed it." }]) {
    const again = await change(closed, body);
    assert.equal(again.status, 200, JSON.stringify(again.answer));
    assert.equal(again.stored.followup_date, inDays(5), JSON.stringify(body));
  }
  // A chase nobody cleared goes, as before.
  assert.equal((await change({ ...closed, date_applied: inDays(-9) }, { status: "Rejected" })).stored.followup_date, null);
});

test("a closed application takes a day to write again, and lets it go", async () => {
  const closed = { status: "rejected", closed_at: "2026-12-01T12:00:00Z" };
  assert.deepEqual((await change(closed, { followup_date: inDays(40) })).writes, [{ followup_date: inDays(40) }]);
  assert.deepEqual((await change({ ...closed, followup_date: inDays(0) }, { followup_date: null })).writes, [{ followup_date: null }]);
});

test("an update can say which CV was sent, and never wipes it with a value of the wrong kind", async () => {
  const named = await change({ cv_reference: null }, { cv_reference: "  Alex_Morgan_CV.pdf | AB:EXP-TOP  " });
  assert.equal(named.status, 200, JSON.stringify(named.answer));
  assert.deepEqual(named.writes, [{ cv_reference: "Alex_Morgan_CV.pdf | AB:EXP-TOP" }]);
  assert.equal((await change({ cv_reference: "kept" }, { salary: "£30,000" })).stored.cv_reference, "kept");
  for (const cv_reference of [7, ["a.pdf"], "x".repeat(201)]) {
    const refused = await change({ cv_reference: "kept" }, { cv_reference });
    assert.equal(refused.status, 400);
    assert.equal(refused.answer.field, "cv_reference");
    assert.deepEqual(refused.writes, []);
  }
});
