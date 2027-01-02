import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AnswerFacts } from "../src/lib/answerBank.ts";
const site = "https://jobhuntz.app";
const url = "https://boards.greenhouse.io/demo/jobs/1";
const job = { job_url: url, status: "queued", tailored_cv: { stored: true } };
test("only queued supported jobs with AA-4 files are ready, limited to ten", async () => {
  const { readyJobs } = await import("../src/lib/agent/oneClick.ts");
  assert.deepEqual(
    readyJobs([
      { ...job, status: "submitted" },
      { ...job, tailored_cv: null },
      { ...job, job_url: "https://linkedin.com/jobs/1" },
    ]),
    [],
  );
  assert.equal(readyJobs(Array(13).fill(job)).length, 10);
});

test("only new board evidence after a click is proof", async () => {
  const { confirmation } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(confirmation(url, "Submitted"), null);
  assert.equal(confirmation(url, "Your application was not submitted"), null);
  assert.equal(confirmation(url, "Thank you for applying!")?.proofUrl, url);
  assert.ok(confirmation(url + "/confirmation", ""));
  const long = confirmation(url, "x ".repeat(400) + "Your application was successfully submitted")!;
  assert.ok(confirmation(url, long.proofText), "a shortened proof is still proof");
});

test("tracker requires proof from the same board", async () => {
  const { queueState } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(queueState({ jobId: "1", status: "filled_dry_run" }, url), "dry_run_done");
  assert.equal(queueState({ jobId: "1", status: "submitted", proofText: "Submitted", proofUrl: url }, url), null);
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thank you for applying", proofUrl: site }, url),
    null,
  );
  assert.equal(
    queueState({ jobId: "1", status: "submitted", proofText: "Thank you for applying", proofUrl: url }, url),
    "submitted",
  );
});

test("pick one form frame, never a shell or a second frame", async () => {
  const { formFrame } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(
    formFrame([
      { frameId: 0, result: 0 },
      { frameId: 4, result: 3 },
      { frameId: 6, result: 2 },
    ]),
    4,
  );
  assert.equal(formFrame([{ frameId: 0, result: 0 }]), undefined);
});

test("empty, HTML and wrong MIME downloads cannot be uploaded", async () => {
  const { validPdf } = await import("../src/lib/agent/oneClick.ts");
  const pdf = new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF");
  assert.equal(validPdf(pdf, "application/pdf"), true);
  assert.equal(validPdf(pdf, "text/html"), false);
  assert.equal(validPdf(new Uint8Array(), "application/pdf"), false);
  assert.equal(validPdf(new TextEncoder().encode("<html>"), "application/pdf"), false);
});

test("a partial or expired credential never pairs", async () => {
  const { paired } = await import("../extension/src/lib/storage.ts");
  const cred = { token: "token", deviceId: "dev", userId: "user", expiresAt: Date.now() + 60000 };
  assert.ok(paired(cred));
  assert.ok(!paired({ ...cred, deviceId: "" }));
  assert.ok(!paired({ ...cred, expiresAt: 0 }));
});

test("production origins match exactly", async () => {
  const { allowedSite } = await import("../src/lib/agent/oneClick.ts");
  assert.ok(allowedSite(site) && allowedSite("https://www.jobhuntz.app"));
  for (const other of [site + ".evil.com", site + ":8000", "http://localhost:3000"])
    assert.ok(!allowedSite(other));
  assert.doesNotMatch(readFileSync("extension/manifest.json", "utf8"), /localhost|127\.0\.0\.1/);
});

test("draft claims reject invented numbers and tools", async () => {
  const { safeDraft } = await import("../src/lib/agent/draftCheck.ts");
  assert.ok(!safeDraft("I saved 85% using Kubernetes.", "Built APIs in Python.", []));
  assert.ok(!safeDraft("I used Kubernetes.", "Built APIs in Python.", []));
  assert.ok(safeDraft("I built APIs in Python.", "Built APIs in Python.", []));
});

test("smile icons have actual pixel dimensions and artwork", () => {
  for (const size of [16, 48, 128]) {
    const png = readFileSync("extension/icons/icon-" + size + ".png");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.ok(png.length > 150);
  }
});

test("production build packages the download and the install guide links it", () => {
  assert.match(JSON.parse(readFileSync("package.json", "utf8")).scripts.prebuild, /build:ext/);
  assert.match(readFileSync("src/app/agent/page.tsx", "utf8"), /jobhuntz-extension.zip/);
  assert.match(readFileSync("scripts/build-extension.mjs", "utf8"), /jobhuntz-extension.zip/);
});

const platforms = { lever: "jobs.lever.co", ashby: "jobs.ashbyhq.com", workable: "apply.workable.com" };
for (const [provider, host] of Object.entries(platforms)) {
  test(provider + " is opt-in, has a saved form and uses the same proof gate", async () => {
    const { boardOf, readyJobs, queueState } = await import("../src/lib/agent/oneClick.ts");
    const job_url = "https://" + host + "/fictional/job";
    assert.equal(boardOf(job_url), provider);
    assert.equal(boardOf("https://" + host + ".invalid/apply"), null);
    assert.equal(readyJobs([{ ...job, job_url }]).length, 1);
    assert.equal(
      queueState(
        { jobId: "1", status: "submitted", proofText: "Thank you for applying!", proofUrl: url },
        job_url,
      ),
      null,
    );
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    assert.ok(manifest.host_permissions.includes("https://" + host + "/*"));
    assert.match(readFileSync("tests/fixtures/" + provider + "-form.html", "utf8"), /<form/);
  });
}

test("listing links open the application once and preserve referral parameters", async () => {
  const { formUrl } = await import("../src/lib/agent/oneClick.ts");
  for (const [provider, host] of Object.entries(platforms)) {
    const base = "https://" + host + (provider === "workable" ? "/north/j/123" : "/north/123");
    const end = provider === "workable" ? "/apply/" : provider === "lever" ? "/apply" : "/application";
    const form = base + end + "?source=referral";
    assert.equal(formUrl(base + "?source=referral"), form);
    assert.equal(formUrl(form), form);
  }
  assert.equal(formUrl("https://company.myworkdayjobs.com/test"), null);
});


const facts = { rightToWork: { status: "time_limited", countries: ["UK"], permissionEnds: "2028-01" },
  availability: { status: "now", from: null }, canWorkFullTime: "yes", salaryExpectation: "£35,000" } satisfies AnswerFacts;

test("forms are sent unless practice mode is explicitly on", async () => {
  const { practiceOnly } = await import("../extension/src/lib/storage.ts");
  for (const value of [undefined, false, "true", true])
    assert.equal(await practiceOnly(async () => ({ jh_practice: value })), value === true);
});

test("choices match exact wording first, then one option that can only mean the same", async () => {
  const { choice } = await import("../extension/src/lib/questions.ts");
  assert.equal(choice(["No", "Yes"], " yes "), 1);
  assert.equal(choice(["No", "Yes"], "Maybe"), -1);
  assert.equal(choice(["Yes, I have the right to work", "No, I do not"], "Yes"), 0);
  assert.equal(choice(["Yes, now", "Yes, in the future", "No"], "Yes"), -1);
  assert.equal(choice(["Yes, but only part time", "No"], "Yes"), -1);
  assert.equal(choice(["Woman", "Man", "I don't wish to answer"], "Prefer not to say"), 2);
  assert.equal(choice(["United Kingdom +44", "France +33"], "United Kingdom"), 0);
  assert.equal(choice(["", "Notable"], "No"), -1);
});

test("visa and salary answers come from the user's own facts and are always shown before sending", async () => {
  const { answer, remember } = await import("../extension/src/lib/questions.ts");
  const own = (label: string, uk = false, saved = {}) => answer(label, saved, facts, uk);
  assert.deepEqual(own("Do you have the legal right to work in the UK?"), { value: "Yes", check: true });
  assert.deepEqual(own("Will you now or in the future require sponsorship to work in the UK?"), { value: "Yes", check: true });
  assert.deepEqual(own("What are your annual salary expectations (GBP)?"), { value: "£35,000", check: true });
  // Today or later? Only the applicant can say, so this wording is asked once.
  assert.equal(own("Do you require visa sponsorship?", true), null);
  assert.deepEqual(own("Do you require visa sponsorship?", true, { "do you require visa sponsorship?": "No" }), { value: "No", check: true });
  // Details changed since that answer was saved: the current ones win.
  const later = { ...facts, rightToWork: { ...facts.rightToWork, status: "needs_sponsorship" as const } };
  assert.equal(answer("Do you require visa sponsorship?", { "do you require visa sponsorship?": "No" }, later, true)?.value, "Yes");
  // No country named: only when the advert is a UK job.
  const future = "Do you require visa sponsorship either now, or at any point in the future?";
  assert.equal(own(future), null);
  assert.equal(own(future, true)?.value, "Yes");
  const role = "Do you have the right to work in the country where this job is based?";
  assert.equal(own(role, false, { [role.toLowerCase()]: "Yes" }), null, "another country's job");
  assert.equal(remember(role, "Yes", false, false), null);
  for (const label of ["Do you have the right to work in the United States?", "Are you authorised to work in the US?",
    "Do you have the right to work in the UK without sponsorship?", "What is your current salary?",
    "Are you authorised to work in Brazil?", "Are you authorised to work in brazil?", "ARE YOU AUTHORISED TO WORK IN BRAZIL?", "do you have the right to work in new zealand?", "Do you have the right to work in the UK or Norway?", "Are you authorised to work in the UK indefinitely?",
    "Do you have permanent right to work in the UK?", "Do you have the right to work in the UK with no restrictions?", "Do you have indefinite leave or the right to work in the UK?",
    "What is your expected hourly pay in USD?", "Expected day rate", "What is your desired salary in €?"]) assert.equal(own(label, true), null, label);
});

test("only the plain visa questions are answered for the user", async () => {
  const { answer } = await import("../extension/src/lib/questions.ts");
  const as = (status: "full" | "time_limited" | "needs_sponsorship", label: string) => answer(label, {}, { ...facts, rightToWork: { ...facts.rightToWork, status } }, true)?.value ?? null;
  const cases: [string, (string | null)[]][] = [
    ["Do you have the right to work in the UK?", ["Yes", "Yes", "No"]],
    ["Are you legally authorised to work in the United Kingdom?", ["Yes", "Yes", "No"]],
    ["Do you currently have the legal right to work in the country where this role is based?", ["Yes", "Yes", "No"]],
    ["Will you now or in the future require sponsorship for employment visa status (e.g. H-1B)?", ["No", "Yes", "Yes"]],
    ["Will you, now or at any point in the future, require visa sponsorship to work in the UK?", ["No", "Yes", "Yes"]],
    ["Do you have the right to work in the UK? (Yes / No)", ["Yes", "Yes", "No"]],
    ["Do you require visa sponsorship?", ["No", null, "Yes"]],
  ];
  for (const [label, want] of cases) assert.deepEqual([as("full", label), as("time_limited", label), as("needs_sponsorship", label)], want, label);
  for (const label of ["Have you ever been refused a visa or right to work in the UK?", "Can you work in the UK with no sponsorship now or in the future?",
    "Do you currently have the right to work in the UK, now and in the future, with no sponsorship?", "Are you able to work in the UK independently of sponsorship?",
    "Is your right to work in the UK time-limited?", "Is your right to work in the UK subject to any conditions?", "Are there any restrictions on your right to work in the UK?",
    "Do you have the right to work in the UK for at least the next 2 years?", "Have you ever been sponsored to work in the UK?", "Do you hold a visa that allows you to work in the UK?",
    "Are you currently sponsored by another employer in the UK?", "Please provide your right to work share code", "Do you have the right to work in the UK (without sponsorship)?",
    "Do you have the right to work in the UK? (Yes only if you have permanent right to work)"])
    for (const status of ["full", "time_limited", "needs_sponsorship"] as const) assert.equal(as(status, label), null, status + ": " + label);
});

test("a visa answer never picks an option that says more than the question", async () => {
  const { choice } = await import("../extension/src/lib/questions.ts");
  const right = "Do you have the right to work in the UK?", future = "Will you now or in the future require sponsorship to work in the UK?";
  assert.equal(choice(["Yes, I have the right to work in the UK", "No"], "Yes", right), 0);
  assert.equal(choice(["No, I will not require sponsorship", "Yes, I will require sponsorship"], "Yes", future), 1);
  for (const option of ["Yes, I am a British or Irish citizen", "Yes, I have permanent right to work", "Yes, I have unrestricted right to work in the UK", "Yes (no sponsorship required now or in future)"])
    assert.equal(choice([option, "I have a time-limited visa", "No"], "Yes", right), -1, option);
  assert.equal(choice(["Yes, I need sponsorship now", "Not now, but in the future", "No"], "Yes", future), -1);
});

test("written, local and full-time questions are not answered by accident", async () => {
  const { answer, remember } = await import("../extension/src/lib/questions.ts");
  for (const label of ["Why are you applying?", "What motivates you?", "Additional information", "Message to the hiring manager", "Are you able to work from the office 3 days a week?",
    "Do you live within commuting distance?", "Are you related to anyone who works at the firm?"]) assert.equal(remember(label, "Yes"), null, label);
  assert.equal(remember("Tell me something", "I always wanted to work at Oak", true), null);
  for (const label of ["Are you a full-time student?", "Are you currently in full-time education?", "Is there anything preventing you from working 40 hours a week?",
    "How many years of full-time experience do you have?", "Does a salary of £28,000 meet your expectations?", "Is your notice period more than 4 weeks?"])
    assert.equal(answer(label, {}, facts, true), null, label);
  assert.deepEqual(answer("Are you able to work full time?", {}, facts), { value: "Yes", check: true });
  assert.equal(answer("When can you start?", { "when can you start?": "Next year" }, facts)?.value, "I am available immediately for full-time employment.");
  const prefer = { "@diversity": "Prefer not to say" };
  assert.equal(answer("Do you need any adjustments because of a disability?", prefer, facts), null);
  assert.equal(answer("What is your ethnicity?", prefer, facts, true, false), null);
});

test("loosely worded fields never receive a visa or start date answer", async () => {
  const { answer } = await import("../extension/src/lib/questions.ts");
  for (const label of ["If 'other', please provide details", "Please provide details", "Describe your current status", "Additional information"])
    assert.equal(answer(label, {}, facts, true), null, label);
});

test("declarations, roles and employer questions are never answered from memory", async () => {
  const { answer, remember } = await import("../extension/src/lib/questions.ts");
  for (const label of ["Which programme?", "Preferred role", "Privacy consent", "I agree to the terms", "Have you worked for us before?",
    "Do you have any unspent criminal convictions?"]) {
    assert.equal(answer(label, { [label.toLowerCase()]: "Yes" }, facts, true), null, label);
    assert.equal(remember(label, "Yes"), null, label);
  }
});

test("answers with one meaning are remembered once, equality answers only as prefer not to say", async () => {
  const { answer, remember } = await import("../extension/src/lib/questions.ts");
  assert.deepEqual(remember("How did you hear about Oakline?", "LinkedIn"), { key: "@heard", value: "LinkedIn" });
  assert.equal(answer("Where did you first hear about Fernhill?", { "@heard": "LinkedIn" })?.value, "LinkedIn");
  assert.equal(remember("Gender", "Woman"), null);
  assert.deepEqual(remember("Gender", "I don't wish to answer"), { key: "@diversity", value: "Prefer not to say" });
  assert.deepEqual(answer("What is your ethnicity?", { "@diversity": "Prefer not to say" }), { value: "Prefer not to say" });
  assert.equal(answer("Gender", {}), null);
});

test("Send may accept a privacy notice, never marketing or a statement of fact", async () => {
  const { acceptOption, notice } = await import("../extension/src/lib/questions.ts");
  for (const label of ["I have read the Candidate Privacy Notice", "Data Consent", "I confirm the information provided is true and complete"])
    assert.ok(notice(label), label);
  for (const label of ["I agree to marketing emails and the privacy policy", "Keep my data for future opportunities", "I confirm I have the right to work in the UK",
    "I confirm I did not use AI and accept the privacy policy", "I consent to processing my diversity data", "I confirm the information provided is accurate and I am a UK resident",
    "I agree to the processing of my personal data and to a background check", "I accept the privacy policy and agree to be added to the careers list", "I confirm I can work from the London office"])
    assert.ok(!notice(label), label);
  assert.equal(acceptOption(["I acknowledge"]), 0);
  assert.equal(acceptOption(["Yes, I consent to Oakline storing my data", "No"]), 0);
  assert.equal(acceptOption(["I do not agree"]), -1);
  assert.equal(acceptOption(["Sign me up for marketing"]), -1);
  assert.equal(acceptOption(["Yes, and send me your newsletter", "No"]), -1);
  assert.equal(acceptOption(["Yes, for this role", "Yes, for a year", "No"]), -1);
});

test("a review asks only for required gaps and lists what Send will accept", async () => {
  const { reviewFields } = await import("../extension/src/lib/formReview.ts");
  const base = { required: true, value: "" };
  assert.deepEqual(reviewFields([
    { ...base, label: "Email", kind: "text", value: "alex@example.test" },
    { ...base, label: "Visa status", kind: "text", value: "Graduate", check: true },
    { ...base, label: "Which office?", kind: "one", options: ["London", "Leeds"] },
    { ...base, label: "Why us?", kind: "long" },
    { ...base, label: "I accept the privacy policy", kind: "tick" },
    { ...base, label: "Can you travel?", kind: "tick" },
    { ...base, label: "Transcript", kind: "file" },
    { ...base, label: "", kind: "text" },
    { label: "Twitter", kind: "text", required: false, value: "" },
    { label: "Marketing emails", kind: "tick", required: false, value: "" },
  ]), {
    asks: [{ label: "Which office?", options: ["London", "Leeds"] }, { label: "Why us?", long: true }, { label: "Can you travel?", options: ["Yes"] }],
    consents: [{ label: "I accept the privacy policy", value: "Yes" }],
    filled: [{ label: "Email", value: "alex@example.test" }, { label: "Visa status", value: "Graduate", check: true }],
    blank: ["Twitter", "Marketing emails"],
    blocks: ["Add this file in the form’s tab: Transcript", "A required field has no name. Fill it in the form’s tab."], sources: true,
  });
});

test("Send stops when the form no longer holds what the user approved", async () => {
  const { sameAnswers } = await import("../extension/src/lib/formReview.ts");
  const approved = [{ label: "Email", value: "a@example.test" }, { label: "Need a visa?", value: "Yes", check: true }];
  assert.ok(sameAnswers(approved, [...approved, { label: "Privacy notice", value: "Yes" }], [{ label: "Privacy notice", value: "Yes" }]));
  assert.ok(!sameAnswers(approved, [...approved, { label: "Privacy notice", value: "Yes" }], []));
  assert.ok(!sameAnswers(approved, [approved[0], { label: "Need a visa?", value: "No" }], []));
  assert.ok(!sameAnswers(approved, [approved[0]], []));
  assert.ok(!sameAnswers([], approved, []));
  const twins = (a: string, b: string) => [{ label: "Referee", value: a }, { label: "Referee", value: b }];
  assert.ok(sameAnswers(twins("Fern", "Oak"), twins("Oak", "Fern"), []) && !sameAnswers(twins("Fern", "Oak"), twins("Fern", "Fern"), []));
});

test("a refused report is dropped, a lost one is kept, and neither stops the next job", async t => {
  const store: Record<string, unknown> = { jh_credential: { origin: site, token: "t", userId: "me", deviceId: "d", expiresAt: Date.now() + 1e6 },
    "pending:me:closed": { jobId: "closed" }, "pending:me:lost": { jobId: "lost" }, "pending:me:busy": { jobId: "busy" } };
  const world = globalThis as { chrome?: unknown };
  const before = world.chrome;
  world.chrome = { storage: { local: { get: async () => store, set: async (o: object) => void Object.assign(store, o), remove: async (k: string) => void delete store[k] } } };
  t.after(() => { world.chrome = before; });
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) =>
    Response.json({ error: "x" }, { status: JSON.parse(String(init.body)).jobId === "closed" ? 409 : 503 }));
  const { flush } = await import("../extension/src/lib/transport.ts");
  await flush(new Set(["busy"]));
  assert.deepEqual(Object.keys(store).filter(k => k.startsWith("pending")), ["pending:me:lost", "pending:me:busy"]);
});

test("a redirect to another employer or another job is never the same form or proof", async () => {
  const { sameJob, queueState } = await import("../src/lib/agent/oneClick.ts");
  assert.ok(sameJob("https://jobs.lever.co/oak/1/apply", "https://jobs.lever.co/Oak/1/thanks"));
  assert.ok(sameJob("https://boards.greenhouse.io/embed/job_app?for=oak&token=1", "https://job-boards.greenhouse.io/oak/jobs/1/confirmation"));
  assert.ok(sameJob("https://jobs.lever.co/oak/thanks", "https://jobs.lever.co/oak") && !sameJob("https://jobs.lever.co/oak/2/apply", "https://jobs.lever.co/oak/1/apply"));
  assert.ok(!sameJob("https://job-boards.greenhouse.io/oak/jobs/2", "https://job-boards.greenhouse.io/oak/jobs/1"));
  assert.ok(!sameJob("https://jobs.lever.co/oak/1", "https://jobs.lever.co/elm/1"));
  assert.ok(!sameJob("https://jobs.lever.co/", "https://jobs.lever.co/"));
  assert.ok(sameJob("https://apply.workable.com/j/ABC", "https://apply.workable.com/acme/j/ABC/apply/") && !sameJob("https://apply.workable.com/j/ABD", "https://apply.workable.com/acme/j/ABC"));
  assert.equal(queueState({ jobId: "1", status: "submitted", proofText: "Thank you for applying", proofUrl: "https://boards.greenhouse.io/other/jobs/1" }, url), null);
});

test("only the options a form offered can be saved", async () => {
  const { decisionsFor } = await import("../extension/src/lib/formReview.ts");
  const asks = [{ label: "Office?", options: ["London", "Leeds"] }, { label: "Skills", options: ["A", "B"], many: true }, { label: "Why us?", long: true }];
  assert.deepEqual(decisionsFor(asks, [{ label: "Skills", value: "A\nB" }, { label: "Why us?", value: " A short walk " }]),
    [{ question: "Skills", value: "A\nB" }, { question: "Why us?", value: "A short walk" }]);
  for (const bad of [[], null, [{ label: "Office?", value: "Paris" }], [{ label: "Office?", value: "London\nLeeds" }], [{ label: "Salary", value: "1" }],
    [{ label: "Why us?", value: " " }], [{ label: "Why us?", value: "a" }, { label: "Why us?", value: "b" }]]) assert.equal(decisionsFor(asks, bad), null);
});

const deskJob = (id: string, asks: object[], extra = {}) => ({ id, status: "needs_human", company: id, role: "Dev", job_url: url,
  extension: { jobId: id, status: "needs_you", review: { asks, consents: [], filled: [], blank: [], blocks: [] } }, ...extra }) as never;

test("the same question on several forms is asked once, employer questions stay apart", async () => {
  const { questions, answersByJob } = await import("../src/lib/agent/applyDesk.ts");
  const asked = questions([
    deskJob("Oak", [{ label: "Can you drive?", options: ["Yes", "No"] }, { label: "Why us?", long: true }, { label: "How did you hear about Oak?", options: ["LinkedIn", "Other"] }]),
    deskJob("Elm", [{ label: "Can you drive? *", options: ["Yes", "No"] }, { label: "Why us?", long: true }, { label: "Where did you hear about Elm?", options: ["Linkedin", "Friend", "Other"] }]),
  ]);
  assert.deepEqual(asked.map(q => [q.label, q.jobs.length]), [["Can you drive?", 2], ["How did you hear about these jobs?", 2], ["Why us?", 1], ["Why us?", 1]]);
  assert.deepEqual(asked[1].options, ["LinkedIn", "Other"]);
  const answers = answersByJob(asked, { [asked[0].id]: "Yes", heard: "LinkedIn", [asked[2].id]: " " });
  assert.deepEqual(answers.get("Elm"), [{ label: "Can you drive? *", value: "Yes" }, { label: "Where did you hear about Elm?", value: "Linkedin" }]);
  // One shared option is not a fair question: it would push everyone to the same answer.
  assert.equal(questions([deskJob("Oak", [{ label: "How did you hear about Oak?", options: ["LinkedIn", "Friend"] }]),
    deskJob("Elm", [{ label: "How did you hear about Elm?", options: ["LinkedIn", "Event"] }])]).length, 2);
});

test("the desk offers Send only for filled forms and never while something is missing", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: ApplyDesk } = await import("../src/app/agent/ApplyDesk.tsx");
  const none = () => {};
  const render = (jobs: never[], left = 10) => renderToStaticMarkup(createElement(ApplyDesk, { jobs, working: {}, disabled: false, left,
    onAnswer: none, onSend: none, onShow: none, onAgain: none, onDrop: none, onSent: none }));
  const ready = (id: string) => ({ ...deskJob(id, []) as object, status: "dry_run_done", extension: { jobId: id, status: "filled_dry_run",
    review: { asks: [], consents: [{ label: "Privacy notice", value: "I agree" }], filled: [{ label: "Need a visa?", value: "Yes", check: true }], blank: [], blocks: [] } } }) as never;
  const held = {...ready("Oak") as object, company:"Oak", appliedBefore:{applicationId:"prior",date:"4 Nov"}} as never;
  const warning = render([held, ready("Elm")]);
  assert.match(warning, /You applied to Oak on 4 Nov/);
  assert.match(warning, /Apply anyway/);
  assert.doesNotMatch(warning, /Send all/);
  assert.equal(render([]), "");
  assert.doesNotMatch(render([deskJob("Oak", [{ label: "Can you drive?" }])]), /Send/);
  const html = render([ready("Oak"), ready("Elm")]);
  assert.match(html, /Send all 2/);
  assert.match(html, /<dt>Need a visa\?<\/dt><dd>Yes<\/dd>/);
  assert.match(html, /Sending also accepts: <q>Privacy notice: I agree<\/q>/);
  assert.match(render([ready("Oak"), ready("Elm")], 1), /Your daily limit allows 1 more today/);
  const uncertain = render([deskJob("Oak", [], { extension: { jobId: "Oak", status: "check_needed" } })]);
  assert.match(uncertain, /Check your email before trying again/);
  assert.match(uncertain, /I sent it myself/);
  assert.match(render([deskJob("Old", [], { extension: { jobId: "Old", status: "needs_you", review: { open: [], choices: [] } } })]), /Check it again/);
  assert.doesNotMatch(uncertain, /Check it again|Send/);
});

test("one failed form never stops the others", async () => {
  const { pool } = await import("../src/lib/agent/applyDesk.ts");
  const done: number[] = [];
  let live = 0, most = 0;
  const errors = await pool([1, 2, 3, 4, 5], 3, async n => {
    most = Math.max(most, ++live);
    await new Promise(resolve => setTimeout(resolve, 5));
    live--;
    if (n === 2) throw Error("Closed");
    done.push(n);
  });
  assert.deepEqual([done.sort(), errors, most], [[1, 3, 4, 5], ["Closed"], 3]);
});

test("answers and Send are checked on the server against the signed-in user's last review", async () => {
  const { mock } = await import("node:test");
  const { createHash } = await import("node:crypto");
  const { NextRequest } = await import("next/server.js");
  const history = Array.from({length:1001}, (_,i)=>({id:String(i), company_name:"Store "+i, date_applied:new Date().toISOString().slice(0,10)}));
  const row = { id: "job", company:"Oak", application_id:"1000", job_url: url, status: "needs_human", attempts: 0, claimed_by: null as string | null };
  type Event = { step: string; data?: Record<string, unknown> };
  const events: Event[] = [
    { step: "tailored_cv", data: { cvPath: "viewer/job/cv.pdf", cvFileName: "cv.pdf", whole: true } },
    { step: "extension", data: { status: "needs_you", review: { asks: [{ label: "Can you drive?", options: ["Yes", "No"] }, { label: "Why us?", long: true }], blocks: [] } } },
  ];
  const db = { storage: { from: () => ({ download: async () => ({ data: null }) }) }, from(table: string) {
    let offset=0; const eq: Record<string, unknown> = {}; let steps: string[] | null = null, change: object | null = null, counted = false;
    const result = () => {
      if (table !== "agent_devices" && table !== "public_job_feed") assert.equal(eq.user_id, "viewer");
      if (table === "applications") return {data:history.slice(offset,offset+1000)};
      if (table === "apply_jobs") {
        if (change) { if (eq.status !== row.status) return { data: null }; Object.assign(row, change); }
        return { data: row };
      }
      if (table === "agent_devices") return { data: { id: "device", token_hash: createHash("sha256").update("token").digest("hex"), created_at: new Date().toISOString() } };
      if (table === "cv_profiles") return { data: { data: { name: "Alex Green", email: "a@example.test" } } };
      if (table !== "apply_events") return { data: null };
      const found = events.filter(e => (!eq.step || e.step === eq.step) && (!steps || steps.includes(e.step)));
      return counted ? { count: found.length } : { data: found.at(-1) ?? null };
    };
    const chain: Record<string, unknown> = {
      select: (_: string, options?: { count?: string }) => { counted = !!options?.count; return chain; },
      eq: (key: string, value: unknown) => { eq[key] = value; return chain; },
      in: (_: string, value: string[]) => { steps = value; return chain; },
      range: (start:number) => { offset=start; return chain; }, order: () => chain, gte: () => chain, maybeSingle: () => chain, throwOnError: () => chain,
      limit: (n: number) => n === 500 ? { data: [] } : chain,
      update: (value: object) => { change = value; return chain; },
      insert: (value: Event | Event[]) => { events.push(...[value].flat()); return { throwOnError: () => ({}) }; },
      then: (done: (value: unknown) => void) => done(result()),
    };
    return chain;
  } };
  const mocks = [
    mock.module(new URL("../src/lib/routeAuth.ts", import.meta.url).href, { namedExports: {
      signedIn: async () => ({ userId: "viewer", supabase: db }), unauthorized: () => new Response(null, { status: 401 }),
      readJsonBody: (request: Request) => request.json(), invalidBody: () => new Response(null, { status: 400 }) } }),
    mock.module(new URL("../src/lib/readApplicationFlags.ts", import.meta.url).href, { namedExports: { readApplicationFlags: async () => [] } }),
    mock.module(new URL("../src/lib/agent/controls.ts", import.meta.url).href, { namedExports: {
      claimRetry: () => "live", readControls: async () => ({ blocked: false, active: true }) } }),
  ];
  try {
    const { POST } = await import("../src/app/api/agent/extension/route.ts");
    const post = (body: object) => POST(new NextRequest(site + "/api/agent/extension", { method: "POST",
      headers: { "x-jh-device": "token" }, body: JSON.stringify({ jobId: "job", deviceId: "device", ...body }) }));
    assert.equal((await post({ action: "answers", answers: [{ label: "Can you drive?", value: "Maybe" }] })).status, 400);
    assert.equal((await post({ action: "answers", answers: [{ label: "Can you drive?", value: "Yes" }, { label: "Why us?", value: "Near home" }] })).status, 200);
    assert.deepEqual(events.filter(e => e.step === "form_review").map(e => e.data), [{ decisions: [
      { question: "Can you drive?", value: "Yes" }, { question: "Why us?", value: "Near home" }] }]);
    assert.deepEqual(events.filter(e => e.step === "approved_answer").map(e => e.data), [{ key: "can you drive?", value: "Yes", list: true }]);

    // A filled form is not sent until Send is recorded, and an old extension cannot claim at all.
    row.status = "dry_run_done";
    const review = { asks: [], consents: [{ label: "Privacy notice", value: "Yes" }], filled: [{ label: "Email", value: "a@example.test" }] };
    events.push({ step: "extension", data: { status: "filled_dry_run", review } });
    assert.equal((await post({ action: "claim", v: 3, send: true })).status, 409);
    assert.equal((await post({ action: "claim", v: 3 })).status, 409);
    assert.equal((await post({ action: "prepare", send: true })).status, 409);
    assert.equal((await post({ action: "prepare", send: true, review: { ...review, filled: [] } })).status, 409);
    history[1000].company_name="Oak Ltd";
    history.push({...history[1000],id:"other"});
    const blocked=await post({action:"prepare",send:true,review});
    assert.equal(blocked.status,409);
    assert.match((await blocked.json()).error,/You applied to Oak/);
    history.pop();
    const prepared = await post({ action: "prepare", send: true, review });
    assert.equal(prepared.status, 200);
    const body = await prepared.json();
    assert.deepEqual([body.send, body.consents, body.approved, body.uk], [true, [{ label: "Privacy notice", value: "Yes" }], [{ label: "Email", value: "a@example.test" }], false]);
    assert.equal((await post({ action: "claim", send: true })).status, 409);
    history.push({...history[1000],id:"other"});
    assert.equal((await post({ action: "claim", v: 3, send: true })).status, 409);
    events.push({step:"apply_anyway",data:{applicationId:"other"}});
    assert.equal((await post({ action: "claim", v: 3, send: true })).status, 200);
    assert.equal(row.status, "processing");
  } finally { mocks.forEach(m => m.restore()); }
});

test("the extension asks for its job boards once, at install", () => {
  const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.host_permissions.length, 10);
  assert.ok(manifest.host_permissions.includes("https://*.teamtailor.com/*"));
  assert.ok(manifest.host_permissions.every((host: string) => host === "https://*.teamtailor.com/*" || host === "https://*.pinpointhq.com/*" || !/\*\.|<all_urls>/.test(host)));
});


test("previous applications hold a job out of bulk fill and send", async () => {
  const {readyJobs}=await import("../src/lib/agent/oneClick.ts");
  const {sendable}=await import("../src/lib/agent/applyDesk.ts");
  const held={...job,appliedBefore:{applicationId:"prior",date:"4 Nov"}};
  assert.deepEqual(readyJobs([held,job]),[job]);
  assert.deepEqual(sendable([{...held,status:"dry_run_done",extension:{status:"filled_dry_run",review:{}}} as never]),[]);
});

test("a queue row ignores its own logged application even before its link is saved", async () => {
  const { previousApplication } = await import("../src/lib/agent/recentApplications.ts");
  const row = {id:"row", company:"Fern"};
  const own = {id:"current", company:"Fern Ltd", session:"extension-row", date_applied:"2026-11-07"};
  assert.equal(previousApplication(row,[own]),undefined);
  assert.deepEqual(previousApplication(row,[own,{...own,id:"older",session:null,date_applied:"2026-11-04"}]),
    {applicationId:"older",date:"4 Nov"});
  // The tracker has "Arm Holdings", the advert says "Arm": a second application must not go out by itself.
  assert.deepEqual(previousApplication({id:"row", company:"Arm"},[{...own,id:"older",session:null,company:"Arm Holdings"}]),{applicationId:"older",date:"7 Nov"});
});

test("a job that was only saved never counts as an application", async () => {
  const {recentApplications}=await import("../src/lib/agent/recentApplications.ts");
  const rows=["saved","Saved","applied","Rejected",null].map((status,i)=>({id:String(i),tailor_session_id:null,company_name:"Oak "+i,date_applied:"2026-12-01",status}));
  const db={from(){return {select(){return this;},eq(){return this;},gte(){return this;},order(){return this;},range(){return this;},throwOnError(){return {data:rows};}};}};
  assert.deepEqual((await recentApplications(db as never,"demo",90)).map(row=>row.id),["2","3","4"]);
});

test("JH-82: auto-apply lists Check and send, Finish yourself, then Sent", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { AgentGroups } = await import("../src/app/agent/AgentGroups.tsx");
  // JH-133: a list with nothing in it takes no room. With nothing at all, one line says so.
  const titles = (check: string[], finish: string[], sent: string[]) => {
    const html = renderToStaticMarkup(createElement(AgentGroups, { check, finish, sent }));
    return [...html.matchAll(/<h2>([^<]+)/g)].map(match => match[1]).concat(/Nothing here yet\./.test(html) ? ["Nothing"] : []);
  };
  assert.deepEqual(titles(["a"], ["b"], ["c"]), ["Check and send", "Finish yourself", "Sent"]);
  assert.deepEqual(titles([], ["b"], []), ["Finish yourself"]);
  assert.deepEqual(titles(["a"], [], ["c"]), ["Check and send", "Sent"]);
  assert.deepEqual(titles([], [], []), ["Check and send", "Nothing"]);
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  assert.match(page, /<ApplyDesk\s+grouped/);
  assert.match(readFileSync("src/app/agent/ApplyDesk.tsx", "utf8"), /if \(!grouped\)[\s\S]*<AgentGroups check=\{check\} finish=\{finish\} sent=\{sentItems\} \/>/);
  assert.match(page, /Setup/);
  // JH-128 gives a phone its own view, so in a narrow window this is Chrome on a computer, which can be connected.
  assert.doesNotMatch(page, /Applying needs Chrome/);
  assert.doesNotMatch(readFileSync("src/app/agent/agent.css", "utf8"), /\.ad-connect \{ display: none/);
});

test("JH-82: Send stays shut until the form answers are opened, and names sponsorship and the register", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: ApplyDesk } = await import("../src/app/agent/ApplyDesk.tsx");
  const none = () => {};
  const ready = {
    ...deskJob("Oak", []) as object, status: "dry_run_done", company: "Oak Ltd",
    extension: { jobId: "Oak", status: "filled_dry_run",
      review: { asks: [], consents: [], filled: [{ label: "Need a visa?", value: "Yes", check: true }], blank: [], blocks: [] } },
  } as never;
  const html = renderToStaticMarkup(createElement(ApplyDesk, {
    jobs: [ready], working: {}, disabled: false, left: 10,
    sponsorship: "I will require visa sponsorship to work in the UK.",
    register: { "Oak Ltd": "On the UK sponsor register (checked 1 December 2026)" },
    onAnswer: none, onSend: none, onShow: none, onAgain: none, onDrop: none, onSent: none,
  }));
  assert.match(html, /Send application/);
  assert.match(html, /disabled/);
  // What the form will send comes before what is saved: the two can differ.
  assert.match(html, /Sponsorship: this form will get “Yes”\./);
  // Each fact sits on its own job. The bar that sticks to the bottom holds the button alone.
  assert.ok(html.indexOf("data-send-facts") < html.indexOf('class="ad-send"'));
  assert.doesNotMatch(html, /I will require visa sponsorship to work in the UK/);
  const { formSponsorshipAnswer } = await import("../src/app/agent/sendFacts.ts");
  assert.equal(formSponsorshipAnswer([{ label: "Why us?", value: "Because" }], "I will require visa sponsorship to work in the UK."), "I will require visa sponsorship to work in the UK.");
  assert.match(html, /On the UK sponsor register \(checked 1 December 2026\)/);
  assert.match(html, /All 1 answers|answers/);
  assert.doesNotMatch(html, /%/);
});

test("JH-82: setup, connection and Practice only sit behind Setup, and practice is named beside the heading", () => {
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  const setup = readFileSync("src/app/agent/SetupDrawer.tsx", "utf8");
  assert.match(page, /Setup/);
  assert.match(setup, /Practice only/);
  assert.match(page, /data-chrome-line/);
  assert.match(page + setup, /Connect|Download the extension/);
  assert.doesNotMatch(page, /Add Jobhuntz to Chrome/);
});

test("JH-82: connecting Chrome is on the page itself, and a cancelled job is nobody's to finish", async () => {
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  assert.ok(page.indexOf("data-connect-first") > 0 && page.indexOf("data-connect-first") < page.indexOf("<ApplyDesk"));
  const { groupOf } = await import("../src/lib/agent/applyDesk.ts");
  const group = (status: string) => groupOf({ ...job, id: "a", company: "Oak", role: "Dev", created_at: "", status });
  assert.deepEqual(["needs_human", "needs_review", "failed", "cancelled"].map(group), ["finish", "finish", "finish", "cancelled"]);
  assert.match(page, /holdStretch &&/);
});

test("one line says what Chrome really does now, from the extension and not from an old job", async () => {
  const { chromeLine, chromeLastSeen, noteChromeSeen } = await import("../src/app/agent/sendFacts.ts");
  assert.equal(chromeLine({ connected: true, practice: true }), "Chrome is connected. Practice only is on: forms are filled, nothing is sent.");
  // JH-133: what "off" means is in Setup, beside the way to change it.
  assert.equal(chromeLine({ connected: true, practice: false }), "Chrome is connected.");
  const { SetupDrawer } = await import("../src/app/agent/SetupDrawer.tsx");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const setup = (practice?: boolean | null) => renderToStaticMarkup(createElement(SetupDrawer, { open: true, onClose() {}, practice, children: null }));
  assert.match(setup(false), /Practice only is off: Send goes to the employer\./);
  assert.match(setup(true), /Practice only is on\. Forms are filled and nothing is sent\./);
  assert.doesNotMatch(setup(null), /is off|is on\./, "an older extension does not say");
  assert.doesNotMatch(setup(), /Practice/, "no extension can run here");
  assert.equal(chromeLine({ connected: true }), "Chrome is connected.", "an older extension does not say");
  assert.equal(chromeLine({ connected: false }), "");
  const kept = new Map<string, string>();
  const store = () => ({ getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } });
  const now = Date.parse("2026-12-27T17:00:00Z");
  assert.equal(chromeLastSeen(store, now), null);
  noteChromeSeen(store, now - 2 * 3600000);
  assert.equal(chromeLine({ connected: false, lastSeen: chromeLastSeen(store, now) }), "Chrome is not connected. Last seen here 2h ago.");
  noteChromeSeen(store, now - 5 * 86400000);
  assert.equal(chromeLastSeen(store, now), "on 22 December");
  const off = () => { throw Error("storage is off"); };
  assert.doesNotThrow(() => noteChromeSeen(off, now));
  assert.equal(chromeLastSeen(off, now), null);
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  assert.doesNotMatch(page, /practiceOnFromJobs/);
  assert.match(page, /type: "JH_PRACTICE"/);
  assert.match(readFileSync("extension/src/background.ts", "utf8"), /JH_PRACTICE"\) return \{ ok: true, practice: await practiceOnly\(\), version: chrome\.runtime\.getManifest\(\)\.version \}/);
});

test("a link to a site nobody can fill is refused when it is pasted, before a CV is made", () => {
  const route = readFileSync("src/app/api/agent/jobs/route.ts", "utf8");
  assert.ok(route.indexOf("if (!boardOf(url))") > 0 && route.indexOf("if (!boardOf(url))") < route.indexOf('.from("apply_jobs")'));
});

test("someone with an older extension is shown where the new one is, and nobody else", async () => {
  const { behind, EXTENSION_VERSION } = await import("../src/lib/agent/oneClick.ts");
  assert.equal(EXTENSION_VERSION, JSON.parse(readFileSync("extension/manifest.json", "utf8")).version, "the page names the version in the zip");
  for (const old of [undefined, "", "0.4.1", "0.4.10"]) assert.equal(behind(old), true, String(old));
  for (const fine of [EXTENSION_VERSION, "0.5.10", "1.0.0"]) assert.equal(behind(fine), false, fine);
  assert.match(readFileSync("src/app/agent/page.tsx", "utf8"), /data-ext-update/);
});

test("JH-112: the link box is on the page, Setup keeps only what a user needs, and an old extension comes first", async () => {
  const { sendsInOneClick } = await import("../src/lib/agent/oneClick.ts");
  assert.deepEqual([undefined, "", "0.4.1", "0.5.0", "0.5.1", "0.10.0"].map(sendsInOneClick), [false, false, false, true, true, true]);
  const page = readFileSync("src/app/agent/page.tsx", "utf8");
  assert.ok(page.indexOf("data-queue-form") > 0 && page.indexOf("data-queue-form") < page.indexOf("<SetupDrawer"), "pasting a link needs no drawer");
  assert.doesNotMatch(page, /PC worker/);
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { JobCard } = await import("../src/app/agent/JobCard.tsx");
  const card = (source: string) => renderToStaticMarkup(createElement(JobCard, { step: "send", main: true, now: 0, oneClick: true, off: false, busy: false, held: false, on: {} as never,
    job: { ...job, id: "a b", company: "Oak", role: "Dev", created_at: "", tailored_cv: { stored: true, source, cvFileName: "Alex_CV.pdf", letterFileName: "Letter.pdf" } } as never }));
  // Which CV goes out is said on the card. What can be done about it is behind its "More" (JH-127).
  assert.match(card("own"), /Your own CV goes with this one: Alex_CV\.pdf.*<details.*Read the CV.*Read the letter.*Change the CV.*Take it off this list/);
  assert.match(card("smart"), /<details.*job=a%20b&amp;doc=cv.*Use my own CV/);
  assert.doesNotMatch(card("smart"), /Your own CV goes/);
});
