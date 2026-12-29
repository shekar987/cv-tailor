// The server's own gate for "Apply in one click", with every other part of the route real.
import test from "node:test";
import assert from "node:assert/strict";

const review = (filled: [string, string][], consents: string[] = []) => ({ asks: [], blank: [], blocks: [], sources: true,
  filled: filled.map(([label, value]) => ({ label, value })), consents: consents.map(label => ({ label, value: "Yes" })) });
const plain: [string, string][] = [["First Name", "Alex"], ["Email", "alex@example.test"], ["Do you have the right to work in the UK?", "Yes"]];

test("the server sends on a click only when the switch, a fresh click and a clean form all say so", async () => {
  const { mock } = await import("node:test");
  const { NextRequest } = await import("next/server.js");
  type Event = { step: string; ts?: string; job_id?: string; data?: Record<string, unknown>; message?: string };
  const row = { id: "job", company: "Oakline", application_id: null, job_url: "https://job-boards.greenhouse.io/oakline/jobs/1", status: "queued", attempts: 0 };
  let events: Event[] = [], others: object[] = [], policy = { oneClick: false, notices: true, blocked: false, active: true };
  const db = { storage: { from: () => ({ download: async () => ({ data: null }) }) }, from(table: string) {
    const eq: Record<string, unknown> = {}; let list: unknown[] | null = null, steps: string[] | null = null, many = false, not = false;
    const result = () => {
      if (table === "apply_jobs") return { data: not ? others : row };
      if (table === "cv_profiles") return { data: { data: { name: "Alex Green", email: "a@example.test" } } };
      if (table === "applications") return { data: [] };
      if (table !== "apply_events") return { data: null };
      if (steps && many) return { data: events.filter(e => steps!.includes(e.step)).reverse() };
      if (steps) return { data: events.filter(e => steps!.includes(e.step)).at(-1) ?? null };
      if (list) return { data: events.filter(e => e.step === eq.step && list!.includes(e.job_id)) };
      return { data: events.filter(e => e.step === eq.step && (!e.job_id || e.job_id === "job")).at(-1) ?? null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain, order: () => chain, gte: () => chain, range: () => chain, maybeSingle: () => chain, throwOnError: () => chain,
      eq: (key: string, value: unknown) => { eq[key] = value; return chain; }, neq: () => { not = true; return chain; },
      in: (key: string, value: unknown[]) => { if (key === "job_id") list = value; if (key === "step") steps = value as string[]; return chain; },
      limit: (n: number) => { many = n === 5; if (n === 500 && table === "apply_jobs") return { data: [row, { company: "Fernhill" }] }; return n === 500 && table === "apply_events" ? { data: [] } : chain; },
      insert: (value: Event | Event[]) => { for (const event of [value].flat()) events.push({ ts: new Date().toISOString(), ...event }); return { throwOnError: () => ({}) }; },
      then: (done: (value: unknown) => void) => done(result()),
    };
    return chain;
  } };
  const mocks = [
    mock.module(new URL("../src/lib/routeAuth.ts", import.meta.url).href, { namedExports: {
      signedIn: async () => ({ userId: "viewer", supabase: db }), unauthorized: () => new Response(null, { status: 401 }),
      readJsonBody: (request: Request) => request.json(), invalidBody: () => new Response(null, { status: 400 }) } }),
    mock.module(new URL("../src/lib/readApplicationFlags.ts", import.meta.url).href, { namedExports: { readApplicationFlags: async () => [] } }),
    mock.module(new URL("../src/lib/agent/controls.ts", import.meta.url).href, { namedExports: { claimRetry: () => "live", readControls: async () => policy } }),
  ];
  try {
    const { POST } = await import("../src/app/api/agent/extension/route.ts");
    const post = async (body: object) => {
      const response = await POST(new NextRequest("https://jobhuntz.app/api/agent/extension", { method: "POST", body: JSON.stringify({ jobId: "job", ...body }) }));
      return { status: response.status, body: await response.json() };
    };
    const good = review(plain);
    const start = (form: object = good) => {
      row.status = "dry_run_done"; others = [];
      events = [{ step: "tailored_cv", data: { cvPath: "viewer/job/cv.pdf", cvFileName: "cv.pdf", whole: true } }, { step: "extension", data: { status: "filled_dry_run", review: form } }];
    };
    const send = (form: object = good) => post({ action: "prepare", send: true, oneClick: true, review: form });

    start();
    assert.match((await post({ action: "one_click" })).body.error, /is off/);
    assert.match((await send()).body.error, /is off/, "the switch is off at the start");
    policy = { ...policy, oneClick: true };
    assert.match((await send()).body.error, /press Send/, "no click, no send");
    assert.ok(!events.some(e => e.step === "send_approved"));
    assert.equal((await post({ action: "one_click" })).status, 200);
    const sent = await send();
    assert.deepEqual([sent.status, sent.body.send], [200, true]);
    assert.equal(events.at(-1)?.message, "Sent by your one click on Apply");

    start();
    events.push({ step: "one_click", ts: new Date(Date.now() - 2 * 3600000).toISOString() });
    assert.equal((await send()).status, 409, "a click from two hours ago");

    for (const form of [review([...plain, ["Do you have any unspent convictions?", "No"]]), review(plain, ["I confirm that everything above is true"])]) {
      start(form);
      await post({ action: "one_click" });
      const held = await send(form);
      assert.equal(held.status, 409);
      assert.match(held.body.error, /legal question|agree to something/);
      assert.ok(!events.some(e => e.step === "send_approved"), "nothing was approved");
      assert.equal((await post({ action: "prepare", send: true, review: form })).status, 200, "the user's own Send still works");
    }

    start();
    await post({ action: "one_click" });
    events.push({ step: "one_click_off" });
    assert.match((await send()).body.error, /press Send/, "a cleared press does not count");

    // "Apply to all" at the computer, and this form opened by hand on the phone meanwhile: only the user sends it.
    start();
    await post({ action: "one_click" });
    assert.equal((await post({ action: "by_hand" })).status, 200);
    assert.match((await send()).body.error, /press Send/, "opened by hand, so the press is gone");
    assert.equal((await post({ action: "prepare", send: true, review: good })).status, 200, "their own Send still works");

    start();
    await post({ action: "one_click" });
    others = [{ id: "second", company: "Oakline Ltd" }];
    events.push({ step: "send_approved", job_id: "second" });
    assert.match((await send()).body.error, /already sent an application to Oakline/);

    // A CV from before 27 December has no email or projects on it, so nothing may use it.
    start();
    events[0].data = { cvPath: "viewer/job/cv.pdf", cvFileName: "cv.pdf" };
    assert.match((await post({ action: "prepare", send: true, review: good })).body.error, /not complete/);

    // Cancel and Retry once put a held CV back on the queue without its check.
    start();
    row.status = "queued";
    events[0].data = { cvPath: "viewer/job/cv.pdf", cvFileName: "cv.pdf", whole: true, flaggedLines: ["Under RideX: a line"] };
    assert.match((await post({ action: "prepare" })).body.error, /still need your check/);
    events.push({ step: "cv_accepted" });
    assert.equal((await post({ action: "prepare" })).status, 200);

    // Questions read with the advert are answered before the form is opened, and go with it.
    start();
    row.status = "queued";
    const office = "Can you come in 3 days a week?", answer = (label: string, value: string) => post({ action: "answers", answers: [{ label, value }] });
    assert.equal((await answer(office, "Yes").catch(() => ({ status: 400 }))).status, 400, "nothing was asked yet");
    events.push({ step: "ask_first", data: { asks: [{ label: office, options: ["Yes", "No"] }, { label: "Notice period?" }] } });
    assert.equal((await answer(office, "Maybe").catch(() => ({ status: 400 }))).status, 400, "only what the form offers");
    assert.equal((await answer("Another question", "Yes").catch(() => ({ status: 400 }))).status, 400);
    assert.equal((await answer(office, "No")).status, 200);
    assert.deepEqual((await post({ action: "prepare" })).body.decisions, [{ question: office, value: "No" }]);
    assert.ok(!events.some(e => ["one_click", "send_approved"].includes(e.step)), "an answer is not a press");
    assert.equal((await answer("Notice period?", "One month, then I can join Oakline")).status, 200);
    assert.ok(!events.some(e => e.step === "approved_answer" && /Oakline/.test(String(e.data?.value))), "an answer that names this employer stays here");
    assert.equal((await answer("Notice period?", "One month, Fernhill can wait")).status, 200);
    assert.ok(!events.some(e => e.step === "approved_answer" && /Fernhill/.test(String(e.data?.value))), "nor one that names another employer on the list");
    assert.equal((await answer("Notice period?", "One month")).status, 200);
    assert.deepEqual(events.at(-1)?.data, { key: "notice period?", value: "One month" });
  } finally { mocks.forEach(m => m.restore()); }
});
